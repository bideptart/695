#!/usr/bin/env bash
#
# Only unassign a number your own company owns.
#
# THE HOLE. `POST /api/did/remove-assign-did` destructures `company_uuid` from
# the caller's session and then never uses it. `unassignDidNumber` matches on
# the number alone:
#
#     const findDid = await DIDNumber.findOne({ where: { did_number: sanitizeNumber } });
#
# So any authenticated user of any tenant can unassign ANY company's number by
# knowing the number - taking somebody else's line off its owner, clearing that
# person's caller ID and re-pointing their default outbound number. Numbers are
# guessable; this needs no privilege beyond being signed in anywhere.
#
# Found while tracing the fax buy-to-assign flow, which calls the sibling
# endpoint. It is not a fax bug - it applies to every DID on the platform.
#
# THE FIX. Check the number belongs to the caller's company before unassigning
# it. The refusal deliberately reuses the existing "DID Number does not found."
# wording so this cannot be used to probe which numbers exist on other tenants.
#
# This does NOT touch `unassignDidNumber` itself: the re-assign path inside
# assignDid also calls it, having already resolved the row, and widening the
# helper would change that path too.
#
#   bash apply-unassign-scope.sh            # report only
#   bash apply-unassign-scope.sh --apply    # patch, back up, syntax-check

set -uo pipefail

APP=/var/www/prod/default-api
F="$APP/dist/controllers/DID/DidController.js"
EXPECTED_MD5=b79bcc9ef3ba70dc1eb088e119335cdd
MARKER="MCM_UNASSIGN_TENANT_SCOPE_V1"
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

COUNT=$(python3 - "$F" <<'PY'
import io, sys
s = io.open(sys.argv[1], encoding='utf-8').read()
print(s.count('''            const { company_uuid } = req.auth;
            const { did_number } = req.body;
            const result = yield unassignDidNumber(did_number);'''))
PY
)
echo "anchor:   $COUNT occurrence(s)"
[ "$COUNT" = "1" ] || die "expected exactly 1 anchor, found $COUNT."

if [ -z "$APPLY" ]; then
  echo; echo "Report only. Re-run with --apply to patch."; exit 0
fi

BAK="$F.bak-unassign-scope-$(date +%Y%m%d-%H%M%S)"
cp -a "$F" "$BAK" || die "could not back up"
echo "backup:   $BAK"

python3 - "$F" <<'PY' || exit 1
import io, sys
p = sys.argv[1]
s = io.open(p, encoding='utf-8').read()
a = '''            const { company_uuid } = req.auth;
            const { did_number } = req.body;
            const result = yield unassignDidNumber(did_number);'''
r = '''            const { company_uuid } = req.auth;
            const { did_number } = req.body;
            /*MCM_UNASSIGN_TENANT_SCOPE_V1
              `company_uuid` was read from the session and then never used, and
              unassignDidNumber matches on the number alone - so any signed-in
              user of any tenant could unassign ANY company's number by knowing
              it, clearing the owner's caller ID with it. The refusal below
              reuses the not-found wording on purpose, so this cannot be used to
              probe which numbers exist on other tenants. */
            const scopedNumber = CommonHelper_1.default.sanitizePhoneNumber(did_number, false);
            const ownedByCaller = yield DIDNumber_1.default.findOne({
                where: {
                    company_uuid,
                    did_number: {
                        [sequelize_1.Op.or]: [
                            { [sequelize_1.Op.eq]: did_number },
                            { [sequelize_1.Op.eq]: scopedNumber },
                        ],
                    },
                },
                attributes: ["uuid"],
            });
            if (!ownedByCaller) {
                return _super.sendError.call(this, res, "DID Number does not found.");
            }
            const result = yield unassignDidNumber(did_number);'''
if s.count(a) != 1:
    sys.stderr.write("anchor moved under us\n"); sys.exit(1)
io.open(p, 'w', encoding='utf-8').write(s.replace(a, r))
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
