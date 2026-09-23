#!/usr/bin/env bash
# D-1 dist patcher: strip privileged keys from every client-supplied users.settings blob.
# --check is the DEFAULT. Nothing is written without --apply.
set -Eeuo pipefail
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"

MARKER="MCM_SETTINGS_PRIVILEGE_V1"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DIST="${MCM_DIST:-/var/www/prod/default-api/dist}"
STAMP="$(date -u +%Y%m%d-%H%M%S)"
MODE="check"

# The md5s this patcher may write to, as a SET. D-1 goes FIRST on both
# controllers, so each set holds today's live bytes and nothing else; the
# markers below are what tell an operator they have the ORDER wrong rather
# than the bytes wrong. Re-cut on deploy day: scripts/recut-pins-for-deploy-day.md.
ACCEPT_USER="b346ec0601c72e79bf94fdd17a98aa4d"
ACCEPT_AUTH="52f2989ae5e68be2928e9f9cf4ca008e"
# Markers that only get onto these files AFTER D-1. If one is present, the
# order is wrong, and saying "regenerate the patcher" would send an operator
# to rewrite a patcher that is correct.
LATER_AUTH_MARKERS_READ_ONLY="MCM_C2_MONITOR_CLAIMS_V1 MCM_MA4_LOGOUT_SELF_ONLY_V1"
LATER_USER_MARKERS_READ_ONLY="MCM_PEOPLE_TRUTH_V1 MCM_C7_DELETE_KEEPS_ROUTING_V1 MCM_C12_SERVICE_V1"

while [ $# -gt 0 ]; do
  case "$1" in
    --apply)    MODE="apply" ;;
    --check)    MODE="check" ;;
    --rollback) MODE="rollback" ;;
    --root)     shift; DIST="${1:-}" ;;
    --root=*)   DIST="${1#--root=}" ;;
    --accept-md5) shift; ACCEPT_USER="$ACCEPT_USER ${1:-}"; ACCEPT_AUTH="$ACCEPT_AUTH ${1:-}" ;;
    *) echo "usage: $0 [--check|--apply|--rollback] [--root <dist>] [--accept-md5 <hex>]" >&2; exit 64 ;;
  esac
  shift
done

USER_JS="$DIST/controllers/UserController.js"
AUTH_JS="$DIST/controllers/AuthController.js"
HELPER_JS="$DIST/helpers/settingsPrivilege.js"
PAYLOAD="$HERE/payload/settingsPrivilege.js"

fail() { echo "REFUSED: $*" >&2; exit 1; }
# A file this patcher was not written for is exit 3, the programme's code for
# REFUSED, and never exit 1 which reads as "it broke".
wrong_target() { echo "REFUSED: $*" >&2; exit 3; }
md5of() { md5sum "$1" | cut -d' ' -f1; }
in_set() { local want="$1"; shift; local h; for h in $*; do [ "$h" = "$want" ] && return 0; done; return 1; }
first_marker() { # first_marker <file> <markers...>
  local f="$1"; shift; local m
  for m in $*; do if grep -q "$m" "$f"; then echo "$m"; return 0; fi; done
  return 1
}

[ -f "$PAYLOAD" ] || fail "payload missing: $PAYLOAD"
[ -f "$USER_JS" ] || fail "not found: $USER_JS"
[ -f "$AUTH_JS" ] || fail "not found: $AUTH_JS"

