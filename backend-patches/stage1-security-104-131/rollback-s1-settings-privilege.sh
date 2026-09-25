#!/usr/bin/env bash
# COVERS: patch_s1_settings_privilege.py
# Undo MCM_SETTINGS_PRIVILEGE_V1: restores controllers/UserController.js and controllers/AuthController.js, removes helpers/settingsPrivilege.js. Report only unless --apply.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DIST="${1:-/var/www/prod/default-api/dist}"; [ $# -gt 0 ] && shift
exec python3 "$HERE/patch_s1_settings_privilege.py" "$DIST" --rollback "$@"
