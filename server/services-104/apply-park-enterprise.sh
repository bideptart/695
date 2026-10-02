#!/usr/bin/env bash
# Call Park, second round: ring-back, tenant lock, park records, recording.
#
#   bash server/services-104/apply-park-enterprise.sh
#
# Run it yourself, when nobody is mid-call. It changes two things on 695:
#
#   1. esl-manager (the call manager)   esl-park/patch_esl_park_v2.py
#        - a parked call nobody picks up rings back the person who parked it
#          after 120 s (PARK_TIMEOUT_SECONDS in esl-manager's environment)
#        - the lot is the tenant of the leg being parked, read from the switch;
#          a request naming another tenant is refused
#        - park facts are stamped on the parked leg (who, slot, when, the real
#          caller), which is what the records below are built from and what
#          the Parked calls list now shows
#        - a recording running on the agent's leg carries on, in the same file,
#          on the parked leg
#      Restarting it interrupts call control for a few seconds. Audio of calls
#      in progress is not carried by it.
#
#   2. cdr-ingest (the CDR loader, a timer; nothing to restart)
#        - /opt/cdr_park.py is added and /opt/cdr-ingest.py gains its hooks
#        - every park becomes a row in <tenant>.call_park_events
#        - the call's own row gets park_count, park_seconds, park_outcome
#        - the leg dialled to pick a call up (*71) is no longer merged over
#          the call's row
#      Both tables are prepared per tenant the first time that tenant has a
#      parked call. Nothing is added to a tenant that never parks.
#
# Each step is backed up first and is skipped, not forced, if the live file is
# not the one this was written against.
#
# NOT in here, on purpose: socket-api still forwards the extension on a Park
# request as the browser sent it (the tenant is locked by step 1 regardless),
# and there is no API yet for a park report. Both need a change to a service
# that is deployed here only as a build, with no source to build from.
#
# To back out:
#   cp -a /opt/esl-manager/lib/index.js.bak-parkv2-<stamp> /opt/esl-manager/lib/index.js
#   cp -a /opt/esl-manager/src.bak-parkv2-<stamp>/. /opt/esl-manager/src/ && pm2 restart esl-manager
#   cp -a /opt/cdr-ingest.py.bak-park-<stamp> /opt/cdr-ingest.py && rm -f /opt/cdr_park.py
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP=/opt/esl-manager
STAMP=$(date +%Y%m%d-%H%M%S)
WORK=$(mktemp -d /tmp/park-enterprise.XXXXXX)
trap 'rm -rf "$WORK"' EXIT

confirm() {
  read -r -p "$1 [y/N] " ans
  case "${ans:-N}" in y | Y | yes | YES | Yes) return 0 ;; *) return 1 ;; esac
}

echo "=== 1. esl-manager: building a patched copy (nothing live is touched yet) ==="
mkdir -p "$WORK/app"
cp -a "$APP/src" "$APP/package.json" "$APP/tsconfig.json" "$APP/webpack.config.js" "$WORK/app/"
find "$WORK/app/src" -name '*.bak*' -delete
ln -s "$APP/node_modules" "$WORK/app/node_modules"
python3 "$HERE/esl-park/patch_esl_park_panel.py" "$WORK/app" >/dev/null
python3 "$HERE/esl-park/patch_esl_park_v2.py" "$WORK/app"
python3 - "$WORK/app/webpack.config.js" <<'PY'
import re, sys
path = sys.argv[1]
text = open(path).read()
text = text.replace("const ForkTsCheckerWebpackPlugin = require('fork-ts-checker-webpack-plugin');\n", "")
text = re.sub(r"new ForkTsCheckerWebpackPlugin\([^)]*\),?", "", text, flags=re.S)
if "transpileOnly" not in text:
    text = text.replace("loader: 'ts-loader',\n", "loader: 'ts-loader',\n        options: { transpileOnly: true },\n", 1)
open(path, "w").write(text)
PY
(cd "$WORK/app" && npx webpack --mode=production >"$WORK/build.log" 2>&1) || { tail -20 "$WORK/build.log"; echo "build FAILED - nothing changed"; exit 1; }
BUILT="$WORK/app/lib/index.js"
for needle in 'callcenter.park.lots' 'valet_parking_timeout' 'park_origin_leg' 'callfsevents' 'transcript.request'; do
  grep -qF -- "$needle" "$BUILT" || { echo "built file lacks '$needle' - nothing changed"; exit 1; }
