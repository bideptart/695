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
# every edit below is an anchored change to the bytes that are actually on the
# box, each one refusing if its anchor is missing, ambiguous, or already there.
#
# FOUR STEPS, EACH INDEPENDENT AND EACH NAMED
#
#   revoke     POST /api/invite/revoke, scoped and audited              (PE-4)
#   pending    no role change while an invite is outstanding            (PE-4)
#   version    optional if_updated_at, END TO END                       (MA-5)
#   pronouns   users.pronouns in the people list                        (MA-6)
#
# Run one with --only <name>, or all four by default.
#
# THERE ARE NO HAND STEPS LEFT EXCEPT THE RESTART (MA-5-c)
#
# The previous version of this script left two edits to be made by hand, and
# one of them was load-bearing in the worst way. `version` adds "updated_at" to
# /api/user/info, so the browser starts finding a version and starts sending
# `if_updated_at`. `updateUserSettingValidation` is a bare joi object with no
# allowUnknown, and `middlewares/validator.js` answers **422** on a schema
# error — and it runs BEFORE any middleware this script mounts. So applying
# `version` while the joi key was still a hand step broke every preferences and
# notifications save for every user, with a status the browser did not
# recognise as a conflict.
#
# Both are automated now, in the SAME step and the same atomic write:
#   * validators/AuthValidator.js  — if_updated_at accepted as optional
#   * routers/authRoute.js         — IfUpdatedAt on /update-user-setting
#   * routers/userRoute.js         — IfUpdatedAt on /update/:uuid?
#   * controllers/UserController.js — "updated_at" in info, AND the capability
#                                     flag the browser feature-detects on
# and `version` REFUSES to run at all unless the validator edit is already
# applied or is in this same run. See `assert_version_is_safe`.
#
# WRITES ARE TWO-PHASE
#
# Every edit is made to a private copy of the tree, every copy is `node --check`ed
# and marker-verified, and only when ALL of them pass is anything moved into
# dist. A run that refuses half way leaves the live tree untouched rather than
# half patched. `--rollback` is two-phase for the same reason: every backup's
# md5 is verified BEFORE the first file is restored (PATCH-a).
#
# NOT DEPLOYED. This script has never been run against 104.194.8.181 or any
# other host. It has been run against a local copy of the real bytes fetched
# from 181 (see tests/patcher.test.cjs), which is a different and weaker claim.

set -euo pipefail
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"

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

case "$ONLY" in
  ""|revoke|pending|version|pronouns) ;;
  *) echo "unknown step: $ONLY (revoke, pending, version, pronouns)" >&2; exit 2 ;;
esac

wants() { [ -z "$ONLY" ] || [ "$ONLY" = "$1" ]; }

say() { printf '%s\n' "$*"; }
fail() { printf 'REFUSED: %s\n' "$*" >&2; exit 1; }

[ -d "$DIST" ] || fail "no dist at $DIST — is this a deployed default-api?"

US=$'\x1f'

