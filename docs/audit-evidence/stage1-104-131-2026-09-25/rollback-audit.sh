#!/usr/bin/env bash
# Auditor scratch: rollback variants the builder's suite does not run, on copies of my 13:21Z host read.
set -uo pipefail
S="${S:?set S to a scratch directory; see README.txt}"
P="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)/backend-patches/stage1-security-104-131"
export PYTHONDONTWRITEBYTECODE=1
snap() { (cd "$1" && find . -type f -print0 | xargs -0 md5sum | LC_ALL=C sort -k2); }
fresh() { rm -rf "$S/rb/$1"; mkdir -p "$S/rb/$1"; tar xzf "$S/myread/default-api-dist.tgz" -C "$S/rb/$1"; echo "$S/rb/$1/dist"; }

echo "== 1. two-phase: drift AuthController (not UserController) after D-1; rollback must write NOTHING =="
D=$(fresh two); python3 "$P/patch_s1_settings_privilege.py" "$D" --apply >/dev/null
printf '\n// drift by another session\n' >> "$D/controllers/AuthController.js"
before=$(snap "$D"); out=$(bash "$P/rollback-s1-settings-privilege.sh" "$D" --apply 2>&1); rc=$?
after=$(snap "$D")
echo "   exit=$rc  tree-unchanged=$([ "$before" = "$after" ] && echo yes || echo NO)  helper-still-present=$([ -f "$D/helpers/settingsPrivilege.js" ] && echo yes || echo no)"
echo "$out" | grep -E "REFUSED|Something" | head -2 | cut -c1-160 | sed 's/^/   /'

echo "== 2. override restores the backup and DISCARDS the other session's change (what --accept-md5 means) =="
live=$(md5sum "$D/controllers/AuthController.js" | cut -d' ' -f1)
bash "$P/rollback-s1-settings-privilege.sh" "$D" --apply --accept-md5 "$live" >/dev/null 2>&1; rc=$?
echo "   exit=$rc  drift-line-still-there=$(grep -c 'drift by another session' "$D/controllers/AuthController.js")  AuthController-md5=$(md5sum "$D/controllers/AuthController.js" | cut -d' ' -f1)"

echo "== 3. read guard alone, rollback alone, whole tree back to the read =="
D=$(fresh guard); base=$(snap "$D")
python3 "$P/patch_s1_company_settings_read_guard.py" "$D" --apply >/dev/null; rc1=$?
bash "$P/rollback-s1-company-settings-read-guard.sh" "$D" --apply >/dev/null; rc2=$?
after=$(cd "$D" && find . -type f -not -name '*.bak-MCM_*' -print0 | xargs -0 md5sum | LC_ALL=C sort -k2)
echo "   apply=$rc1 rollback=$rc2 identical-to-read=$([ "$base" = "$after" ] && echo yes || echo NO)"

echo "== 4. rollback with the backup deleted: must refuse, not guess =="
D=$(fresh nobak); python3 "$P/patch_s1_logout_gate.py" "$D" --apply >/dev/null
rm -f "$D"/controllers/AuthController.js.bak-MCM_LOGOUT_PRIVILEGE_GATE_V1-*
bash "$P/rollback-s1-logout-gate.sh" "$D" --apply >/dev/null 2>&1; echo "   exit=$? (want 3)  marker-still-on=$(grep -c MCM_LOGOUT_PRIVILEGE_GATE_V1 "$D/controllers/AuthController.js")"

echo "== 5. installed helper edited after apply: rollback refuses to delete it (CA-Q13 on installs) =="
D=$(fresh helper); python3 "$P/patch_s1_settings_privilege.py" "$D" --apply >/dev/null
printf '// hotfix\n' >> "$D/helpers/settingsPrivilege.js"; before=$(snap "$D")
bash "$P/rollback-s1-settings-privilege.sh" "$D" --apply >/dev/null 2>&1; rc=$?
echo "   exit=$rc (want 3)  tree-unchanged=$([ "$before" = "$(snap "$D")" ] && echo yes || echo NO)"

echo "== 6. apply refuses a half-applied tree (marker on one of two files) =="
D=$(fresh half); python3 "$P/patch_s1_settings_privilege.py" "$D" --apply >/dev/null
cp "$(ls "$D"/controllers/UserController.js.bak-MCM_SETTINGS_PRIVILEGE_V1-* | head -1)" "$D/controllers/UserController.js"
python3 "$P/patch_s1_settings_privilege.py" "$D" --apply 2>&1 | grep -o "half-applied" | head -1 | sed 's/^/   /'

echo "== 7. apply against the CURRENT host AuthController pin (5c928afa) only; a one-byte change is refused =="
D=$(fresh pin); printf ' ' >> "$D/controllers/AuthController.js"
python3 "$P/patch_s1_logout_gate.py" "$D" --apply >/dev/null 2>&1; echo "   exit=$? (want 3)"
