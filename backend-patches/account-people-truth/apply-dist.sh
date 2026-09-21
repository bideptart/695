#!/usr/bin/env bash
# Apply the My Account / People truth changes to a DEPLOYED default-api.
#
# --check is the DEFAULT. Nothing is written unless --apply is given.
#
# WHY A PATCHER AND NOT A FILE COPY
#
# Production default-api has no src/ and its dist files carry hand-made fixes
# that no mirror here has — the rate-limit allow-list, the master-OTP allow-list
# and the IP allow-list have each been found that way. Copying a built
# UserController.js or authRoute.js over the live one silently drops them. So
# every edit below is an anchored insertion into the bytes that are actually on
# the box, each one refusing if its anchor is missing or already present.
#
# FOUR STEPS, EACH INDEPENDENT AND EACH NAMED
#
#   revoke     /api/invite/revoke                                      (PE-4)
#   pending    no role change while an invite is outstanding           (PE-4)
#   version    optional if_updated_at on the two saving routes         (MA-5)
#   pronouns   users.pronouns in the people list and the person detail (MA-6)
#
# Run one with --only <name>, or all four by default. They touch overlapping
# files, so they share ONE backup directory per run and one rollback.
#
# NOT DEPLOYED. This script has never been run against 104.194.8.181 or any
# other host. It has been run against a local copy of the real bytes fetched
# from 181 (see tests/patcher.test.cjs), which is a different and weaker claim.

set -euo pipefail

API="${1:-/var/www/prod/default-api}"
MODE="check"
ONLY=""
shift || true
while [ $# -gt 0 ]; do
  case "$1" in
    --apply) MODE="apply" ;;
    --check) MODE="check" ;;
    --rollback) MODE="rollback" ;;
    --only) shift; ONLY="${1:-}" ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
  shift
done

DIST="$API/dist"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP="$API/.account-people-truth-backup"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

wants() { [ -z "$ONLY" ] || [ "$ONLY" = "$1" ]; }

say() { printf '%s\n' "$*"; }
fail() { printf 'REFUSED: %s\n' "$*" >&2; exit 1; }

[ -d "$DIST" ] || fail "no dist at $DIST — is this a deployed default-api?"

# ---------------------------------------------------------------- rollback ---
# Restores from the newest backup set and VERIFIES each restored file's md5
# against the one recorded when the backup was taken. A rollback that put back
# the wrong bytes and said nothing would be worse than no rollback.
if [ "$MODE" = "rollback" ]; then
  LATEST="$(ls -1d "$BACKUP"/* 2>/dev/null | sort | tail -1 || true)"
  [ -n "$LATEST" ] || fail "no backup under $BACKUP"
  [ -f "$LATEST/MANIFEST" ] || fail "$LATEST has no MANIFEST — refusing to restore blind"
  say "Restoring from $LATEST"
  while IFS='  ' read -r sum rel; do
    [ -n "${rel:-}" ] || continue
    src="$LATEST/$(printf '%s' "$rel" | tr '/' '_')"
    [ -f "$src" ] || fail "backup is missing $rel"
    have="$(md5sum "$src" | awk '{print $1}')"
    [ "$have" = "$sum" ] || fail "backup copy of $rel has md5 $have, manifest says $sum"
    cp -p "$src" "$DIST/$rel"
    say "  restored $rel"
  done < "$LATEST/MANIFEST"
  for f in services/inviteRevoke.js middlewares/PendingRoleGuard.js middlewares/IfUpdatedAt.js; do
    [ -f "$DIST/$f" ] && rm -f "$DIST/$f" && say "  removed $f"
  done
  say "Rolled back. Restart default-api."
  exit 0
fi

# ------------------------------------------------------------------ checks ---
# Every edit is (file, section, anchor, insertion, marker).
#
#   section    a line that OPENS the block, matched first. Without it, an
#              anchor like `"uuid",` matches the Company attribute list four
#              hundred lines earlier — which is exactly what the first draft of
#              this script did, and why every attribute edit below is scoped.
#              A section of "" means "anywhere in the file".
#   anchor     the line inside that block to insert after.
#   marker     what makes this idempotent: already in the file means done.
#
# Every section string below is grepped for a count of exactly 1 before
# anything is written, so a build where one of these blocks was duplicated
# refuses rather than guesses.
EDITS=()
add_edit() { EDITS+=("$1"$'\x1f'"$2"$'\x1f'"$3"$'\x1f'"$4"$'\x1f'"$5"); }