# ---------------------------------------------------------------- rollback ---
# TWO-PHASE (PATCH-a). The old version checked each backup's md5 as it restored
# it, so a tampered backup half way down the manifest left the tree with some
# files original and the rest patched — and rollback is exactly what runs when
# something is already wrong. Now every entry is verified first and nothing is
# touched unless all of them verify.
if [ "$MODE" = "rollback" ]; then
  LATEST="$(ls -1d "$BACKUP"/* 2>/dev/null | sort | tail -1 || true)"
  [ -n "$LATEST" ] || fail "no backup under $BACKUP"
  [ -f "$LATEST/MANIFEST" ] || fail "$LATEST has no MANIFEST — refusing to restore blind"

  say "Verifying every backup in $LATEST before touching anything"
  BAD=""
  COUNT=0
  while IFS='  ' read -r sum rel; do
    [ -n "${rel:-}" ] || continue
    COUNT=$((COUNT + 1))
    src="$LATEST/$(printf '%s' "$rel" | tr '/' '_')"
    if [ ! -f "$src" ]; then
      BAD="$BAD\n  MISSING  $rel"
      continue
    fi
    have="$(md5sum "$src" | awk '{print $1}')"
    if [ "$have" != "$sum" ]; then
      BAD="$BAD\n  MD5      $rel has $have, manifest says $sum"
      continue
    fi
    say "  verified $rel"
  done < "$LATEST/MANIFEST"

  [ "$COUNT" -gt 0 ] || fail "$LATEST/MANIFEST is empty — refusing to restore blind"

  if [ -n "$BAD" ]; then
    printf 'REFUSED: %s backup(s) in %s did not verify. NOTHING WAS RESTORED and no file was changed:%b\n' \
      "$(printf '%b' "$BAD" | grep -c .)" "$LATEST" "$BAD" >&2
    exit 1
  fi

  say "All $COUNT verified. Restoring."
  while IFS='  ' read -r sum rel; do
    [ -n "${rel:-}" ] || continue
    cp -p "$LATEST/$(printf '%s' "$rel" | tr '/' '_')" "$DIST/$rel"
    say "  restored $rel"
  done < "$LATEST/MANIFEST"
  for f in services/inviteRevoke.js middlewares/PendingRoleGuard.js middlewares/IfUpdatedAt.js; do
    [ -f "$DIST/$f" ] && rm -f "$DIST/$f" && say "  removed $f"
  done
  say "Rolled back. Restart default-api."
  exit 0
fi

# ------------------------------------------------------------------- edits ---
# Every edit is (kind, file, section, find, payload, marker, line_md5).
#
#   kind       INSERT = put `payload` on its own line after the found line.
#              SUBST  = replace `find` with `payload` INSIDE the found line.
#   section    a line that OPENS the block, matched first. Without it an anchor
#              like `"job_title",` matches three places in UserController.js —
#              one of them a comment — and the first draft of this script put
#              the pronoun in the wrong one. A section of "" means the whole
#              file. Every section string must appear EXACTLY ONCE.
#   find       the text identifying the line, inside that block. Must match
#              exactly one line.
#   marker     what makes this idempotent: already in the file means done.
#   line_md5   the md5 of that whole line as it is on 181 today. Section
#              scoping picks the right line; this pins its CONTENTS, so a line
#              that has been edited by somebody else since is refused rather
#              than edited again. Two `"job_title",` lines share an md5, which
#              is why both guards are needed and neither is enough alone.
EDITS=()
add_edit() {
  EDITS+=("$1$US$2$US$3$US$4$US$5$US$6$US$7")
}

INFO_BLOCK='const user_info = yield User_1.default.findOne({'
LIST_BLOCK='const users = yield User_1.default.findAndCountAll({'
VALIDATION_BLOCK='exports.updateUserSettingValidation = joi_1.default.object({'

# ---- revoke (PE-4, and PE-4-b: scoped like /user/restore/:uuid) -------------
# RequireInScope carries the target reader because this route takes the uuid
# from the body, not the path. Without it a Location admin could take back an
# invite for somebody outside their offices — every other people verb is scoped
# and this one was not.
REVOKE_ROUTE='inviteRoute.post("/revoke", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, PermissionGuard_1.RequireInScope)("account_setting.access.USER.action.invite_revoke", (req) => { var _a; return (_a = req.body) === null || _a === void 0 ? void 0 : _a.user_uuid; }), (0, responseHelper_1.catchErrors)(inviteRevoke_1.revokeHandler));'

if wants revoke; then
  add_edit INSERT "routers/inviteRoute.js" '' \
    'inviteRoute.post("/resend"' \
    "$REVOKE_ROUTE" \
    'inviteRoute.post("/revoke"' \
    '0ad378c7fdc36f9569d169f2f214b675'
fi

