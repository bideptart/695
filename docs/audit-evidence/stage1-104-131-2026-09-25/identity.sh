#!/usr/bin/env bash
# Auditor scratch: re-cut vs original 181 patchers on copies of my 13:21Z host read.
set -uo pipefail
S="${S:?set S to a scratch directory; see README.txt}"
R="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)/backend-patches"
export PYTHONDONTWRITEBYTECODE=1
rm -rf "$S/idA" "$S/idB"; mkdir -p "$S/idA" "$S/idB"
tar xzf "$S/myread/default-api-dist.tgz" -C "$S/idA"; tar xzf "$S/myread/default-api-dist.tgz" -C "$S/idB"
A="$S/idA/dist"; B="$S/idB/dist"
echo "== logout gate =="
python3 "$R/stage1-security-104-131/patch_s1_logout_gate.py" "$A" --apply | tail -2
python3 "$R/default-api/patch_logout_privilege_gate.py" "$B/controllers/AuthController.js" | tail -1
md5sum "$A/controllers/AuthController.js" "$B/controllers/AuthController.js"
cmp "$A/controllers/AuthController.js" "$B/controllers/AuthController.js" && echo "LOGOUT: IDENTICAL"
echo "== D-1 =="
python3 "$R/stage1-security-104-131/patch_s1_settings_privilege.py" "$A" --apply | tail -1
MCM_DIST="$B" bash "$R/c1-settings-privilege/apply-settings-privilege.sh" --apply --root "$B" --accept-md5 56b9c66779571c9c1b696daf698313b1 --accept-md5 "$(md5sum "$B/controllers/AuthController.js" | cut -d' ' -f1)" 2>&1 | tail -4
for f in controllers/UserController.js controllers/AuthController.js helpers/settingsPrivilege.js; do
  md5sum "$A/$f" "$B/$f"; cmp "$A/$f" "$B/$f" && echo "D-1 $f: IDENTICAL"
done
echo "== negative control: cmp does detect a one-byte difference =="
cp "$A/controllers/UserController.js" "$S/ctl.js"; printf ' ' >> "$S/ctl.js"; cmp -s "$S/ctl.js" "$A/controllers/UserController.js" || echo "control: cmp reports DIFFERENT as expected"
