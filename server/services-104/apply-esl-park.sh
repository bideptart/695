#!/usr/bin/env bash
# Makes Call Park work from the phone console on 695.
#
# Two faults in the call manager (esl-manager), both visible in its own logs
# and the switch log on 2 Oct 2026:
#
#   1. Nothing answered `callcenter.park.lots`. socket-api asks it for the
#      console's Parked calls list; every request timed out, so the list was
#      always empty and the console reported "did not confirm Park".
#   2. park-call ran valet_park on the AGENT's leg. The agent heard hold music,
#      the customer heard silence and hung up. Nobody was ever parked.
#
# esl-park/patch_esl_park_panel.py fixes both in the source and lets the
# console name the slot (71-79). This script applies it, builds, installs and
# restarts:
#
#   bash server/services-104/apply-esl-park.sh
#
# Run it yourself: restarting the call manager interrupts call control (hold
# lists, transfers, live-call tracking) for a few seconds. Audio of calls in
# progress is not carried by it. Do it when nobody is mid-call.
#
# The build happens in a temporary copy. /opt/esl-manager's webpack config
# names a type-check plugin that is not installed there, so the copy builds
# with ts-loader in transpile-only mode; built that way, the UNPATCHED source
# reproduces the running lib/index.js module for module (checked 2 Oct 2026).
#
# To back out:
#   cp -a /opt/esl-manager/lib/index.js.bak-park-<stamp> /opt/esl-manager/lib/index.js
#   cp -a /opt/esl-manager/src.bak-park-<stamp>/. /opt/esl-manager/src/
#   pm2 restart esl-manager
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP=/opt/esl-manager
STAMP=$(date +%Y%m%d-%H%M%S)
WORK=$(mktemp -d /tmp/esl-park-build.XXXXXX)
trap 'rm -rf "$WORK"' EXIT

[ -f "$APP/lib/index.js" ] || { echo "$APP/lib/index.js not found"; exit 1; }

echo "=== building a patched copy (nothing live is touched yet) ==="
mkdir -p "$WORK/app"
cp -a "$APP/src" "$APP/package.json" "$APP/tsconfig.json" "$APP/webpack.config.js" "$WORK/app/"
find "$WORK/app/src" -name '*.bak*' -delete
ln -s "$APP/node_modules" "$WORK/app/node_modules"
python3 "$HERE/esl-park/patch_esl_park_panel.py" "$WORK/app"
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
for needle in 'callcenter.park.lots' 'valet_park:' 'callfsevents' 'transcript.request'; do
  grep -qF -- "$needle" "$BUILT" || { echo "built file lacks '$needle' - nothing changed"; exit 1; }
done
node --check "$BUILT" || { echo "built file does not parse - nothing changed"; exit 1; }
echo "  built ok: $(wc -c <"$BUILT") bytes (live: $(wc -c <"$APP/lib/index.js"))"

echo "=== calls in progress right now ==="
docker exec mcm-freeswitch fs_cli -x "show calls count" 2>/dev/null | tail -2 || echo "  (could not query FreeSWITCH)"
read -r -p "Install and restart esl-manager now? [y/N] " ans
case "${ans:-N}" in
  y | Y | yes | YES | Yes) ;;
  *) echo "aborted, nothing changed"; exit 0 ;;
esac

cp -a "$APP/lib/index.js" "$APP/lib/index.js.bak-park-$STAMP"
cp -a "$APP/src" "$APP/src.bak-park-$STAMP"
echo "backup: $APP/lib/index.js.bak-park-$STAMP and $APP/src.bak-park-$STAMP"

python3 "$HERE/esl-park/patch_esl_park_panel.py" "$APP"
install -m 644 -o "$(stat -c %u "$APP/lib/index.js")" -g "$(stat -c %g "$APP/lib/index.js")" "$BUILT" "$APP/lib/index.js"

pm2 restart esl-manager >/dev/null
sleep 6
STATUS=$(pm2 jlist | python3 -c "import json,sys; print(next((p['pm2_env']['status'] for p in json.load(sys.stdin) if p['name']=='esl-manager'),'missing'))")
echo "esl-manager: $STATUS"
if [ "$STATUS" != "online" ]; then
  echo "it did not come back - restoring the previous build"
  cp -a "$APP/lib/index.js.bak-park-$STAMP" "$APP/lib/index.js"
  pm2 restart esl-manager >/dev/null
  exit 1
fi

echo
echo "Next: on a live call press Park in the phone console, choose a slot and"
echo "press Park Call. The caller should hear hold music, your call should end,"
echo "and the call should appear under Parked calls. The call manager's log says"
echo "what it did:"
echo "  grep -a 'Park:' /root/.pm2/logs/esl-manager-out.log | tail"