# ---------------------------------------------------------------- rollback
if [ "$MODE" = "rollback" ]; then
  # TWO PHASE. Phase 1 verifies every backup and every marker and writes
  # nothing; phase 2 only runs if phase 1 passed on ALL of them. A rollback
  # that restores one controller and refuses the other leaves the API in a
  # state nobody has tested.
  echo "PHASE 1: verifying every backup before anything is touched"
  plan=""
  problems=0
  for target in "$USER_JS" "$AUTH_JS"; do
    backup="$(ls -1t "$target".bak-"$MARKER"-* 2>/dev/null | head -1 || true)"
    if [ -z "$backup" ]; then
      echo "  NO BACKUP for $target (${target}.bak-$MARKER-*)"; problems=$((problems+1)); continue
    fi
    if ! grep -q "$MARKER" "$target"; then
      echo "  $target does not carry $MARKER; this patcher did not write it"; problems=$((problems+1)); continue
    fi
    later="$(first_marker "$target" $LATER_AUTH_MARKERS_READ_ONLY $LATER_USER_MARKERS_READ_ONLY || true)"
    if [ -n "$later" ]; then
      echo "  ORDERING: $target still carries $later, which went on AFTER D-1."
      echo "            Roll that step back first. Rollback is the exact reverse"
      echo "            of the deploy order; it is not a per-package undo."
      problems=$((problems+1)); continue
    fi
    # node --check refuses a file whose name is not *.js, so the backup is
    # copied to a scratch .js first. Nothing is left beside the target.
    scratch="$(mktemp -d)"
    # AUDIT D-A9: a failed mktemp yields an EMPTY string, and `rm -rf ""` plus
    # `mkdir -p ""` then work at the filesystem root. Refuse instead.
    [ -n "${scratch:-}" ] && [ -d "${scratch:-}" ] || { echo "REFUSED: mktemp -d produced no directory (a bad or full TMPDIR does this)." >&2; exit 1; }
    cp -p "$backup" "$scratch/backup.js"
    if ! node --check "$scratch/backup.js" >/dev/null 2>&1; then
      echo "  backup does not parse: $backup"; problems=$((problems+1)); rm -rf "$scratch"; continue
    fi
    rm -rf "$scratch"
    echo "  ok: $target <- $backup (backup md5 $(md5of "$backup"))"
    plan="$plan$target|$backup
"
  done
  if [ "$problems" -gt 0 ]; then
    echo "REFUSED: $problems item(s) failed phase 1. NOTHING was written." >&2
    exit 3
  fi
  [ -n "$plan" ] || fail "nothing to roll back"
  echo "PHASE 2: restoring"
  restored=0
  while IFS='|' read -r target backup; do
    [ -n "$target" ] || continue
    want="$(md5of "$backup")"
    cp -p "$backup" "$target"
    got="$(md5of "$target")"
    [ "$want" = "$got" ] || fail "restore of $target did not match the backup ($got != $want)"
    echo "restored $target from $backup (md5 $got)"
    restored=$((restored+1))
  done <<EOF
$plan
EOF
  if [ -f "$HELPER_JS" ] && grep -q "$MARKER" "$HELPER_JS"; then
    rm -f "$HELPER_JS"; echo "removed $HELPER_JS"; restored=$((restored+1))
  fi
  echo "ROLLBACK COMPLETE ($restored items). Restart default-api to load the restored bytes."
  exit 0
fi

# ---------------------------------------------------------------- idempotence
if grep -q "$MARKER" "$USER_JS" && grep -q "$MARKER" "$AUTH_JS" && [ -f "$HELPER_JS" ]; then
  echo "ALREADY APPLIED: $MARKER present in both controllers and the helper is installed. Nothing to do."
  exit 0
fi

# ---------------------------------------------------------------- foreign file refusal
# Two different refusals, because they need two different answers. A file
# carrying a LATER marker is an ORDERING mistake and the patcher is fine; a
# file carrying no marker this programme knows has genuinely drifted.
GOT_USER="$(md5of "$USER_JS")"
if ! in_set "$GOT_USER" $ACCEPT_USER; then
  LATER="$(first_marker "$USER_JS" $LATER_USER_MARKERS_READ_ONLY || true)"
  if [ -n "$LATER" ]; then
    wrong_target "$USER_JS already carries $LATER. This is an ORDERING mistake, not a stale patcher.
         D-1 (this step) goes FIRST on UserController.js, before account-people-truth,
         c7-delete-keeps-routing and c12-service-half. Roll that step back, apply D-1,
         then re-cut the later package's pin from the result. Do NOT regenerate this patcher."
  fi
  wrong_target "$USER_JS md5 is $GOT_USER; this patcher accepts $ACCEPT_USER.
         No later marker from this programme is on the file, so it has drifted for
         another reason. Re-read the live bytes and re-cut the pin as a SET:
         scripts/recut-pins-for-deploy-day.md"
