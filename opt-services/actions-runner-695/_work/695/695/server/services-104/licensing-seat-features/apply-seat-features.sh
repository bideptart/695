#!/usr/bin/env bash
# Features follow the seat's plan (MCM_LICENSING_SEAT_FEATURES_V1) for default-api.
# Design: docs/LICENSING-SEAT-FEATURES.md. Kit: server/services-104/licensing-seat-features/.
#
#   bash server/services-104/licensing-seat-features/apply-seat-features.sh           # DRY RUN (default): patch a COPY, test it, change nothing
#   bash server/services-104/licensing-seat-features/apply-seat-features.sh --apply   # back up, migrate 002, patch live dist, restart default-api
#
# NEEDS the licensing kit (apply-licensing.sh, MCM_LICENSING_V1) installed first, with its
# companies plan-status write-back (helpers/licensing/store.sequelize.js syncCompany).
# patch_dist.py refuses a dist without it. In a dry run against a live tree that does not
# have it yet, the licensing kit is put on the COPY first so the tests still run, and the
# run says that --apply would refuse.
#
# What --apply changes, in this order (it stops at the first failure):
#   1. mysqldump of licensing_settings to /root/backups
#   2. migrations/002_seat_features.sql - additive, idempotent: licensing_settings.seat_features
#      (TINYINT NOT NULL DEFAULT 0) and index company_licenses(company_uuid, user_uuid)
#   3. patch_dist.py on the live dist/: new dist/helpers/licensing/seatPlan.js and six
#      patched files (see patch_dist.py). Each kept as <file>.bak-licensing-seat-<STAMP>
#   4. pm2 restart default-api (plain restart - never --update-env)
#   5. probe: default-api answers 401 with no session; otherwise the files are restored
#
# It installs the feature SWITCHED OFF. Nothing behaves differently until someone adds
#   LICENSING_SEAT_FEATURES=report      (then, owner's yes: on)
# to default-api's .env - WITH a leading newline - and runs plain `pm2 restart default-api`,
# and (for on) sets licensing_settings.seat_features = 1 for a pilot company.
#
# Not included: socket-api live-call controls (design point H), the portal (rbac.tsx,
# feature-gate.ts). Rollback: bash rollback.sh <STAMP> (dry run; add --apply).
set -uo pipefail

APPLY=0
for a in "$@"; do
  case "$a" in
    --apply) APPLY=1 ;;
    *) echo "STOPPING: unknown argument '$a'. Use no argument (dry run) or --apply." >&2; exit 2 ;;
  esac
done

KIT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LIC_KIT="$(cd "$KIT/../licensing" && pwd)"
LIVE="${DEFAULT_API_DIR:-/var/www/prod/default-api}"
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
PATCHED_FILES="middlewares/AuthMiddleware.js services/PermissionTreeService.js helpers/PlanEntitlementGuard.js helpers/DialTierGuard.js controllers/UserController.js controllers/VideoController.js"

say() { echo; echo "== $*"; }
die() { echo; echo "STOPPING: $*" >&2; exit 1; }
[ -f "$KIT/patch_dist.py" ] && [ -d "$LIVE/dist" ] || die "missing $KIT/patch_dist.py or $LIVE/dist"

say "1. what would change in the live files"
LIVE_OK=1
if python3 "$KIT/patch_dist.py" "$LIVE/dist" --check > "$WORK/live.check" 2> "$WORK/live.err"; then
  cat "$WORK/live.check"
else
  LIVE_OK=0
  sed 's/^/   /' "$WORK/live.err"
  [ $APPLY = 1 ] && die "the live files are not ready for this patch (above). Nothing was changed."
  echo "   --apply would REFUSE on this tree. The dry run continues on a copy to test the kit."
fi

say "2. patch a copy and test the copy"
cp -a "$LIVE/dist" "$WORK/orig" || die "could not copy $LIVE/dist"
if [ ! -d "$WORK/orig/helpers/licensing" ]; then
  echo "   the live tree has no licensing kit: installing it on the COPY only (install order: licensing kit first)"
  PATCH_STAMP="$STAMP" python3 "$LIC_KIT/patch_dist.py" "$WORK/orig" > /dev/null || die "the licensing kit could not be put on the copy"