# ---- version (MA-5, and MA-5-c: nothing left by hand) ----------------------
if wants version; then
  # 1. /api/user/info must RETURN a version before any browser can send one.
  add_edit INSERT "controllers/UserController.js" "$INFO_BLOCK" \
    '"low_balance_settings",' \
    '                    "updated_at",' \
    '"updated_at",' \
    '29444e004fec63d572ba622bd712dc94'

  # 2. The capability the browser feature-detects on. It is added by THIS step,
  #    which is the step that also teaches the validator the key and mounts the
  #    guard — so a browser seeing it knows all of that is in place. Detecting
  #    "is updated_at present" instead would be exactly the 422 trap: a version
  #    appears the moment edit 1 lands, whether anything can accept it or not.
  add_edit INSERT "controllers/UserController.js" "$INFO_BLOCK" \
    'response["device_token"] = current_device_uuid;' \
    '            response["supports_if_updated_at"] = true;' \
    'supports_if_updated_at' \
    '756c294c104b081df0331e502541a18e'

  # 3. THE EDIT THAT WAS A HAND STEP. joi defaults to allowUnknown:false and
  #    validator.js answers 422, ahead of every middleware below.
  add_edit INSERT "validators/AuthValidator.js" "$VALIDATION_BLOCK" \
    'joi_1.default.string().required(), joi_1.default.object().required())' \
    '    if_updated_at: joi_1.default.string().allow(null, "").optional(),' \
    'if_updated_at' \
    '8f26147f8c15244312143e86d91fa7ac'

  # 4. The guard on /update-user-setting.
  add_edit SUBST "routers/authRoute.js" '' \
    'AuthMiddleware_1.default, CompanyPolicyLock_1.CompanyPolicyLock,' \
    'AuthMiddleware_1.default, IfUpdatedAt_1.IfUpdatedAt, CompanyPolicyLock_1.CompanyPolicyLock,' \
    'IfUpdatedAt_1.IfUpdatedAt' \
    '679e4ad78a70c34292274df407aa7181'
fi

# ---- pending (PE-4) --------------------------------------------------------
if wants pending; then
  add_edit SUBST "routers/userRoute.js" '' \
    '(0, validator_1.validate)(UserValidator_1.assignBulkRoleByRoleId)' \
    'PendingRoleGuard_1.PendingRoleGuard, (0, validator_1.validate)(UserValidator_1.assignBulkRoleByRoleId)' \
    'PendingRoleGuard_1.PendingRoleGuard, (0, validator_1.validate)' \
    '449eef73f8c28504e7c3cf605fa6e49c'
fi

# ---- the /update/:uuid? line, which BOTH steps want ------------------------
# One line, two guards, one edit. Built from the steps actually selected, so
# `--only pending` never mounts the version check and `--only version` never
# mounts the role guard. Running the two as SEPARATE --only invocations is
# refused by the md5 pin, with a message saying so: run them together, or roll
# back first. That is deliberate — a pin that accepted several prior states
# would accept a state nobody had checked.
UPDATE_GUARDS=""
wants pending && UPDATE_GUARDS="${UPDATE_GUARDS}PendingRoleGuard_1.PendingRoleGuard, "
wants version && UPDATE_GUARDS="${UPDATE_GUARDS}IfUpdatedAt_1.IfUpdatedAt, "
if [ -n "$UPDATE_GUARDS" ]; then
  UPDATE_FIND='CompanyPolicyLock_1.CompanyPolicyLock, VoicemailPinPolicy_1.VoicemailPinPolicy, (0, responseHelper_1.catchErrors)(Main.update));'
  add_edit SUBST "routers/userRoute.js" '' \
    "$UPDATE_FIND" \
    "${UPDATE_GUARDS}${UPDATE_FIND}" \
    "${UPDATE_GUARDS}CompanyPolicyLock_1.CompanyPolicyLock" \
    '0c2613453b44c0d4c7a90c1f15b4ad9a'
fi

# ---- pronouns (MA-6) -------------------------------------------------------
if wants pronouns; then
  add_edit INSERT "controllers/UserController.js" "$LIST_BLOCK" \
    '"job_title",' \
    '                    "pronouns",' \
    '"pronouns",' \
    '9388ccbdde5084b8a71041f2cb2f3b1e'
fi

# ---- the requires the new modules need -------------------------------------
REQUIRES=()
add_require() { REQUIRES+=("$1$US$2$US$3"); }

if wants revoke; then
  add_require "routers/inviteRoute.js" 'const RoleGuard_1 = require("../middlewares/RoleGuard");' \
    'const inviteRevoke_1 = require("../services/inviteRevoke");'
  # inviteRoute.js does not require PermissionGuard today; RequireInScope needs it.
  add_require "routers/inviteRoute.js" 'const RoleGuard_1 = require("../middlewares/RoleGuard");' \
    'const PermissionGuard_1 = require("../middlewares/PermissionGuard");'
