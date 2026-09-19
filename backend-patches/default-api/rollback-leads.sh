#!/usr/bin/env bash
# Undo apply-leads.sh: restore the two edited files from patch_leads.py's own
# timestamped backups, remove the 4 files it added, and reload pm2.
# Run from this host as root:  bash backend-patches/default-api/rollback-leads.sh
set -euo pipefail
R=mcm-api-new
D=/var/www/prod/default-api/dist

restore_latest_bak() {
  local target="$1"
  local latest
  latest="$(ssh "$R" "ls -1t ${target}.bak-leads-* 2>/dev/null | head -1" || true)"
  if [ -z "$latest" ]; then
    echo "no .bak-leads-* found for $target - nothing to restore, leaving it as-is" >&2
    return 0
  fi
  echo "restoring $target from $latest"
  ssh "$R" "cp -p '$latest' '$target'"
  ssh "$R" "node --check '$target'"
}

echo "== 1. restore the two edited files"
restore_latest_bak "$D/routers/Admin/index.js"
restore_latest_bak "$D/controllers/AuthController.js"

echo "== 2. remove the 4 files this patch added (only if patch_leads.py never had to back them up,"
echo "        i.e. they did not exist before this patch)"
for rel in models/SignupLead.js services/LeadsService.js controllers/Admin/LeadsController.js routers/Admin/leadsRoute.js; do
  target="$D/$rel"
  has_bak="$(ssh "$R" "ls -1 ${target}.bak-leads-* 2>/dev/null | head -1" || true)"
  if [ -n "$has_bak" ]; then
    echo "  $rel has a .bak-leads-* - a prior version existed, restoring that instead of deleting"
    ssh "$R" "cp -p '$(ssh "$R" "ls -1t ${target}.bak-leads-* | head -1")' '$target'" 2>/dev/null || true
  else
    echo "  removing $rel"
    ssh "$R" "rm -f '$target'"
  fi
done

echo "== 3. reload (zero-downtime cluster reload)"
ssh "$R" "pm2 reload default-api --update-env >/dev/null && sleep 4 && pm2 list | grep -E 'default-api' "

echo "== 4. verify: the admin route is gone again (expect 404, not 401)"
CODE="$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 https://api2.mycountrymobile.com/api/admin/leads/list)"
echo "GET /api/admin/leads/list -> $CODE"

echo "== done. The signup_leads table itself is left in place - this only removes"
echo "   the code, not the data. Drop the table separately if that is also wanted."
