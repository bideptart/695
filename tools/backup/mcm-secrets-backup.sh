#!/bin/bash
# Nightly ENCRYPTED backup of what must never go to GitHub: .env values, TLS keys, LiveKit/Firebase keys,
# SSH keys, Kamailio DB, Jitsi accounts, small state files. Encrypted with age for the key held on 215
# (/root/.config/mcm-secrets-backup/age-key.txt); copied to 215 like the database backups.
set -uo pipefail
RECIPIENT=age10flrcdsrvxcwgxp5rerul6zhaumjf9pa7vaw6k5qnquv4vpk6uusa2zrjk
OUT=/home/mcm-secrets; KEEP_DAYS=14
OFFSITE_HOST=134.119.214.215; OFFSITE_PATH=/home/mcm-offsite-backups/secrets; OFFSITE_KEY=/root/.ssh/mcm_backup_offsite
LOG=/var/log/mcm-secrets-backup.log; TS=$(date -u +%F_%H%M)
say() { echo "$(date -u +%FT%TZ) $*" >> "$LOG"; }
mkdir -p "$OUT" && chmod 700 "$OUT"
LIST=$(mktemp); trap 'rm -f "$LIST"' EXIT
{
  find /var/www/prod /opt /etc/livekit -maxdepth 3 \( -name '.env' -o -name '*.env' -o -name '.env.production' \) -type f ! -path '*/node_modules/*' ! -name '*.bak*' 2>/dev/null
  find /var/www/prod -maxdepth 3 -name '*firebase-adminsdk*.json' 2>/dev/null
  for p in /etc/letsencrypt /etc/kamailio /etc/freeswitch/tls /etc/freeswitch/scripts/config.lua /etc/freeswitch/config.lua /etc/freeswitch/scripts/functions.lua \
           /etc/freeswitch/autoload_configs/event_socket.conf.xml /opt/fs-directory-manager/config.yaml /opt/mcm-livekit/secrets /etc/livekit /etc/nginx/ssl /etc/ssl/private \
           /var/lib/prosody /etc/prosody /etc/jitsi /etc/turnserver.conf /opt/esl-manager/data /opt/did-inventory /etc/mcm-livecheck /etc/mcm-live-snapshot \
           /root/.ssh /root/gdrive-backup.json /root/.git-credentials /root/db-credentials.txt /etc/iptables /etc/fail2ban/jail.local; do [ -e "$p" ] && echo "$p"; done
} | sort -u > "$LIST"
F="$OUT/secrets-$TS.tar.gz.age"
tar czf - --warning=no-file-changed -T "$LIST" 2>>"$LOG" | age -r "$RECIPIENT" > "$F" && chmod 600 "$F"
[ -s "$F" ] || { say "FAILED archive empty"; exit 1; }
n=$(wc -l < "$LIST"); size=$(du -h "$F" | cut -f1)
find "$OUT" -name 'secrets-*.age' -mtime +$KEEP_DAYS -delete
off=FAILED
ssh -i $OFFSITE_KEY -o BatchMode=yes -o ConnectTimeout=30 root@$OFFSITE_HOST "mkdir -p $OFFSITE_PATH && chmod 700 $OFFSITE_PATH" >>"$LOG" 2>&1 && \
rsync -a --timeout=600 -e "ssh -i $OFFSITE_KEY -o BatchMode=yes -o ConnectTimeout=30" "$F" "root@$OFFSITE_HOST:$OFFSITE_PATH/" >>"$LOG" 2>&1 && off=OK
say "done $TS items=$n archive=$size offsite=$off status=$([ $off = OK ] && echo OK || echo FAILED)"
[ $off = OK ]
