#!/usr/bin/env bash
#
# A fax may only be sent FROM a number the sender owns.
#
# THE HOLE. sendFax looks `senderDid` up scoped to the caller's company, then
# uses it for exactly one thing: the same-company test. That test is skipped
# when the lookup finds nothing - so a `from` the caller does NOT own falls
# straight through and the fax is sent. The composer's dropdown was the only
# thing deciding whose number went on the fax, and a dropdown is not a control.
#
# Anyone who can call the endpoint can put another tenant's fax number, or any
# number at all, in the From field. The charge lands on their own account, so
# nothing looks wrong from the billing side. That is caller-ID spoofing on a
# medium where the sender's identity IS the point - and in the US the sender's
# identity on a fax header is a legal requirement, not a courtesy.
#
# Also refuses a voice-only number, which Telnyx rejects further down the line
# with a message nobody outside this building can read - and only AFTER the
# usage has been reserved.
#
# Re-cut for the dist-only server, 28 Sep 2026 (host 104.131.68.96).
#
#   bash apply-sender-ownership.sh            # report only
#   bash apply-sender-ownership.sh --apply    # patch, back up, syntax-check

set -uo pipefail

APP=/var/www/prod/default-api
F="$APP/dist/controllers/FaxController.js"
EXPECTED_MD5=360af3efa638e816da1d7da5618f1477
MARKER="MCM_FAX_SENDER_OWNERSHIP_V1"
APPLY=""
[ "${1:-}" = "--apply" ] && APPLY=1

die() { echo; echo "STOPPING: $*"; exit 1; }
[ -f "$F" ] || die "not found: $F"

if grep -q "$MARKER" "$F"; then
  echo "already patched ($MARKER present) - nothing to do."
  exit 0
fi

ACTUAL_MD5=$(md5sum "$F" | awk '{print $1}')
echo "file:     $F"
echo "md5:      $ACTUAL_MD5"
[ "$ACTUAL_MD5" = "$EXPECTED_MD5" ] || die "md5 does not match the file this patch was
  written against ($EXPECTED_MD5). Somebody has changed it. Re-read the file and
  re-cut the patch rather than forcing it."

COUNTS=$(python3 - "$F" <<'PY'
import io, sys
s = io.open(sys.argv[1], encoding='utf-8').read()
a1 = '''                    DIDNumber_1.default.findOne({
                        where: {
                            company_uuid: companyUuid,
                            did_number: from,
                            deleted_at: null,
                        },
                        attributes: ["company_uuid", "did_number"],
                    }),'''
a2 = '                if (senderDid && receiverDid && String(senderDid.company_uuid) === String(receiverDid.company_uuid)) {'
print(s.count(a1), s.count(a2))
PY
)
echo "anchors:  sender-lookup=$(echo $COUNTS | cut -d' ' -f1)  same-company-if=$(echo $COUNTS | cut -d' ' -f2)"
[ "$COUNTS" = "1 1" ] || die "expected exactly one of each anchor, found: $COUNTS"

if [ -z "$APPLY" ]; then
  echo; echo "Report only. Re-run with --apply to patch."; exit 0
fi

BAK="$F.bak-sender-ownership-$(date +%Y%m%d-%H%M%S)"
cp -a "$F" "$BAK" || die "could not back up"
echo "backup:   $BAK"

python3 - "$F" <<'PY' || exit 1
import io, sys
p = sys.argv[1]
s = io.open(p, encoding='utf-8').read()

a1 = '''                    DIDNumber_1.default.findOne({
                        where: {
                            company_uuid: companyUuid,
                            did_number: from,
                            deleted_at: null,
                        },
                        attributes: ["company_uuid", "did_number"],
                    }),'''
r1 = '''                    DIDNumber_1.default.findOne({
                        where: {
                            company_uuid: companyUuid,
                            did_number: from,
                            deleted_at: null,
                        },
                        /*MCM_FAX_SENDER_OWNERSHIP_V1*/
                        attributes: ["company_uuid", "did_number", "is_fax_enabled"],
                    }),'''

a2 = '                if (senderDid && receiverDid && String(senderDid.company_uuid) === String(receiverDid.company_uuid)) {'
r2 = '''                /* The sender has to own the number it is sending from.

                   `senderDid` is looked up scoped to the caller's company, but
                   its only use was the same-company test below - which is
                   SKIPPED when the lookup finds nothing. So a `from` the caller
                   did not own fell straight through, and the composer's
                   dropdown was the only thing deciding whose number went on the
                   fax. A dropdown is not a control. */
                if (!senderDid) {
                    throw this.createAppError("That fax number is not on this account.", 403);
                }
                /* A voice number cannot send a fax. Telnyx rejects it further
                   down the line with a message nobody outside this building can
                   read, and only after the usage has been reserved. */
                if (!senderDid.is_fax_enabled) {
                    throw this.createAppError("That number is not set up for fax.", 422);
                }
                if (receiverDid && String(senderDid.company_uuid) === String(receiverDid.company_uuid)) {'''

if s.count(a1) != 1 or s.count(a2) != 1:
    sys.stderr.write("anchors moved under us\n"); sys.exit(1)
io.open(p, 'w', encoding='utf-8').write(s.replace(a1, r1).replace(a2, r2))
print("patched")
PY

if ! node --check "$F" >/dev/null 2>&1; then
  cp -a "$BAK" "$F"
  die "patched file failed node --check. Restored from backup; nothing changed."
fi
echo "syntax:   node --check OK"
echo
echo "DONE. Restart to pick it up:   pm2 restart default-api"
echo "Rollback:                      cp -a $BAK $F && pm2 restart default-api"
