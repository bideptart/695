#!/bin/bash
# Pull Acepeak's runtime backups onto 215.
#
# Deliberately a PULL, not a push. 215 already has a key for Acepeak, and
# Acepeak is the internet-facing machine - giving it credentials for 215 would
# mean a break-in there reached the source of everything.
set -u
SRC_HOST=root@206.221.176.179
SRC_DIR=/root/acepeak-backups
DEST=/home/ucaas/acepeak-runtime-backups
LOG=/var/log/acepeak-backup-pull.log
KEEP=30

mkdir -p "$DEST"
say() { echo "$(date -u '+%Y-%m-%d %H:%M:%S UTC')  $*" >> "$LOG"; }

say "start"

if ! rsync -a --ignore-existing \
      -e "ssh -o BatchMode=yes -o ConnectTimeout=20" \
      "$SRC_HOST:$SRC_DIR/acepeak-runtime-*.tar.gz" "$DEST/" 2>>"$LOG"; then
  say "ERROR pull failed - Acepeak's runtime backup is NOT copied off that machine"
  exit 1
fi

NEWEST=$(ls -1t "$DEST"/acepeak-runtime-*.tar.gz 2>/dev/null | head -1)
if [ -z "$NEWEST" ]; then
  say "ERROR nothing here after the pull"
  exit 1
fi

# An unread archive is not a backup.
if ! tar -tzf "$NEWEST" >/dev/null 2>&1; then
  say "ERROR the newest archive does not read back: $NEWEST"
  exit 1
fi

AGE_H=$(( ( $(date +%s) - $(stat -c %Y "$NEWEST") ) / 3600 ))
say "newest $(basename "$NEWEST") $(du -h "$NEWEST" | cut -f1), $(tar -tzf "$NEWEST" | wc -l) entries, ${AGE_H}h old"
if [ "$AGE_H" -gt 48 ]; then
  say "WARNING the newest backup is more than 48h old - is the job on Acepeak still running?"
fi

ls -1t "$DEST"/acepeak-runtime-*.tar.gz 2>/dev/null | tail -n +$((KEEP+1)) | while read -r old; do
  rm -f "$old" && say "removed $(basename "$old")"
done

say "done"