fi
if wants pending; then
  add_require "routers/userRoute.js" 'const RoleGuard_1 = require("../middlewares/RoleGuard");' \
    'const PendingRoleGuard_1 = require("../middlewares/PendingRoleGuard");'
fi
if wants version; then
  add_require "routers/authRoute.js" 'const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));' \
    'const IfUpdatedAt_1 = require("../middlewares/IfUpdatedAt");'
  add_require "routers/userRoute.js" 'const RoleGuard_1 = require("../middlewares/RoleGuard");' \
    'const IfUpdatedAt_1 = require("../middlewares/IfUpdatedAt");'
fi

# --------------------------------------------------- the MA-5-c safety gate --
# `version` may not be applied unless the validator will accept if_updated_at.
# Applying the info-attribute edit alone makes every opted-in save 422 at the
# validator, before anything this script mounts. The check is written as a
# REFUSAL rather than a warning because the old script printed a warning after
# the fact and the tree was already patched by then.
VERSION_UNSAFE_WHY="step 'version' adds \"updated_at\" to /api/user/info, so every browser
         immediately starts finding a version and sending if_updated_at. Unless
         updateUserSettingValidation accepts that key, middlewares/validator.js
         answers 422 — BEFORE any middleware this script mounts, and with a
         status the website does not read as a conflict. Every preferences and
         notifications save, for every user, would break.
         The validator edit is PART of this step and cannot be skipped."

assert_version_is_safe() {
  wants version || return 0
  local validator="$DIST/validators/AuthValidator.js"

  # Already applied by an earlier run: nothing to prove.
  if grep -qF -- 'if_updated_at' "$validator" 2>/dev/null; then
    return 0
  fi

  [ -f "$validator" ] \
    || fail "$VERSION_UNSAFE_WHY
         validators/AuthValidator.js is not on this host at all, so the key
         cannot be added. Refusing 'version'. Nothing was written."

  # It must be in this run, and it must be APPLICABLE in this run.
  local scheduled=0
  for edit in "${EDITS[@]}"; do
    IFS="$US" read -r _ file _ _ _ marker _ <<< "$edit"
    if [ "$file" = "validators/AuthValidator.js" ] && [ "$marker" = "if_updated_at" ]; then
      scheduled=1
    fi
  done
  [ "$scheduled" = "1" ] \
    || fail "$VERSION_UNSAFE_WHY
         The validator edit is not scheduled in this run. Refusing 'version'."

  grep -qF -- "$VALIDATION_BLOCK" "$validator" \
    || fail "$VERSION_UNSAFE_WHY
         updateUserSettingValidation is not in validators/AuthValidator.js on
         this host, so the key cannot be added where it is needed. This is not
         the build this patcher was written for. Refusing 'version'.
         Nothing was written."

  grep -qF -- 'joi_1.default.string().required(), joi_1.default.object().required())' "$validator" \
    || fail "$VERSION_UNSAFE_WHY
         updateUserSettingValidation is on this host but does not look like the
         build this patcher was written for, so there is nowhere proven to put
         the key. Refusing 'version'. Nothing was written."
}
assert_version_is_safe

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

# Locate the line an edit applies to, refusing anything ambiguous. Prints the
# 1-based line number on stdout. awk rather than grep -n so the section is
# honoured and the search is plain text, never a regex.
locate_line() {
  local target="$1" section="$2" find="$3"
  awk -v section="$section" -v find="$find" '
    BEGIN { open = (section == "") ? 1 : 0; n = 0 }
    !open && index($0, section) { open = 1; next }
    open && index($0, find) { n++; line = NR }
    END { if (n != 1) { print "AMBIGUOUS " n; exit 0 } print line }
  ' "$target"
}

md5_of_line() {
  local target="$1" n="$2"
  awk -v n="$n" 'NR == n { printf "%s", $0 }' "$target" | md5sum | awk '{print $1}'
}

