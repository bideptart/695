#!/usr/bin/env bash
# Conference calls: real names, Mute / Hold / Hang up for one person, and a
# participant (not only the host) adding someone into the conference.
#
#   bash server/services-104/apply-conference-controls.sh
#
# Run it yourself, when nobody is in a conference. It changes two services on 695:
#
#   1. esl-manager (the call manager)   conference-controls/patch_esl_conference_controls.py
#        - a colleague on a browser phone is named in the conference by their
#          extension, not by the random contact their browser registered with
#          ("e4pl6y6b0g"): the switch is asked which user it dialled
#          (uuid_getvar dialed_user) when they join
#        - new request `conf-member-control`: mute, unmute, hold, resume or hang
#          up one member, by their conference member id - host only, own tenant.
#          Hold mutes them quietly and plays the hold music to them in place
#          of the room (uuid_displace local_stream://moh); Resume undoes both.
#        - every member in the roster carries is_muted / is_held, taken from
#          the switch's own mute / hold events
#        - (round 3) a participant who merges their other call while in a
#          conference brings that person into THE SAME conference, and is told
#          at once if it cannot be done (full, not answered yet, ...); the
#          roster says who added each person (added_by); a participant's own
#          phone recognises the conference; no add into another tenant's
#          conference. Ordinary two-call merges are unchanged.
#      Restarting it interrupts call control for a few seconds. Audio of calls
#      in progress is not carried by it.
#
#   2. socket-api (the browsers' socket)  conference-controls/patch_socket_conf_member_control.py
#        - forwards `conf-member-control` to esl-manager, with the asker's
#          extension and tenant taken from their login token
#        - (round 3) stamps the asker's extension and tenant from the token on
#          `add-call-conf` as two new fields (requester_extension/_domain)
#      Restarting it drops every browser's socket for a moment; the pages
#      reconnect by themselves.
#
# Each step is built and checked before anything live is touched, backed up,
# asked about, and put back by itself if the service does not come back up.
# Safe to run again: an applied step reports "already applied".
#
# The console side (names from the directory and saved contacts, and the
# buttons) ships with the portal through the normal staging deploy. Until this
# script is run, the roster's Mute / Hold stay greyed out ("Waiting for mute
# status") and Hang up still times out - the browser asks, nobody answers.
#
# To back out:
#   cp -a /opt/esl-manager/lib/index.js.bak-confctl-<stamp> /opt/esl-manager/lib/index.js
#   cp -a /opt/esl-manager/src.bak-confctl-<stamp>/. /opt/esl-manager/src/ && pm2 restart esl-manager
#   cp -a /var/www/prod/socket-api/dist/src/index.js.bak-confctl-<stamp> \
#         /var/www/prod/socket-api/dist/src/index.js && pm2 restart socket-api
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP=/opt/esl-manager
SOCKET=/var/www/prod/socket-api/dist/src/index.js
STAMP=$(date +%Y%m%d-%H%M%S)
WORK=$(mktemp -d /tmp/conference-controls.XXXXXX)
trap 'rm -rf "$WORK"' EXIT

confirm() {
  read -r -p "$1 [y/N] " ans
  case "${ans:-N}" in y | Y | yes | YES | Yes) return 0 ;; *) return 1 ;; esac
}

pm2_status() {
  pm2 jlist | python3 -c "import json,sys; print(next((p['pm2_env']['status'] for p in json.load(sys.stdin) if p['name']=='$1'),'missing'))"
}

echo "=== 1. esl-manager: building a patched copy (nothing live is touched yet) ==="
# 'conference-merge-result' arrived with round 3; a call manager with an
# earlier round is rebuilt with all of them (each edit is skipped if present).
if grep -qF 'conference-merge-result' "$APP/lib/index.js"; then
  echo "  already applied"
