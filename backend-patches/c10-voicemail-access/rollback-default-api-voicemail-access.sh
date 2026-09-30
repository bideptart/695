#!/usr/bin/env bash
# COVERS: patch_default_api_voicemail_access.py
#
# Undo C10 piece 4 in default-api. There are NO hand steps: this script does not
# ask anybody to edit, copy or grep anything. It calls the patcher's own
# --rollback, which is the only thing that holds the manifest, the backup md5s
# and the two-phase verification.
#
# Marker it looks for: MCM_VOICEMAIL_SCOPE_V1
#
# Files it restores:
#   routers/mediaRoute.js
#   routers/tenantRoute.js
#   controllers/SitePolicyController.js
#
# Files it removes (only if they are still the bytes the patcher installed):
#   helpers/voicemailScope.js
#   services/VoicemailScopeService.js
#   middlewares/VoicemailScopeGuard.js
#
# A rolled-back file still runs the patched code until the process is restarted.
# A patch on disk is not a patch in the running process.

set -euo pipefail

ROOT="${1:-/var/www/prod/default-api/dist}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "Rolling back MCM_VOICEMAIL_SCOPE_V1 in ${ROOT}"
python3 "${HERE}/patch_default_api_voicemail_access.py" --root "${ROOT}" --rollback
echo
echo "Now restart default-api. Until you do, the old code is still running."