INVITE_ROUTE_ADD='inviteRoute.post("/revoke", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, responseHelper_1.catchErrors)(inviteRevoke_1.revokeHandler));'
USER_UPDATE_GUARD='PendingRoleGuard_1.PendingRoleGuard, IfUpdatedAt_1.IfUpdatedAt, '
AUTH_SETTING_GUARD='IfUpdatedAt_1.IfUpdatedAt, '

INFO_BLOCK='const user_info = yield User_1.default.findOne({'
LIST_BLOCK='const users = yield User_1.default.findAndCountAll({'

if wants revoke; then
  add_edit "routers/inviteRoute.js" \
    '' \
    'inviteRoute.post("/resend"' \
    "$INVITE_ROUTE_ADD" \
    'inviteRoute.post("/revoke"'
fi

if wants version; then
  # /api/user/info must RETURN a version before any browser can send one back.
  # `low_balance_settings` is the anchor because it appears exactly once in the
  # whole file and it is inside this block.
  add_edit "controllers/UserController.js" \
    "$INFO_BLOCK" \
    '                    "low_balance_settings",' \
    '                    "updated_at",' \
    '"updated_at",'
fi

if wants pronouns; then
  # The people LIST, which is what the directory card and the person drawer
  # read. `users.pronouns` is a real column on 181 and /api/profile/update-self
  # already writes it; this is the one place it was not being selected.
  add_edit "controllers/UserController.js" \
    "$LIST_BLOCK" \
    '                    "job_title",' \
    '                    "pronouns",' \
    '"pronouns",'
fi

# ------------------------------------------------------------------- report --
say "default-api: $API"
say "mode:        $MODE"
say "steps:       ${ONLY:-revoke pending version pronouns}"
say ""

NEW_FILES=(services/inviteRevoke.js middlewares/PendingRoleGuard.js middlewares/IfUpdatedAt.js)

TODO=0
for f in "${NEW_FILES[@]}"; do
  if [ -f "$DIST/$f" ]; then
    say "  present  $f"
  else
    say "  WILL ADD $f"
    TODO=$((TODO + 1))
  fi
done

for edit in "${EDITS[@]}"; do
  IFS=$'\x1f' read -r file section anchor _ marker <<< "$edit"
  target="$DIST/$file"
  [ -f "$target" ] || fail "$file is not on this host"
  if grep -qF -- "$marker" "$target"; then
    say "  done      $file  ($marker)"
    continue
  fi
  if [ -n "$section" ]; then
    n="$(grep -cF -- "$section" "$target" || true)"
    [ "$n" = "1" ] || fail "$file has $n copies of the block [$section] — this patcher expects exactly 1 and will not guess which"
  fi
  grep -qF -- "$anchor" "$target" \
    || fail "$file does not contain the anchor [$anchor] — these are not the bytes this patcher was written for"
  say "  WILL EDIT $file  ($marker, inside ${section:-the whole file})"
  TODO=$((TODO + 1))
done

say ""
if [ "$MODE" = "check" ]; then
  say "$TODO change(s) to make. Nothing was written. Re-run with --apply."
  exit 0
fi
if [ "$TODO" -eq 0 ]; then
  say "Nothing to do. Already applied."
  exit 0
fi

# ------------------------------------------------------------------- apply ---
DEST="$BACKUP/$STAMP"
mkdir -p "$DEST"
: > "$DEST/MANIFEST"

for edit in "${EDITS[@]}"; do
  IFS=$'\x1f' read -r file _ _ _ marker <<< "$edit"
  target="$DIST/$file"
  flat="$(printf '%s' "$file" | tr '/' '_')"
  if [ ! -f "$DEST/$flat" ]; then
    cp -p "$target" "$DEST/$flat"
    printf '%s  %s\n' "$(md5sum "$DEST/$flat" | awk '{print $1}')" "$file" >> "$DEST/MANIFEST"
    say "  backed up $file"
  fi
done

for f in "${NEW_FILES[@]}"; do
  src="$HERE/default-api/dist/$f"
  [ -f "$src" ] || fail "this package is missing $f"
  mkdir -p "$(dirname "$DIST/$f")"
  cp "$src" "$DIST/$f"
  node --check "$DIST/$f" || fail "$f does not parse after copying"
  say "  added $f"