fi
GOT_AUTH="$(md5of "$AUTH_JS")"
if ! in_set "$GOT_AUTH" $ACCEPT_AUTH; then
  LATER="$(first_marker "$AUTH_JS" $LATER_AUTH_MARKERS_READ_ONLY || true)"
  if [ -n "$LATER" ]; then
    wrong_target "$AUTH_JS already carries $LATER. This is an ORDERING mistake, not a stale patcher.
         D-1 (this step) goes FIRST on AuthController.js, before c1-guard-dist step 6
         (apply-auth-monitor-claims.sh) and step 7 (apply-auth-logout-self-only.sh).
         Roll those back, apply D-1, then re-apply them. Do NOT regenerate this patcher."
  fi
  wrong_target "$AUTH_JS md5 is $GOT_AUTH; this patcher accepts $ACCEPT_AUTH.
         No later marker from this programme is on the file, so it has drifted for
         another reason. Re-read the live bytes and re-cut the pin as a SET:
         scripts/recut-pins-for-deploy-day.md"
fi

# ---------------------------------------------------------------- the anchors
ANCHOR_USER_DROP='            if (settings) {
                obj["settings"] = settings;
            }'
ANCHOR_USER_AFTER='            if (!getUser) {
                return _super.sendError.call(this, res, "User not found");
            }'