fi
cp -a "$WORK/orig" "$WORK/dist"
PATCH_STAMP="$STAMP" python3 "$KIT/patch_dist.py" "$WORK/dist" > /dev/null || die "the copy could not be patched"
for f in $PATCHED_FILES helpers/licensing/seatPlan.js; do node --check "$WORK/dist/$f" || die "$f does not parse after patching"; done
echo "   every patched and new file parses"
python3 "$KIT/patch_dist.py" "$WORK/dist" --check | grep -q 'would' && die "a second run would change the copy again - the patch is not repeatable"
echo "   a second run finds nothing left to do"
env SEAT_ORIG_DIST="$WORK/orig" SEAT_PATCHED_DIST="$WORK/dist" node --test "$KIT"/test/*.test.cjs > "$WORK/test.out" 2>&1; RC=$?
printf '   %-34s' "tests on the patched copy:"; grep -E '^# (tests|pass|fail) ' "$WORK/test.out" | tr '\n' ' '; echo
if [ $RC != 0 ]; then
  grep -E '^not ok' -A12 "$WORK/test.out" | head -60
  die "tests failed on the patched copy. The live files were not touched."
fi

say "3. the migration (additive, idempotent)"
grep -oE "^CALL mcm_seat_add_(column|index)\('[a-z_]+', '[a-z_]+'" "$KIT/migrations/002_seat_features.sql" | sed "s/^CALL mcm_seat_add_/   add /; s/('/ /; s/', '/./; s/'$//"

if [ $APPLY = 0 ]; then
  say "DRY RUN - nothing was changed: no database write, no file written under $LIVE, no restart."
  [ $LIVE_OK = 1 ] && echo "   Re-run with --apply to back up, migrate, patch and restart default-api (feature stays off)." \
                   || echo "   Install the licensing kit first (licensing/apply-licensing.sh --apply), then re-run."
  exit 0
fi

say "4. database: back up, then migrate"
envv() { { grep -E "^$1=" "$LIVE/.env" || true; } | tail -1 | cut -d= -f2- | tr -d '\r"'"'"; }
DBN=$(envv DB_NAME); [ -n "$DBN" ] || die "DB_NAME not found in $LIVE/.env"
CNF="$WORK/my.cnf"; umask 077
printf '[client]\nhost=%s\nport=%s\nuser=%s\npassword=%s\n' "$(envv DB_HOST)" "$(envv DB_PORT)" "$(envv DB_USER)" "$(envv DB_PASSWORD)" > "$CNF"
mkdir -p /root/backups
DUMP="/root/backups/licensing-seat-before-$STAMP.sql"
mysqldump --defaults-extra-file="$CNF" --single-transaction --no-tablespaces "$DBN" licensing_settings > "$DUMP" \
  || die "the backup failed (is the licensing kit's 001 migration applied?); nothing was migrated."
echo "   backup: $DUMP ($(du -h "$DUMP" | cut -f1))"
mysql --defaults-extra-file="$CNF" "$DBN" < "$KIT/migrations/002_seat_features.sql" || die "the migration failed. It is idempotent: fix the cause and re-run."
echo "   migration applied"

say "5. patching the live files"
if ! grep -q 'would' "$WORK/live.check"; then
  echo "   the live files already carry this patch"
else
  PATCH_STAMP="$STAMP" python3 "$KIT/patch_dist.py" "$LIVE/dist" || die "patching failed. Compare the *.bak-licensing-seat-$STAMP files with the originals before restarting."
fi
restore() {
  for f in $PATCHED_FILES; do [ -f "$LIVE/dist/$f.bak-licensing-seat-$STAMP" ] && cp -a "$LIVE/dist/$f.bak-licensing-seat-$STAMP" "$LIVE/dist/$f"; done
  f="$LIVE/dist/helpers/licensing/seatPlan.js"
  if [ -f "$f.bak-licensing-seat-$STAMP" ]; then cp -a "$f.bak-licensing-seat-$STAMP" "$f"; else rm -f "$f"; fi
}
for f in $PATCHED_FILES helpers/licensing/seatPlan.js; do node --check "$LIVE/dist/$f" || { restore; die "$f does not parse on the live tree. Restored; nothing restarted."; }; done
echo "   patched and parsing (originals kept as *.bak-licensing-seat-$STAMP)"
grep -qE '^LICENSING_SEAT_FEATURES=(on|report)' "$LIVE/.env" && echo "   NOTE: .env already sets $(grep -E '^LICENSING_SEAT_FEATURES=' "$LIVE/.env" | tail -1)"

pm2 restart default-api > /dev/null || { restore; die "pm2 could not restart default-api. The originals were restored."; }
echo "   default-api restarted"

say "6. is default-api up?"
PORT=$(envv PORT); PORT=${PORT:-3000}
code() { curl -s -o /dev/null -m 5 -w '%{http_code}' -X "$1" -H 'Content-Type: application/json' -d '{}' "http://127.0.0.1:$PORT$2"; }
for _ in $(seq 1 40); do
  if [ "$(code POST /api/company-license/list)" = "401" ] && [ "$(code GET /api/user/info)" = "401" ]; then
    say "DONE - seat features installed, switched OFF (stamp $STAMP)"
    echo "Next (owner's yes): add LICENSING_SEAT_FEATURES=report to $LIVE/.env with a leading newline, plain pm2 restart default-api,"
    echo "      read 'seatFeatures: would differ' lines in pm2 logs default-api for 24 h; then a pilot org: seat_features=1 + on."
    echo "Rollback: bash $KIT/rollback.sh $STAMP            # dry run, then --apply"
    exit 0
  fi
  sleep 1
done
echo "   default-api did not come back as expected - restoring the dist files"
restore
pm2 restart default-api > /dev/null
die "rolled back to the original dist files and restarted. The new column stays (unused). Look at: pm2 logs default-api --err --lines 40"
