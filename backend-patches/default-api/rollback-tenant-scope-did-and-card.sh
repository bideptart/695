#!/usr/bin/env bash
#
# Lane K - undo the did_numbers / cards tenant-scope patch on 181.
#
# Restores the newest `.bak-tenantscopedid-*` copy of each of the four files
# the patch touches. It restores only files that HAVE such a backup, prints the
# md5 before and after, and does not restart anything.
#
# Usage:
#   ./rollback-tenant-scope-did-and-card.sh --list    # show available backups
#   ./rollback-tenant-scope-did-and-card.sh           # restore the newest set

set -euo pipefail

HOST="${MCM_API_HOST:-root@104.194.8.181}"
DIST="${MCM_API_DIST:-/var/www/prod/default-api/dist}"
FILES=(
  controllers/DID/DidController.js
  controllers/Ai/AIController.js
  controllers/DID/DidwwControllerOwn.js
  controllers/Card/CardController.js
)

if [[ "${1:-}" == "--list" ]]; then
  for f in "${FILES[@]}"; do
    echo "== $f"
    ssh -o BatchMode=yes "$HOST" "ls -1t '$DIST/$f'.bak-tenantscopedid-* 2>/dev/null || echo '  (no backup)'"
  done
  exit 0
fi

for f in "${FILES[@]}"; do
  echo "== $f"
  ssh -o BatchMode=yes "$HOST" "
    set -e
    cd '$DIST'
    b=\$(ls -1t '$f'.bak-tenantscopedid-* 2>/dev/null | head -1 || true)
    if [ -z \"\$b\" ]; then echo '  no backup, left alone'; exit 0; fi
    echo -n '  now     '; md5sum '$f'
    cp -p \"\$b\" '$f'
    echo -n '  restored'; md5sum '$f'
    node --check '$f' && echo '  syntax OK'
  "
done

echo
echo "Rolled back on disk. default-api has NOT been restarted."
