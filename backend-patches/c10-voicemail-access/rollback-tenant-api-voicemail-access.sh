#!/usr/bin/env bash
# COVERS: patch_tenant_api_voicemail_access.py
#
# Undo C10 piece 4 in tenant-api. NO hand steps: it calls the patcher's own
# --rollback, which holds the manifest, the backup md5s and the two-phase check.
#
# Marker it looks for: MCM_VOICEMAIL_SCOPE_V1
#
# Files it restores:
#   repositories/CallListRepository.js
#   controllers/VoicemailController.js
#
# Files it removes (only if they are still the bytes the patcher installed):
#   utils/tenantVoicemailScope.js
#   utils/voicemailRowCheck.js
#
# Roll tenant-api back AFTER default-api, the reverse of the apply order: while
# default-api's guard is still installed it expects this half to be there.

set -euo pipefail

ROOT="${1:-/var/www/prod/tenant-api/dist}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "Rolling back MCM_VOICEMAIL_SCOPE_V1 in ${ROOT}"
python3 "${HERE}/patch_tenant_api_voicemail_access.py" --root "${ROOT}" --rollback
echo
echo "Now restart tenant-api. Until you do, the old code is still running."