PENDING_EDITS=()
for edit in "${EDITS[@]}"; do
  IFS="$US" read -r kind file section find payload marker md5 <<< "$edit"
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

  where="$(locate_line "$target" "$section" "$find")"
  case "$where" in
    AMBIGUOUS*) fail "$file: [$find] matches $(printf '%s' "$where" | awk '{print $2}') lines inside ${section:-the whole file} — this patcher expects exactly 1 and will not guess which" ;;
    ""|0) fail "$file does not contain [$find] inside ${section:-the whole file} — these are not the bytes this patcher was written for" ;;
  esac

  have="$(md5_of_line "$target" "$where")"
  if [ "$have" != "$md5" ]; then
    # PATCH-b. The commonest md5 mismatch is not drift at all: it is this
    # patcher's OWN earlier --only run. Every step is pinned to the shared
    # /update line as it was BEFORE any step touched it, so a second --only
    # afterwards is refused with a message that reads like somebody else edited
    # the box. Say which of our own steps is already there instead.
    line_text="$(awk -v n="$where" 'NR == n { print }' "$target")"
    already=""
    for pair in "pending${US}PendingRoleGuard_1.PendingRoleGuard" "version${US}IfUpdatedAt_1.IfUpdatedAt"; do
      step="${pair%%"$US"*}"; token="${pair#*"$US"}"
      [ "$step" = "$ONLY" ] && continue
      case "$line_text" in *"$token"*) already="${already:+$already and }$step" ;; esac
    done
    [ -n "$already" ] && fail "$file line $where already carries this patcher's own step $already. That is not drift: you applied $already on its own earlier, and every step is pinned to this line as it was BEFORE any of them ran. Either roll back first (--rollback) and then run the remaining steps together in ONE run, or leave it as it is. Nothing was written."
    fail "$file line $where has md5 $have, this patcher is pinned to $md5 — that line has been changed since this patch was written. Nothing was written."
  fi

  say "  WILL $kind $file:$where  ($marker, inside ${section:-the whole file})"
  PENDING_EDITS+=("$edit$US$where")
  TODO=$((TODO + 1))
done

for pair in "${REQUIRES[@]}"; do
  IFS="$US" read -r file anchor insert <<< "$pair"
  target="$DIST/$file"
  [ -f "$target" ] || continue
  grep -qF -- "$insert" "$target" && continue
  grep -qF -- "$anchor" "$target" || fail "$file has no require anchor [$anchor]"
  say "  WILL REQUIRE $(printf '%s' "$insert" | cut -c1-58)… into $file"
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
# TWO-PHASE. Everything is built in WORK, checked there, and only then moved
# into dist. A refusal below leaves the live tree exactly as it was.
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

stage() {
  local file="$1"
  local dest="$WORK/$file"
  [ -f "$dest" ] && return 0
  mkdir -p "$(dirname "$dest")"
  cp -p "$DIST/$file" "$dest"
}

TOUCHED=()
remember() {
  local file="$1"
  for t in ${TOUCHED[@]+"${TOUCHED[@]}"}; do [ "$t" = "$file" ] && return 0; done
  TOUCHED+=("$file")
}

for edit in ${PENDING_EDITS[@]+"${PENDING_EDITS[@]}"}; do
  IFS="$US" read -r kind file section find payload marker md5 where <<< "$edit"
  stage "$file"
  remember "$file"
  work="$WORK/$file"

  # The line number was computed on the live file; re-locate inside the staged
  # copy, because an earlier edit to the SAME file may have shifted it.
  where="$(locate_line "$work" "$section" "$find")"
  case "$where" in AMBIGUOUS*|""|0) fail "$file: [$find] no longer resolves after an earlier edit — nothing was written" ;; esac

  if [ "$kind" = "INSERT" ]; then
    awk -v n="$where" -v insert="$payload" '{ print } NR == n { print insert }' "$work" > "$work.new"
  else
    # Plain-text replacement on that one line. index()/substr() rather than sub()
    # because the payload carries slashes, quotes, backticks and parentheses,
    # and escaping those for a regex is how a patcher corrupts what it edits.
    awk -v n="$where" -v find="$find" -v repl="$payload" '
      NR == n {
        i = index($0, find)
        if (i == 0) { exit 3 }
        print substr($0, 1, i - 1) repl substr($0, i + length(find))
        next
      }
      { print }
    ' "$work" > "$work.new" || fail "$file: [$find] vanished from line $where — nothing was written"
  fi
  mv "$work.new" "$work"
  grep -qF -- "$marker" "$work" || fail "$file was edited but the marker [$marker] is not there — nothing was written"
  say "  staged $kind $file  ($marker)"
