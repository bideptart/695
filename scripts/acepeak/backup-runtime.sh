#!/bin/bash
# Acepeak - back up the running code that exists in no repository.
#
# The platform's own source repositories are already pushed to GitHub every two
# hours by backup-to-github.sh. This covers the other thing: the code that is
# actually RUNNING, which is hand-patched and does not match that source.
# Measured 28 Sep: default-api runs 478 compiled files and has 0 TypeScript,
# while the backed-up source holds 466. A restore from source is NOT this.
#
# What it deliberately leaves out, and why:
#   node_modules  3.5 GB, rebuilt by npm from package-lock
#   */tmp         6.6 GB of embedded-database storage - runtime state, not code
#   .env, keys    secrets. A restore therefore needs those supplied separately;
#                 that is a deliberate limit, not an oversight.
#   logs          noise
#
# What is left is small enough to keep many copies of - about 600 MB.
set -u

STAMP=$(date -u +%Y%m%d-%H%M%S)
WORK=/root/acepeak-backups
ARCHIVE="$WORK/acepeak-runtime-$STAMP.tar.gz"
LOG=/var/log/acepeak/runtime-backup.log
OFFBOX_HOST="${OFFBOX_HOST:-root@134.119.214.215}"
# The key on 215 is forced to rrsync in write-only mode and locked to the backup
# folder, so this path is relative to that folder, and this machine cannot read
# anything back or open a shell there even if it is broken into.
OFFBOX_KEY="${OFFBOX_KEY:-/root/.ssh/acepeak_backup}"
KEEP=14

mkdir -p "$WORK" "$(dirname "$LOG")"
say() { echo "$(date -u '+%Y-%m-%d %H:%M:%S UTC')  $*" >> "$LOG"; }

say "start"

EXCLUDES=(
  --exclude='node_modules'
  --exclude='tmp'
  --exclude='*.log'
  --exclude='logs'
  --exclude='.env' --exclude='.env.*' --exclude='*.env'
  --exclude='*.pem' --exclude='*.key'
  --exclude='secrets'
  --exclude='__pycache__'
  --exclude='*.pyc'
)

PATHS=()
for p in /var/www/prod /var/www/admin-unified /var/www/web-portal \
         /opt/fs-xml-api-1.2.5 /opt/fs-directory-manager /opt/call-manager-api \
         /opt/esl-manager /opt/queue-agent-service /opt/recording-control \
         /opt/callcenter-config-shim /opt/mcm-livekit /opt/call-json-cdr \
         /opt/kamailio-live-calls /opt/sip-probe /opt/freeswitch-mods \
         /opt/fs-configuration-manager /opt/status-monitor \
         /etc/nginx/sites-available /etc/nginx/nginx.conf; do
  [ -e "$p" ] && PATHS+=("$p")
done

if ! tar -czf "$ARCHIVE" "${EXCLUDES[@]}" "${PATHS[@]}" 2>>"$LOG"; then
  say "ERROR tar failed"
  rm -f "$ARCHIVE"
  exit 1
fi

SIZE=$(du -h "$ARCHIVE" | cut -f1)
say "archived $SIZE -> $ARCHIVE"

# A backup nobody has checked is not a backup.
if ! tar -tzf "$ARCHIVE" >/dev/null 2>&1; then
  say "ERROR the archive does not read back - deleting it"
  rm -f "$ARCHIVE"
  exit 1
fi
COUNT=$(tar -tzf "$ARCHIVE" 2>/dev/null | wc -l)
say "verified, $COUNT entries"

# A secret must not travel with it, whatever the excludes were meant to do.
if tar -tzf "$ARCHIVE" 2>/dev/null | grep -qiE '(^|/)\.env($|\.)|\.pem$|\.key$|id_rsa|id_ed25519'; then
  say "REFUSED the archive contains something secret-shaped - deleting it"
  rm -f "$ARCHIVE"
  exit 1
fi

# Off the machine. One disk is not a backup.
if rsync -a -e "ssh -i $OFFBOX_KEY -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=20 -o StrictHostKeyChecking=accept-new" \
     "$ARCHIVE" "$OFFBOX_HOST:/" 2>>"$LOG"; then
  say "copied off the machine to $OFFBOX_HOST"
else
  say "WARNING off-box copy FAILED - this backup exists ONLY on 206.221.176.179"
fi

ls -1t "$WORK"/acepeak-runtime-*.tar.gz 2>/dev/null | tail -n +$((KEEP+1)) | while read -r old; do
  rm -f "$old" && say "removed old backup $(basename "$old")"
done

say "done"
