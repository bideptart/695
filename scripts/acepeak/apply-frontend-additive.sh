#!/bin/bash
# Apply only the additive part of unified's updates to the Acepeak portal:
# 2 files Acepeak had never customised, and 34 files it did not have at all.
# Nothing Acepeak changed is overwritten.
set -u
REPO=/home/ucaas/Ucaas_acepeak
STAGE=/root/acepeak-setup/frontend-additive
STAMP=$(date -u +%Y%m%d-%H%M%S)
BACKUP=/root/acepeak-setup/frontend-backup-$STAMP

[ -d "$STAGE" ] || { echo "staging missing"; exit 1; }

echo "== 1. backing up =="
mkdir -p "$BACKUP"
tar -czf "$BACKUP/src.tar.gz" -C "$REPO" src && echo "   src saved"
[ -d "$REPO/dist" ] && tar -czf "$BACKUP/dist.tar.gz" -C "$REPO" dist && echo "   dist saved (the build currently being served)"

echo "== 2. copying the additive files in =="
rsync -a "$STAGE/" "$REPO/src/"
echo "   $(cd "$STAGE" && find . -type f | wc -l) file(s) in place"

echo "== 3. building =="
cd "$REPO"
if npx vite build > /root/acepeak-setup/frontend-rebuild.log 2>&1; then
  echo "   build OK"
else
  echo "   BUILD FAILED - restoring the previous source and build"
  rm -rf "$REPO/src" && tar -xzf "$BACKUP/src.tar.gz" -C "$REPO"
  [ -f "$BACKUP/dist.tar.gz" ] && rm -rf "$REPO/dist" && tar -xzf "$BACKUP/dist.tar.gz" -C "$REPO"
  echo "   restored. Last lines of the build log:"
  tail -15 /root/acepeak-setup/frontend-rebuild.log | sed 's/^/     /'
  exit 1
fi

echo "== 4. is the portal still served? =="
sleep 2
code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 -H "Host: ucaas.acepeak.com" http://127.0.0.1/)
echo "   portal: HTTP $code"
if [ "$code" != "200" ]; then
  echo "   NOT 200 - restoring the previous build"
  rm -rf "$REPO/dist" && tar -xzf "$BACKUP/dist.tar.gz" -C "$REPO"
  exit 1
fi

echo
echo "Backup: $BACKUP"
echo "To undo: rm -rf $REPO/src $REPO/dist && tar -xzf $BACKUP/src.tar.gz -C $REPO && tar -xzf $BACKUP/dist.tar.gz -C $REPO"
