#!/usr/bin/env bash
# COVERS: patch_s1_logout_gate.py
# Undo MCM_LOGOUT_PRIVILEGE_GATE_V1 on controllers/AuthController.js. Report only unless --apply is given.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DIST="${1:-/var/www/prod/default-api/dist}"; [ $# -gt 0 ] && shift
exec python3 "$HERE/patch_s1_logout_gate.py" "$DIST" --rollback "$@"
