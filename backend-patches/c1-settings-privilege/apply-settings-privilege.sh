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

# md5 of the exact live bytes this patcher was written against (read from 181, 21 Sep 2026).
EXPECT_USER="b346ec0601c72e79bf94fdd17a98aa4d"
EXPECT_AUTH="52f2989ae5e68be2928e9f9cf4ca008e"

for arg in "$@"; do
  case "$arg" in
    --apply)    MODE="apply" ;;
    --check)    MODE="check" ;;
    --rollback) MODE="rollback" ;;
    *) echo "usage: $0 [--check|--apply|--rollback]" >&2; exit 64 ;;
  esac
done

USER_JS="$DIST/controllers/UserController.js"
AUTH_JS="$DIST/controllers/AuthController.js"
HELPER_JS="$DIST/helpers/settingsPrivilege.js"
PAYLOAD="$HERE/payload/settingsPrivilege.js"

fail() { echo "REFUSED: $*" >&2; exit 1; }
md5of() { md5sum "$1" | cut -d' ' -f1; }

[ -f "$PAYLOAD" ] || fail "payload missing: $PAYLOAD"
[ -f "$USER_JS" ] || fail "not found: $USER_JS"
[ -f "$AUTH_JS" ] || fail "not found: $AUTH_JS"

# ---------------------------------------------------------------- rollback
if [ "$MODE" = "rollback" ]; then
  restored=0
  for target in "$USER_JS" "$AUTH_JS"; do
    backup="$(ls -1t "$target".bak-"$MARKER"-* 2>/dev/null | head -1 || true)"
    [ -n "$backup" ] || { echo "no backup for $target, skipping"; continue; }
    # The marker the backup was taken for must be the marker we are rolling back.
    grep -q "$MARKER" "$target" || fail "$target does not carry $MARKER; refusing to roll back a file this patcher did not write"
    cp -p "$backup" "$target"
    echo "restored $target from $backup (md5 $(md5of "$target"))"
    restored=$((restored+1))
  done
  if [ -f "$HELPER_JS" ] && grep -q "$MARKER" "$HELPER_JS"; then
    rm -f "$HELPER_JS"; echo "removed $HELPER_JS"; restored=$((restored+1))
  fi
  [ "$restored" -gt 0 ] || fail "nothing to roll back"
  echo "ROLLBACK COMPLETE ($restored items). Restart default-api to load the restored bytes."
  exit 0
fi

# ---------------------------------------------------------------- idempotence
if grep -q "$MARKER" "$USER_JS" && grep -q "$MARKER" "$AUTH_JS" && [ -f "$HELPER_JS" ]; then
  echo "ALREADY APPLIED: $MARKER present in both controllers and the helper is installed. Nothing to do."
  exit 0
fi

# ---------------------------------------------------------------- foreign file refusal
GOT_USER="$(md5of "$USER_JS")"
if [ "$GOT_USER" != "$EXPECT_USER" ]; then
  fail "$USER_JS md5 is $GOT_USER, expected $EXPECT_USER. This patcher was written for different bytes; re-read the live file and regenerate."
fi
GOT_AUTH="$(md5of "$AUTH_JS")"
if [ "$GOT_AUTH" != "$EXPECT_AUTH" ]; then
  fail "$AUTH_JS md5 is $GOT_AUTH, expected $EXPECT_AUTH. This patcher was written for different bytes."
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
