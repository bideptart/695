#!/usr/bin/env bash
# Proves the three Stage-1 re-cuts on a scratch COPY of 104.131.68.96's default-api dist. Contacts no host.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
READ="${1:-$REPO/backend-patches/live-bytes-104-131/20260925T1315Z-default-api}"
export PYTHONDONTWRITEBYTECODE=1
fails=0
step() { printf '\n== %s ==\n' "$*"; }
ok() { echo "  ok    $*"; }
bad() { echo "  FAIL  $*"; fails=$((fails+1)); }

WORK="$(mktemp -d)"
[ -n "$WORK" ] && [ -d "$WORK" ] || { echo "REFUSED: mktemp -d produced no directory" >&2; exit 2; }
trap 'rm -rf "$WORK"' EXIT
D="$WORK/default-api/dist"

step "1. unpack the read and check every file against the md5s read on the host"
mkdir -p "$WORK/default-api" && tar xzf "$READ/default-api-dist.tgz" -C "$WORK/default-api" || { echo "cannot unpack"; exit 2; }
if diff <(cd "$WORK/default-api" && find dist -type f -print0 | xargs -0 md5sum | LC_ALL=C sort -k2) "$READ/MD5SUMS.read-on-host" >/dev/null; then
  ok "$(wc -l < "$READ/MD5SUMS.read-on-host") files equal the host's own md5 list"
else bad "the copy does not match the md5 list read on the host"; fi

step "2. apply in the deploy order: logout gate, D-1, read guard"
for p in patch_s1_logout_gate.py patch_s1_settings_privilege.py patch_s1_company_settings_read_guard.py; do
  out="$(python3 "$HERE/$p" "$D" --apply 2>&1)"; rc=$?
  [ $rc = 0 ] && ok "$p --apply" || { bad "$p --apply exit $rc"; echo "$out"; }
done

step "3. node --check every touched file"
for f in controllers/AuthController.js controllers/UserController.js helpers/settingsPrivilege.js \
         routers/TenantRouter/tenantCompanySettings.js controllers/Tenant/TenantCompanySettingsController.js \
         middlewares/CompanySettingsReadGuard.js; do
  node --check "$D/$f" 2>/dev/null && ok "node --check $f" || bad "node --check $f"
done

step "4. module-load gate: load every module default-api loads at start-up, on the PATCHED copy"
gate="$(node "$REPO/scripts/module-load-gate.cjs" "$WORK/default-api" --service default-api 2>&1)"; rc=$?
echo "$gate" | grep -E "loaded without throwing|module-load gate:|THREW|FAIL" | sed 's/^/        /'
[ $rc = 0 ] && ok "module-load gate exit 0" || bad "module-load gate exit $rc"
ctl="$(node "$REPO/scripts/module-load-gate.cjs" "$WORK/default-api" --service default-api --control 2>&1)"; rc=$?
[ $rc = 0 ] && echo "$ctl" | grep -q "CONTROL PASSED" && ok "gate --control catches its own planted fault" || bad "the gate's own control did not pass"
# The gate names no module it loads, so plant a load-time fault in each patched file and require the gate to catch it.
for f in helpers/settingsPrivilege.js middlewares/CompanySettingsReadGuard.js controllers/AuthController.js \
         controllers/UserController.js controllers/Tenant/TenantCompanySettingsController.js routers/TenantRouter/tenantCompanySettings.js; do
  P="$WORK/plant"; rm -rf "$P"; cp -a "$WORK/default-api" "$P"
  { printf '__s1_plant;\nconst __s1_plant = 1;\n'; cat "$D/$f"; } > "$P/dist/$f"
  out="$(node "$REPO/scripts/module-load-gate.cjs" "$P" --service default-api 2>&1)"; rc=$?
  [ $rc != 0 ] && echo "$out" | grep -q "__s1_plant" && ok "a fault planted in $f is caught, so the gate loads it" || bad "a fault planted in $f was NOT caught (exit $rc)"
done
rm -rf "$WORK/plant"

step "5. the package tests"
node "$HERE/tests/s1-104-131-test.cjs" > "$WORK/tests.log" 2>&1; rc=$?
grep -E "checks passed" "$WORK/tests.log" | sed 's/^/        /'
[ $rc = 0 ] && ok "s1-104-131-test.cjs exit 0" || { bad "s1-104-131-test.cjs exit $rc"; grep FAIL "$WORK/tests.log"; }

step "6. rollback in reverse order, then compare the WHOLE tree with the read"
MINE='.*\.bak-MCM_\(LOGOUT_PRIVILEGE_GATE\|SETTINGS_PRIVILEGE\|COMPANY_SETTINGS_READ_GUARD\)_V1-.*'
for r in rollback-s1-company-settings-read-guard.sh rollback-s1-settings-privilege.sh rollback-s1-logout-gate.sh; do
  out="$(bash "$HERE/$r" "$D" --apply 2>&1)"; rc=$?
  [ $rc = 0 ] && ok "$r --apply" || { bad "$r --apply exit $rc"; echo "$out"; }
done
after="$(cd "$WORK/default-api" && find dist -type f -not -regex "$MINE" -print0 | xargs -0 md5sum | LC_ALL=C sort -k2)"
if [ "$after" = "$(cat "$READ/MD5SUMS.read-on-host")" ]; then
  ok "every one of the $(wc -l < "$READ/MD5SUMS.read-on-host") files is byte-identical to the read, and no file was added or left behind"
else bad "the tree after rollback differs from the read"; diff <(echo "$after") "$READ/MD5SUMS.read-on-host" | head; fi
echo "        left beside the files, as on a real host: $(cd "$D" && find . -regex "$MINE" | wc -l) backups of this package (*.bak-<MARKER>-<stamp>)"

echo
[ $fails = 0 ] && echo "PROVE-ON-COPY: all steps passed" || echo "PROVE-ON-COPY: $fails step(s) FAILED"
exit $(( fails > 0 ))
