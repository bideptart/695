#!/usr/bin/env bash
# COVERS: patch_s1_company_settings_read_guard.py
# Undo MCM_COMPANY_SETTINGS_READ_GUARD_V1: restores routers/TenantRouter/tenantCompanySettings.js and controllers/Tenant/TenantCompanySettingsController.js, then removes middlewares/CompanySettingsReadGuard.js. Report only unless --apply.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DIST="${1:-/var/www/prod/default-api/dist}"; [ $# -gt 0 ] && shift
exec python3 "$HERE/patch_s1_company_settings_read_guard.py" "$DIST" --rollback "$@"