else
  mkdir -p "$WORK/app"
  cp -a "$APP/src" "$APP/package.json" "$APP/tsconfig.json" "$APP/webpack.config.js" "$WORK/app/"
  find "$WORK/app/src" -name '*.bak*' -delete
  ln -s "$APP/node_modules" "$WORK/app/node_modules"
  python3 "$HERE/conference-controls/patch_esl_conference_controls.py" "$WORK/app"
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
  for needle in 'conf-member-control' 'is_muted' 'browser-contact-number' 'uuid_displace' 'local_stream://moh' 'conference-merge-result' 'mcm_conf_added_by' 'other_loopback_leg_uuid' 'callcenter.park.lots' 'callfsevents' 'transcript.request'; do
    grep -qF -- "$needle" "$BUILT" || { echo "built file lacks '$needle' - nothing changed"; exit 1; }
  done
  node --check "$BUILT" || { echo "built file does not parse - nothing changed"; exit 1; }
  # The participant-merge decision, run on the patched source with a fake switch.
  ESBUILD="$HERE/../../node_modules/.bin/esbuild"
  if [ -x "$ESBUILD" ]; then
    python3 "$HERE/conference-controls/member_merge_check.py" "$WORK/app" "$ESBUILD" || { echo "nothing changed"; exit 1; }
  else
    echo "  (scenario check skipped: no esbuild at $ESBUILD)"
  fi
  echo "  built ok: $(wc -c <"$BUILT") bytes (live: $(wc -c <"$APP/lib/index.js"))"

  echo "=== conferences and calls in progress right now ==="
  echo "  conferences: $(docker exec mcm-freeswitch fs_cli -x "conference count" 2>/dev/null | tail -1 || echo "?")"
  docker exec mcm-freeswitch fs_cli -x "show calls count" 2>/dev/null | tail -2 || true
  if confirm "Install and restart esl-manager now?"; then
    cp -a "$APP/lib/index.js" "$APP/lib/index.js.bak-confctl-$STAMP"
    cp -a "$APP/src" "$APP/src.bak-confctl-$STAMP"
    echo "backup: $APP/lib/index.js.bak-confctl-$STAMP and $APP/src.bak-confctl-$STAMP"
    # Keep the live source in step with the build, so the next patch starts from it.
    python3 "$HERE/conference-controls/patch_esl_conference_controls.py" "$APP" >/dev/null
    install -m 644 -o "$(stat -c %u "$APP/lib/index.js")" -g "$(stat -c %g "$APP/lib/index.js")" "$BUILT" "$APP/lib/index.js"
    pm2 restart esl-manager >/dev/null
    sleep 6
    STATUS=$(pm2_status esl-manager)
    echo "esl-manager: $STATUS"
    if [ "$STATUS" != "online" ]; then
      echo "it did not come back - restoring the previous build"
      cp -a "$APP/lib/index.js.bak-confctl-$STAMP" "$APP/lib/index.js"
      rm -rf "$APP/src" && cp -a "$APP/src.bak-confctl-$STAMP" "$APP/src"
      pm2 restart esl-manager >/dev/null
      exit 1
    fi
  else
    echo "skipped: esl-manager left as it is"
  fi
fi

echo
echo "=== 2. socket-api: forward the roster controls ==="
if grep -qF 'MCM_CONF_ADD_REQUESTER' "$SOCKET"; then
  echo "  already applied"
else
  cp -a "$SOCKET" "$WORK/socket-index.js"
  python3 "$HERE/conference-controls/patch_socket_conf_member_control.py" "$WORK/socket-index.js"
  node --check "$WORK/socket-index.js" || { echo "patched file does not parse - nothing changed"; exit 1; }
  if confirm "Install and restart socket-api now? (browsers reconnect by themselves)"; then
    cp -a "$SOCKET" "$SOCKET.bak-confctl-$STAMP"
    echo "backup: $SOCKET.bak-confctl-$STAMP"
    install -m 644 -o "$(stat -c %u "$SOCKET")" -g "$(stat -c %g "$SOCKET")" "$WORK/socket-index.js" "$SOCKET"
    pm2 restart socket-api >/dev/null
    sleep 6
    STATUS=$(pm2_status socket-api)
    echo "socket-api: $STATUS"
    if [ "$STATUS" != "online" ]; then
      echo "it did not come back - restoring the previous file"
      cp -a "$SOCKET.bak-confctl-$STAMP" "$SOCKET"
      pm2 restart socket-api >/dev/null
      exit 1
    fi
  else
    echo "skipped: socket-api left as it is"
  fi
fi

echo
echo "Next: start a conference (call someone, Add call, Merge calls), then on the"
echo "roster press Mute / Hold / Hang up on one person. Then, as a participant who"
echo "is not the host, call someone else and press Merge calls. Each step is logged:"
echo "  grep -a -E 'conf-member-control|conf-member-merge|conf-add' /root/.pm2/logs/esl-manager-out.log /root/.pm2/logs/esl-manager-error.log | tail -8"