done

for edit in "${EDITS[@]}"; do
  IFS=$'\x1f' read -r file section anchor insert marker <<< "$edit"
  target="$DIST/$file"
  grep -qF -- "$marker" "$target" && { say "  skip $file (already)"; continue; }
  # Find the block first, then the first anchor line at or after it. awk rather
  # than sed: the inserted text carries slashes, quotes and parentheses, and
  # escaping those for sed is how a patcher corrupts the file it was meant to
  # edit. `open` starts true when there is no section, so an unscoped edit
  # behaves as it always did.
  awk -v section="$section" -v anchor="$anchor" -v insert="$insert" '
    BEGIN { open = (section == "") ? 1 : 0 }
    { print }
    !open && index($0, section) { open = 1; next }
    open && !done && index($0, anchor) { print insert; done = 1 }
    END { if (!done) exit 3 }
  ' "$target" > "$target.tmp-$STAMP" || fail "$file: the anchor [$anchor] was not found inside [$section] — nothing was written"
  mv "$target.tmp-$STAMP" "$target"
  node --check "$target" || fail "$file does not parse after editing — restore from $DEST"
  grep -qF -- "$marker" "$target" || fail "$file was edited but the marker [$marker] is not there — restore from $DEST"
  say "  edited $file  ($marker)"
done

# The requires for the three new modules, inserted beside an existing require
# in each router so the relative path is right whatever the file's depth.
for pair in \
  "routers/inviteRoute.js|const RoleGuard_1 = require(\"../middlewares/RoleGuard\");|const inviteRevoke_1 = require(\"../services/inviteRevoke\");" \
  "routers/userRoute.js|const RoleGuard_1 = require(\"../middlewares/RoleGuard\");|const PendingRoleGuard_1 = require(\"../middlewares/PendingRoleGuard\");" \
  "routers/authRoute.js|const AuthMiddleware_1 = __importDefault(require(\"../middlewares/AuthMiddleware\"));|const IfUpdatedAt_1 = require(\"../middlewares/IfUpdatedAt\");" ; do
  IFS='|' read -r file anchor insert <<< "$pair"
  target="$DIST/$file"
  [ -f "$target" ] || continue
  grep -qF -- "$insert" "$target" && continue
  grep -qF -- "$anchor" "$target" || fail "$file has no require anchor [$anchor]"
  if [ ! -f "$DEST/$(printf '%s' "$file" | tr '/' '_')" ]; then
    flat="$(printf '%s' "$file" | tr '/' '_')"
    cp -p "$target" "$DEST/$flat"
    printf '%s  %s\n' "$(md5sum "$DEST/$flat" | awk '{print $1}')" "$file" >> "$DEST/MANIFEST"
  fi
  awk -v anchor="$anchor" -v insert="$insert" '
    { print }
    !done && index($0, anchor) { print insert; done = 1 }
  ' "$target" > "$target.tmp-$STAMP"
  mv "$target.tmp-$STAMP" "$target"
  node --check "$target" || fail "$file does not parse after adding its require"
  say "  required $insert into $file"
done

say ""
say "Applied. Backup: $DEST"
say "Roll back with: bash $(basename "${BASH_SOURCE[0]}") $API --rollback"
say ""
say "STILL TO DO BY HAND, because each needs a judgement this script must not make:"
say "  * validators/AuthValidator.js — updateUserSettingValidation is a joi"
say "    object and will REJECT if_updated_at as an unknown key. Add"
say "    'if_updated_at: joi_1.default.string().allow(null, \"\").optional(),'"
say "    beside 'value:'. Without this, step 'version' turns every opted-in"
say "    save into a 400."
say "  * routers/userRoute.js and routers/authRoute.js — add the two guards to"
say "    the route lines. They are NOT inserted automatically: both lines are"
say "    long, carry live permission guards, and an anchored edit inside them"
say "    is the kind of change that should be read by a person before it runs."
say "      /update/:uuid?        add ${USER_UPDATE_GUARD}before CompanyPolicyLock_1"
say "      /assign-role-bulk-users add PendingRoleGuard_1.PendingRoleGuard"
say "      /update-user-setting  add ${AUTH_SETTING_GUARD}before CompanyPolicyLock_1"
say "  * pm2 restart default-api"
