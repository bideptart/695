#!/usr/bin/env bash
# People > Add people for a company billed by Licensing: the real add-member
# pipeline (person created, invite e-mail with a link, accept-invite page) runs
# on Licensing's free seats. See licensing-add-member/patch.py.
#
#   bash apply-licensing-add-member.sh              apply
#   bash apply-licensing-add-member.sh --rollback   put the backups back
set -euo pipefail
DIST=/var/www/prod/default-api/dist
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STAMP=20261102
R=$DIST/routers/userRoute.js; C=$DIST/controllers/UserController.js

if [[ "${1:-}" == "--rollback" ]]; then
  for f in "$R" "$C"; do [[ -f "$f.bak-add-member-lic-$STAMP" ]] && cp -p "$f.bak-add-member-lic-$STAMP" "$f"; done
  pm2 restart default-api >/dev/null
  echo "Rolled back and restarted default-api."; exit 0
fi

if grep -q MCM_ADD_MEMBER_LICENSING_V1 "$C" "$R"; then
  echo "Already applied."
else
  # dry run on a copy first
  W=$(mktemp -d); mkdir -p "$W/routers" "$W/controllers"; cp -p "$R" "$W/routers/"; cp -p "$C" "$W/controllers/"
  python3 "$HERE/licensing-add-member/patch.py" "$W" >/dev/null
  node --check "$W/routers/userRoute.js" && node --check "$W/controllers/UserController.js"
  rm -rf "$W"
  cp -p "$R" "$R.bak-add-member-lic-$STAMP"; cp -p "$C" "$C.bak-add-member-lic-$STAMP"
  python3 "$HERE/licensing-add-member/patch.py" "$DIST"
  node --check "$R" && node --check "$C" || { cp -p "$R.bak-add-member-lic-$STAMP" "$R"; cp -p "$C.bak-add-member-lic-$STAMP" "$C"; echo "syntax check failed - restored"; exit 1; }
fi
pm2 restart default-api >/dev/null
sleep 8
S=$(curl -s -o /dev/null -w '%{http_code}' -X POST http://127.0.0.1:${DEFAULT_API_PORT:-3000}/api/user/add-member -H 'content-type: application/json' -d '{}' || true)
echo "default-api restarted. add-member with no session answers: $S (401 expected)"
pm2 jlist | python3 -c 'import sys,json;[print("default-api",p["pm2_env"]["status"]) for p in json.load(sys.stdin) if p["name"]=="default-api"]'
echo "Rollback: bash $0 --rollback"
