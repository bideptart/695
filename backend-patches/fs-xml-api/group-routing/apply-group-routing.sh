#!/bin/bash
# Teach the switch what a Group is.
#
# Calling a number routed to a Group ("Forward to Group") never worked: the
# dialplan service has branches for VOICEMAIL, EXTENSION, PHONE, QUEUE, IVR and
# HANGUP, and DEPARTMENT fell through to "unhandled route type", which returns
# <result status="not found"/>. FreeSWITCH then applies its own busy treatment
# and hangs up - which is exactly what a caller heard.
#
# This adds the DEPARTMENT branch: it rings every member of the group, honours
# the group's own ring timeout and ring strategy, and sends an unanswered caller
# to the group's failover (voicemail, an extension, or a clean hangup).
#
# Reversible: the file it replaces is backed up next to it, and the rollback
# command is printed at the end.
set -euo pipefail
MCM_PATCH_DRY=''  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"

TARGET=/opt/fs-xml-api-1.2.5/dialplan_service.py
NEW="$(dirname "$0")/dialplan_service.patched.py"
STAMP=$(date +%Y%m%d-%H%M%S)

[ -f "$NEW" ] || { echo "missing $NEW"; exit 1; }

# Refuse to run against a file that is not the one this patch was built from.
EXPECTED=c20dc4fed91f7c7051427d28d662e04d
ACTUAL=$(md5sum "$TARGET" | cut -d' ' -f1)
if [ "$ACTUAL" != "$EXPECTED" ]; then
  echo "REFUSING: $TARGET has changed since this patch was built."
  echo "  expected $EXPECTED"
  echo "  found    $ACTUAL"
  echo "Somebody else has patched it. Re-build this patch against the live file."
  exit 1
fi

python3 -c "import ast,sys; ast.parse(open('$NEW').read())" || { echo "patched file does not parse"; exit 1; }

cp -a "$TARGET" "$TARGET.bak-group-routing-$STAMP"
cp "$NEW" "$TARGET"
echo "backed up to $TARGET.bak-group-routing-$STAMP"

systemctl restart fs-xml-api
sleep 2
systemctl is-active fs-xml-api

echo
echo "Applied. Now call a number that is set to Forward to Group."
echo "Watch it route:  journalctl -u fs-xml-api -f | grep -i group"
echo
echo "Roll back with:"
echo "  cp $TARGET.bak-group-routing-$STAMP $TARGET && systemctl restart fs-xml-api"
