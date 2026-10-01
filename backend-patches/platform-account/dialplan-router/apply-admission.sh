#!/usr/bin/env bash
#
# Emergency first, then service state, in the router that actually runs.
#
# TWO FILES  181:/opt/fs-xml-api-1.2.5/dialplan_service.py   (anchored patch)
#            181:/opt/fs-xml-api-1.2.5/admission.py          (new, beside it)
# RESTARTS   fs-xml-api only.
#
# WHAT IT FIXES
#   Line 4123 of the running router reads
#       is_extension = re.match(r'^\d{3,5}$', dest_clean)
#   and line 4400 refuses an extension that matches nobody with
#       call_blocked=unknown-extension ; hangup NO_ROUTE_DESTINATION
#   Every emergency number is three digits. So 911, 112, 999, 000, 111, 110,
#   119, 100, 101, 102, 108 and 933 are all refused today as wrong numbers,
#   and never reach a carrier. Measured on 181, read-only, 21 Sep 2026.
#
# HONEST LIMIT
#   There is no emergency-capable carrier on this platform and no registered
#   address for any number. With EMERGENCY_GATEWAY unset - which is the state
#   today - this patch does NOT make emergency calling work. It makes the
#   failure loud (DIALSTATUS=EMERGENCY_UNROUTABLE, a CRIT log line, an alert)
#   instead of silent. Read OUTSTANDING.md before telling anyone otherwise.
#
# KILL SWITCH, no code change needed:
#   ssh <host> 'echo ADMISSION_MODE=off >> /opt/fs-xml-api-1.2.5/.env && \
#               systemctl restart fs-xml-api'
#   off makes the output byte-identical to the unpatched file for every
#   non-emergency call; a golden test proves it. The emergency branch is NOT
#   behind the flag - it is a correctness fix, not a policy to trial.
#
# THE FLAG
#   ADMISSION_MODE=off|shadow|enforce, default shadow.
#   shadow logs "admission.would_refuse" and changes nothing. Read a week of
#   those before enforcing; that is the same discipline the usage meter uses.
#
# VERIFY - and the control is the important one
#   1. THE CONTROL, FIRST. Call an ordinary outside number from a handset. It
#      must still connect, via sofia/external-carrier, exactly as before. If
#      ordinary calling breaks, roll back at once and stop.
#   2. Call another extension. Unchanged.
#   3. journalctl -u fs-xml-api: in shadow mode a suspended company's outbound
#      call logs "admission.would_refuse" and still connects.
#   4. Emergency: DO NOT DIAL ONE. See DEPLOY-ORDER.md section 6 for the two
#      safe proofs - replaying a /v1/rates request, and reading the generated
#      XML. Never dial a real emergency number to test anything, ever.
#
# ROLLBACK
#   ssh <host> 'cp -a /opt/fs-xml-api-1.2.5/dialplan_service.py.bak-admission-<stamp> \
#                     /opt/fs-xml-api-1.2.5/dialplan_service.py && \
#               rm -f /opt/fs-xml-api-1.2.5/admission.py && \
#               systemctl restart fs-xml-api'
#
set -euo pipefail
MCM_PATCH_DRY=''  # S0-6: no dry-run mode of its own; the guard is the only gate
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
HOST="${1:-${MCM_TARGET_HOST:?not set - name the host}}"
HERE="$(cd "$(dirname "$0")" && pwd)"
STAMP=$(date +%Y%m%d-%H%M%S)
DP=/opt/fs-xml-api-1.2.5/dialplan_service.py
AD=/opt/fs-xml-api-1.2.5/admission.py
WORK="/tmp/dp.admission.$STAMP.py"
say() { printf '\n== %s\n' "$*"; }

say "0/8  What is running now, and on which machine"
ssh "$HOST" "hostname; sha256sum $DP; ps -eo lstart,cmd | grep '[d]ialplan_service'"

say "1/8  No drift since this patch was written"
"$HERE/verify-live" "$HOST" || {
  echo
  echo "REFUSING: the live file is not the one this patch was written against."
  echo "Re-take the first commit from the host and rewrite the anchors."
  exit 1
}

say "2/8  Patch a copy, never the live file"
scp -q "$HOST:$DP" "$WORK"
python3 "$HERE/patch_admission.py" "$WORK" --apply

say "3/8  It must parse"
python3 -c "import sys;compile(open(sys.argv[1]).read(),'x','exec');print('parses')" "$WORK"

say "4/8  Back up live"
ssh "$HOST" "cp -a $DP $DP.bak-admission-$STAMP; ls -l $DP.bak-admission-$STAMP"

say "5/8  Install the new module first, then the patched router"
# This order matters: the router imports admission, so if the router landed
# first and the service restarted for any reason it would fail to start.
scp -q "$HERE/router/admission.py" "$HOST:$AD"
scp -q "$WORK" "$HOST:$DP"
ssh "$HOST" "sha256sum $DP $AD"

say "6/8  Default the flag to shadow unless somebody has already set it"
ssh "$HOST" "grep -q '^ADMISSION_MODE=' /opt/fs-xml-api-1.2.5/.env || \
             echo 'ADMISSION_MODE=shadow' >> /opt/fs-xml-api-1.2.5/.env; \
             grep '^ADMISSION_MODE=' /opt/fs-xml-api-1.2.5/.env"

say "7/8  Restart"
ssh "$HOST" "systemctl restart fs-xml-api && sleep 3 && systemctl is-active fs-xml-api"

say "8/8  First seconds - any traceback?"
ssh "$HOST" "journalctl -u fs-xml-api --since '-30 sec' --no-pager | \
             grep -iE 'traceback|error|admission|emergency' | tail -20 || echo '(nothing)'"

echo
echo "Installed in SHADOW mode. NOT verified, and not enforcing anything."
echo "Make call 1 above - an ordinary outside number - before anything else."
echo "Backup stamp: $STAMP"