done

for pair in ${REQUIRES[@]+"${REQUIRES[@]}"}; do
  IFS="$US" read -r file anchor insert <<< "$pair"
  [ -f "$DIST/$file" ] || continue
  stage "$file"
  work="$WORK/$file"
  grep -qF -- "$insert" "$work" && continue
  grep -qF -- "$anchor" "$work" || fail "$file has no require anchor [$anchor] — nothing was written"
  remember "$file"
  awk -v anchor="$anchor" -v insert="$insert" '
    { print }
    !done && index($0, anchor) { print insert; done = 1 }
  ' "$work" > "$work.new"
  mv "$work.new" "$work"
  say "  staged require into $file"
done

for file in ${TOUCHED[@]+"${TOUCHED[@]}"}; do
  node --check "$WORK/$file" || fail "$file does not parse after editing — NOTHING WAS WRITTEN"
done

for f in "${NEW_FILES[@]}"; do
  src="$HERE/default-api/dist/$f"
  [ -f "$src" ] || fail "this package is missing $f"
  node --check "$src" || fail "$f in this package does not parse — nothing was written"
done

# Everything checks out. Back up, then move.
DEST="$BACKUP/$STAMP"
mkdir -p "$DEST"
: > "$DEST/MANIFEST"
for file in ${TOUCHED[@]+"${TOUCHED[@]}"}; do
  flat="$(printf '%s' "$file" | tr '/' '_')"
  cp -p "$DIST/$file" "$DEST/$flat"
  printf '%s  %s\n' "$(md5sum "$DEST/$flat" | awk '{print $1}')" "$file" >> "$DEST/MANIFEST"
  say "  backed up $file"
done

for file in ${TOUCHED[@]+"${TOUCHED[@]}"}; do
  cp "$WORK/$file" "$DIST/$file"
  say "  wrote $file"
done

for f in "${NEW_FILES[@]}"; do
  mkdir -p "$(dirname "$DIST/$f")"
  cp "$HERE/default-api/dist/$f" "$DIST/$f"
  node --check "$DIST/$f" || fail "$f does not parse after copying — restore from $DEST"
  say "  added $f"
done

say ""
say "Applied. Backup: $DEST"
say "Roll back with: bash $(basename "${BASH_SOURCE[0]}") $API --rollback"
say ""
# PATCH-b. This used to say "there is no hand edit to make, all three route
# lines are applied" after EVERY run, including `--only pending`, which applies
# one of them. The epilogue now reports the run that actually happened.
if [ -n "$ONLY" ]; then
  REMAINING=""
  for step in revoke pending version pronouns; do
    [ "$step" = "$ONLY" ] && continue
    REMAINING="${REMAINING:+$REMAINING, }$step"
  done
  say "Applied STEP \"$ONLY\" ONLY. NOT applied: $REMAINING."
  say "There is no hand edit to make for the step that ran — everything it needs"
  say "is above. But this is not the whole patch."
  say ""
  say "The remaining steps are not optional extras — they are the rest of this"
  say "patch. Two of them (pending, version) share the /update route line and are"
  say "each pinned to it as it was BEFORE any step ran, so running another one"
  say "now will be REFUSED, and correctly. To get the rest: roll back with"
  say "  bash $(basename "${BASH_SOURCE[0]}") $API --rollback"
  say "and then run this patcher ONCE with no --only."
else
  say "All four steps applied: revoke, pending, version, pronouns. There is no"
  say "hand edit to make — the joi key and all three route lines are above."
fi
say ""
say "ONE THING LEFT, AND IT IS THE ONLY ONE:"
say "  * pm2 restart default-api"
say ""
say "Until the restart, the patch is on disk and not in the running process —"
say "compare the file mtime to the process start time."