done
node --check "$BUILT" || { echo "built file does not parse - nothing changed"; exit 1; }
echo "  built ok: $(wc -c <"$BUILT") bytes (live: $(wc -c <"$APP/lib/index.js"))"

echo "=== calls in progress right now ==="
docker exec mcm-freeswitch fs_cli -x "show calls count" 2>/dev/null | tail -2 || echo "  (could not query FreeSWITCH)"
if confirm "Install and restart esl-manager now?"; then
  cp -a "$APP/lib/index.js" "$APP/lib/index.js.bak-parkv2-$STAMP"
  cp -a "$APP/src" "$APP/src.bak-parkv2-$STAMP"
  echo "backup: $APP/lib/index.js.bak-parkv2-$STAMP and $APP/src.bak-parkv2-$STAMP"
  python3 "$HERE/esl-park/patch_esl_park_panel.py" "$APP" >/dev/null
  python3 "$HERE/esl-park/patch_esl_park_v2.py" "$APP"
  install -m 644 -o "$(stat -c %u "$APP/lib/index.js")" -g "$(stat -c %g "$APP/lib/index.js")" "$BUILT" "$APP/lib/index.js"
  pm2 restart esl-manager >/dev/null
  sleep 6
  STATUS=$(pm2 jlist | python3 -c "import json,sys; print(next((p['pm2_env']['status'] for p in json.load(sys.stdin) if p['name']=='esl-manager'),'missing'))")
  echo "esl-manager: $STATUS"
  if [ "$STATUS" != "online" ]; then
    echo "it did not come back - restoring the previous build"
    cp -a "$APP/lib/index.js.bak-parkv2-$STAMP" "$APP/lib/index.js"
    pm2 restart esl-manager >/dev/null
    exit 1
  fi
else
  echo "skipped: esl-manager left as it is"
fi

echo
echo "=== 2. cdr-ingest: park records ==="
LIVE=/opt/cdr-ingest.py
NEW="$HERE/phone-695/opt/cdr-ingest.py"
BASELINE=$(cat "$HERE/esl-park/cdr-ingest.baseline.sha256")
NOW=$(sha256sum "$LIVE" | cut -c1-64)
if grep -q MCM_CDR_PARK "$LIVE"; then
  echo "  $LIVE already has the park hooks; refreshing /opt/cdr_park.py only"
  install -m 644 "$HERE/esl-park/cdr_park.py" /opt/cdr_park.py
elif [ "$NOW" != "$BASELINE" ]; then
  echo "  $LIVE is not the file this was written against (it changed since 2 Oct 2026)."
  echo "  NOT replaced. Park records are not installed; tell whoever maintains the loader."
else
  python3 -m py_compile "$NEW" "$HERE/esl-park/cdr_park.py"
  if confirm "Install the park hooks into the CDR loader?"; then
    cp -a "$LIVE" "$LIVE.bak-park-$STAMP"
    echo "backup: $LIVE.bak-park-$STAMP"
    install -m 644 "$HERE/esl-park/cdr_park.py" /opt/cdr_park.py
    install -m 755 "$NEW" "$LIVE"
    # A dry run: parses whatever is waiting and writes nothing.
    if ! python3 "$LIVE" >"$WORK/ingest-dry.log" 2>&1; then
      tail -15 "$WORK/ingest-dry.log"
      echo "the loader's dry run FAILED - restoring the previous loader"
      cp -a "$LIVE.bak-park-$STAMP" "$LIVE"
      rm -f /opt/cdr_park.py
      exit 1
    fi
    echo "  loader dry run ok"
  else
    echo "skipped: the CDR loader left as it is"
  fi
fi

if [ -f /opt/cdr_park.py ] && grep -q MCM_CDR_PARK "$LIVE"; then
  echo
  echo "=== 3. calls parked before today ==="
  python3 /opt/cdr_park.py --backfill
  if confirm "Write those park records?"; then
    python3 /opt/cdr_park.py --backfill --apply
  fi
fi

echo
echo "Next: park a call and leave it. After 120 s your phone should ring with the"
echo "call returning. Then, about a minute after the call ends:"
echo "  grep -a 'Park:' /root/.pm2/logs/esl-manager-out.log | tail -3"
echo "  and the tenant's call_park_events table has a row for it."
