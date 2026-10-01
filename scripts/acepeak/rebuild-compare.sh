#!/bin/bash
# Build each service from source and compare the bundle with the one running.
# Builds into the source tree only - nothing deployed, nothing restarted.
# Identical hash = the source is faithful and a rebuild would change nothing.
B=/home/ucaas/UCAAS/mcm-repos
OUT=/root/acepeak-setup/rebuild-compare.txt
: > "$OUT"
for S in calendar-api campaign-api chat-api contact-api crm-integration-api \
         notification-api security-api sms-api socket-api socket-presence-api video-api; do
  D=$B/$S
  [ -d "$D" ] || { echo "$S NO-SOURCE" >> "$OUT"; continue; }
  cd "$D" || continue
  if [ ! -d node_modules ]; then
    npm install --no-audit --no-fund > /root/acepeak-setup/build-$S.log 2>&1 || { echo "$S INSTALL-FAILED" >> "$OUT"; continue; }
  fi
  npm run build >> /root/acepeak-setup/build-$S.log 2>&1 || { echo "$S BUILD-FAILED" >> "$OUT"; continue; }
  NEW=$(find "$D/dist" -name "index.js" 2>/dev/null | head -1)
  OLD=$(find "/var/www/prod/$S/dist" -name "index.js" 2>/dev/null | head -1)
  if [ -z "$NEW" ] || [ -z "$OLD" ]; then echo "$S NO-BUNDLE new=${NEW:-none} old=${OLD:-none}" >> "$OUT"; continue; fi
  hn=$(sha256sum "$NEW" | cut -d" " -f1)
  ho=$(sha256sum "$OLD" | cut -d" " -f1)
  if [ "$hn" = "$ho" ]; then
    echo "$S IDENTICAL $(stat -c %s "$OLD")" >> "$OUT"
  else
    echo "$S DIFFERS running=$(stat -c %s "$OLD") rebuilt=$(stat -c %s "$NEW")" >> "$OUT"
  fi
done
echo "DONE" >> "$OUT"
