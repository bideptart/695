#!/usr/bin/env bash
# Auditor scratch: search every saved 181 read for the three Stage-1 markers, with controls.
set -uo pipefail
S="${S:?set S to a scratch directory; see README.txt}"
R="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)/backend-patches"
rm -rf "$S/r181"; mkdir -p "$S/r181"
for d in "$R"/live-bytes-181/2026* "$R"/live-bytes-181-post-stage1/2026*; do
  n="$(basename "$(dirname "$d")")-$(basename "$d")"; mkdir -p "$S/r181/$n"
  cp -a "$d"/. "$S/r181/$n/"
  for t in "$S/r181/$n"/*.tgz; do [ -f "$t" ] && tar xzf "$t" -C "$S/r181/$n"; done
done
for n in $(ls "$S/r181"); do
  D="$S/r181/$n"
  files=$(find "$D" -type f -name '*.js' -not -name '*.bak*' | wc -l)
  printf '\n%s  (%s js files, excluding .bak)\n' "$n" "$files"
  for m in MCM_COMPANY_SETTINGS_READ_GUARD_V1 CompanySettingsReadGuard RequireAdminForSensitiveSection MCM_LOGOUT_PRIVILEGE_GATE_V1 MCM_SETTINGS_PRIVILEGE_V1 CompanySettingsSectionGuard AuthMiddleware; do
    c=$(grep -rl --include='*.js' "$m" "$D" 2>/dev/null | grep -v '\.bak' | wc -l)
    printf '   %-40s files=%s\n' "$m" "$c"
  done
  find "$D" -name 'CompanySettingsReadGuard*' -o -name 'tenantCompanySettings.js' -o -name 'TenantCompanySettingsController.js' | sed "s#$D/##" | sed 's/^/   path: /'
  grep -rl --include='*.js' "CompanySettingsReadGuard" "$D" 2>/dev/null | sed "s#$D/##" | sed 's/^/   any-name hit (incl .bak): /'
done