ANCHOR_AUTH='                yield User_1.default.update({
                    [key]: requestData.value,
                }, {'

grep -qF 'obj["settings"] = settings;' "$USER_JS" || fail "UserController anchor 1 not found"
grep -qF 'return _super.sendError.call(this, res, "User not found");' "$USER_JS" || fail "UserController anchor 2 not found"
grep -qF '[key]: requestData.value,' "$AUTH_JS" || fail "AuthController anchor not found"

if [ "$MODE" = "check" ]; then
  echo "DRY RUN (default). Nothing written."
  echo "  would install $HELPER_JS from payload (md5 $(md5of "$PAYLOAD"))"
  echo "  would patch   $USER_JS (md5 $GOT_USER)  - settings write moved behind mergeSettings"
  echo "  would patch   $AUTH_JS (md5 $GOT_AUTH)  - key==='settings' routed through mergeSettings"
  echo "  marker: $MARKER    backups: <file>.bak-$MARKER-$STAMP"
  echo "Run again with --apply to write."
  exit 0
fi

# ---------------------------------------------------------------- apply
cp -p "$USER_JS" "$USER_JS.bak-$MARKER-$STAMP"
cp -p "$AUTH_JS" "$AUTH_JS.bak-$MARKER-$STAMP"
echo "backed up both controllers with suffix .bak-$MARKER-$STAMP"

install -m 0644 "$PAYLOAD" "$HELPER_JS"
# The marker goes in the helper too so rollback can recognise its own file.
printf '\n/* %s */\n' "$MARKER" >> "$HELPER_JS"
node --check "$HELPER_JS" || fail "installed helper does not parse"
echo "installed $HELPER_JS"

python3 - "$USER_JS" "$AUTH_JS" "$MARKER" <<'PY'
import sys
user_js, auth_js, marker = sys.argv[1], sys.argv[2], sys.argv[3]

drop = '            if (settings) {\n                obj["settings"] = settings;\n            }\n'
after = '            if (!getUser) {\n                return _super.sendError.call(this, res, "User not found");\n            }\n'

src = open(user_js, encoding='utf-8').read()
assert src.count(drop) == 1, f"UserController drop anchor appears {src.count(drop)} times"
assert src.count(after) == 1, f"UserController after anchor appears {src.count(after)} times"

src = src.replace(drop, f'            /* {marker}: settings is written below, after the stored row is read. */\n', 1)

merge = (
    after +
    f'            /* {marker} */\n'
    '            if (settings) {\n'
    '                const __merged = settingsPrivilege_1.mergeSettings({ stored: getUser.settings, incoming: settings });\n'
    '                obj["settings"] = __merged.value;\n'
    '                parsedSettings = typeof __merged.value === "string" ? JSON.parse(__merged.value) : __merged.value;\n'
    '                if (__merged.stripped.length) {\n'
    '                    console.warn("settingsPrivilege: refused privileged keys", JSON.stringify({ actor: userData === null || userData === void 0 ? void 0 : userData.uuid, target: uuid, keys: __merged.stripped, route: "POST /api/user/update" }));\n'
    '                }\n'
    '            }\n'
)
src = src.replace(after, merge, 1)

# require the helper beside the other helper requires
req = 'const settingsPrivilege_1 = require("../helpers/settingsPrivilege");\n'
anchor_req = 'const roleGuard_1 = require("../helpers/roleGuard");\n'
if anchor_req in src:
    src = src.replace(anchor_req, anchor_req + req, 1)
else:
    lines = src.split('\n')
    for i, line in enumerate(lines):
        if line.startswith('const ') and 'require(' in line:
            lines.insert(i + 1, req.rstrip('\n')); break
    else:
        raise SystemExit('no require anchor in UserController')
    src = '\n'.join(lines)
open(user_js, 'w', encoding='utf-8').write(src)

auth = open(auth_js, encoding='utf-8').read()
a = '                yield User_1.default.update({\n                    [key]: requestData.value,\n                }, {\n'
assert auth.count(a) == 1, f"AuthController anchor appears {auth.count(a)} times"
guard = (
    f'                /* {marker}: this route replaces the WHOLE blob, so it is a second writer. */\n'
    '                if (key === "settings") {\n'
    '                    const __merged = settingsPrivilege_1.mergeSettings({ stored: checkUserExist.settings, incoming: requestData.value });\n'
    '                    requestData.value = __merged.value;\n'
    '                    if (__merged.stripped.length) {\n'
    '                        console.warn("settingsPrivilege: refused privileged keys", JSON.stringify({ actor: user === null || user === void 0 ? void 0 : user.uuid, keys: __merged.stripped, route: "POST /api/update-user-setting" }));\n'
    '                    }\n'
    '                }\n'
)
auth = auth.replace(a, guard + a, 1)
req2 = 'const settingsPrivilege_1 = require("../helpers/settingsPrivilege");\n'
if req2 not in auth:
    lines = auth.split('\n')
    for i, line in enumerate(lines):
        if line.startswith('const ') and 'require(' in line:
            lines.insert(i + 1, req2.rstrip('\n')); break
    else:
        raise SystemExit('no require anchor in AuthController')
    auth = '\n'.join(lines)
open(auth_js, 'w', encoding='utf-8').write(auth)
print("patched both controllers")
PY

node --check "$USER_JS" || fail "patched UserController does not parse - restore the .bak"
node --check "$AUTH_JS" || fail "patched AuthController does not parse - restore the .bak"
grep -q "$MARKER" "$USER_JS" || fail "marker missing from UserController after patch"
grep -q "$MARKER" "$AUTH_JS" || fail "marker missing from AuthController after patch"

echo "APPLIED. marker=$MARKER"
echo "  $USER_JS   md5 $(md5of "$USER_JS")"
echo "  $AUTH_JS   md5 $(md5of "$AUTH_JS")"
echo "  $HELPER_JS md5 $(md5of "$HELPER_JS")"
echo "Restart default-api to load it. Rollback: $0 --rollback"
