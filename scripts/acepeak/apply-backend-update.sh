#!/bin/bash
# Install the backend files the live platform changed after Acepeak was cloned.
# Rewrites the hard-coded ".mycountrymobile.com" SIP domain as it goes - left
# alone, Acepeak's phones would be handed the other provider's domain.
set -u
STAGE=/root/acepeak-setup/backend-update
DEST=/var/www/prod
STAMP=$(date -u +%Y%m%d-%H%M%S)
BACKUP=/root/acepeak-setup/backend-backup-$STAMP

[ -d "$STAGE" ] || { echo "staging directory missing"; exit 1; }

echo "== 1. backing up every file this will touch =="
n=0
while IFS= read -r rel; do
  if [ -f "$DEST/$rel" ]; then
    mkdir -p "$BACKUP/$(dirname "$rel")"
    cp -a "$DEST/$rel" "$BACKUP/$rel"
    n=$((n+1))
  fi
done < <(cd "$STAGE" && find . -type f | sed 's|^\./||')
echo "   backed up $n existing file(s) to $BACKUP"

echo "== 2. rewriting the hard-coded domain in the staged copies =="
r=$(grep -rl '\.mycountrymobile\.com' "$STAGE" --include="*.js" 2>/dev/null | wc -l)
grep -rl '\.mycountrymobile\.com' "$STAGE" --include="*.js" 2>/dev/null \
  | xargs -r sed -i 's/"\.mycountrymobile\.com"/".acepeak.com"/g'
echo "   rewrote in $r file(s)"

echo "== 3. checking every staged file still parses =="
bad=0
while IFS= read -r f; do node --check "$f" >/dev/null 2>&1 || { echo "   FAILS: $f"; bad=$((bad+1)); }; done \
  < <(find "$STAGE" -name "*.js")
[ "$bad" -gt 0 ] && { echo "   $bad file(s) do not parse - nothing installed"; exit 1; }
echo "   all parse"

echo "== 4. installing =="
(cd "$STAGE" && tar -cf - .) | (cd "$DEST" && tar -xf -)
echo "   installed $(cd "$STAGE" && find . -type f | wc -l) file(s)"

echo "== 5. restarting =="
pm2 restart default-api campaign-api >/dev/null 2>&1
sleep 25
echo "   $(pm2 jlist 2>/dev/null | python3 -c "
import sys,json,time
d=json.load(sys.stdin); now=time.time()*1000
bad=[x['name'] for x in d if not (x['pm2_env'].get('status')=='online' and (now-x['pm2_env'].get('pm_uptime',now))/1000>=15)]
print('%d of %d steady; not steady: %s' % (len(d)-len(bad), len(d), ', '.join(bad) if bad else 'none'))
")"
echo
echo "To undo:  cp -a $BACKUP/. $DEST/ && pm2 restart default-api campaign-api"
echo "(note: the 28 files that are NEW have no backup - remove them by hand if undoing)"
