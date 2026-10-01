#!/bin/bash
# Acepeak - give the machine the same project structure as the unified
# application: the backend source beside the runtime, plus the Acepeak
# frontend repository.
#
# node_modules is left behind (npm install rebuilds it) and so is every .env,
# so no live secret travels with the source.
set -u
DST="root@206.221.176.179"
SSHOPT="-o BatchMode=yes -o ConnectTimeout=15"
LOG=/tmp/claude-0/-home-ucaas-mycountrymobile-web/971b0e97-42d5-4199-b7b1-e801d7184be4/scratchpad/wave5-source.log
exec > "$LOG" 2>&1
echo "=== source copy started $(date -u) ==="

ssh $SSHOPT $DST 'mkdir -p /home/ucaas/UCAAS/mcm-repos /home/ucaas/UCAAS/backups'

echo "--- backend source: /home/ucaas/UCAAS/mcm-repos ---"
rsync -a --delete-after \
  --exclude 'node_modules/' \
  --exclude '.env' --exclude '.env.*' \
  --exclude '*.pem' --exclude '*.key' \
  --exclude '*.log' \
  -e "ssh $SSHOPT" \
  /home/ucaas/UCAAS/mcm-repos/ "$DST:/home/ucaas/UCAAS/mcm-repos/"
echo "rsync exit: $?  $(date -u)"

echo "--- Acepeak frontend repository ---"
ssh $SSHOPT $DST 'set -e
  mkdir -p /home/ucaas
  if [ -d /home/ucaas/Ucaas_acepeak/.git ]; then
    git -C /home/ucaas/Ucaas_acepeak fetch --all --quiet && echo "fetched"
  else
    git clone --quiet https://github.com/bideptart/Ucaas_acepeak /home/ucaas/Ucaas_acepeak && echo "cloned"
  fi
  git -C /home/ucaas/Ucaas_acepeak log -1 --format="%h %ad %s" --date=short'

echo "=== source copy finished $(date -u) ==="
