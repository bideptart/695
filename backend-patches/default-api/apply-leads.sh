#!/usr/bin/env bash
# Apply sales-lead capture (open lead on sign-up OTP verify, converted on real
# signup/signup-on-trial) to the live API.
# Run from this host as root:  bash backend-patches/default-api/apply-leads.sh
# Every step is its own ssh; the script stops at the first failure.
#
# NOT YET APPLIED - authored for review only. See leads/README.md for the
# full design writeup, the exact anchor text, and the fail-open guarantee.
set -euo pipefail
MCM_PATCH_DRY=''  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
HERE="$(cd "$(dirname "$0")" && pwd)"
R=mcm-api-new                                  # never the IP - fail2ban bans it
D=/var/www/prod/default-api
S=/root/patches-staged/signup-leads-18sep

echo "== 0. stage patch_leads.py and its leads/ payload on 104"
ssh "$R" "mkdir -p $S"
scp -q "$HERE/patch_leads.py" "$R:$S/"
scp -qr "$HERE/leads" "$R:$S/"

echo "== 1. check only - confirms every anchor matches exactly once and nothing is already applied"
ssh "$R" "python3 $S/patch_leads.py --check $D/dist"

echo "== 2. apply: 4 new files + 2 anchored edits. patch_leads.py makes its own"
echo "        timestamped .bak-leads-<stamp> of every file it overwrites before"
echo "        touching it, and node --check's every file it writes."
ssh "$R" "python3 $S/patch_leads.py $D/dist"

echo "== 3. syntax check every touched/added file again (independent of patch_leads.py's own check)"
ssh "$R" "cd $D && for f in dist/models/SignupLead.js dist/services/LeadsService.js dist/controllers/Admin/LeadsController.js dist/routers/Admin/leadsRoute.js dist/routers/Admin/index.js dist/controllers/AuthController.js; do node --check \$f && echo \"ok \$f\"; done"

echo "== 4. reload (zero-downtime cluster reload)"
ssh "$R" "pm2 reload default-api --update-env >/dev/null && sleep 4 && pm2 list | grep -E 'default-api' "

echo "== 5. verify: the new admin endpoint is mounted and guarded (expect 401, not 404)"
CODE="$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 https://api2.mycountrymobile.com/api/admin/leads/list)"
echo "GET /api/admin/leads/list -> $CODE"
if [ "$CODE" = "404" ]; then
  echo "!! 404 means the route did not mount - check step 2's output and dist/routers/Admin/index.js" >&2
  exit 1
fi

echo "== done. Nothing here changes what verifyOtp/signup/signupOnTrial return to a"
echo "   caller - both hooks are fail-open (see leads/README.md). Watch the process"
echo "   log for '[SIGNUP_LEAD]' lines after this reload as the first sanity check."
echo "== Rollback: bash backend-patches/default-api/rollback-leads.sh"
