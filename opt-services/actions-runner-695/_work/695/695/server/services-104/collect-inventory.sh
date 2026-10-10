#!/usr/bin/env bash
# READ-ONLY inventory of one server, so 695 can be compared against unified (181 backend, 215 frontend).
#
#   bash collect-inventory.sh            # writes /root/inventory-<host>-<time>.tgz and prints its path
#
# Run it on 104.194.8.181 and on 134.119.214.215, then copy each .tgz back to 695
# (scp it to root@45.58.113.194:/root/UCAAS/inventory/ ).
#
# WHAT IS IN IT: names, file hashes, counts and versions. NEVER a secret value:
#   * env files -> KEY NAME and set/empty only
#   * config / credential-bearing files -> md5 of the file, not its contents
#   * databases -> table and column names, estimated row counts; no rows
# WHAT IT DOES NOT DO: write anything except its own output folder, restart anything, or change any setting.
# Every section is independent; one that cannot run (a tool not installed) is skipped and noted.
set -u
export LC_ALL=C
HOST=$(hostname -s 2>/dev/null || echo host)
STAMP=$(date +%Y%m%d-%H%M%S)
OUT=$(mktemp -d /tmp/inventory-$HOST-XXXXXX)
note() { echo "$*" >> "$OUT/_notes.txt"; }
sec() { echo "  $*" >&2; }

echo "collecting from $HOST -> $OUT" >&2

sec "host"
{ echo "host=$HOST"; date -u +%FT%TZ; uname -r; ip -4 -o addr show 2>/dev/null | awk '{print $2,$4}'; } > "$OUT/host.txt" 2>&1

sec "listening ports"
ss -ltnup 2>/dev/null | awk 'NR>1{n=split($5,a,":"); p=a[n]; proc=$NF; gsub(/users:\(\("/,"",proc); sub(/".*/,"",proc); print $1, p, proc}' | sort -u > "$OUT/ports.txt"

sec "systemd"
systemctl list-unit-files --no-legend 2>/dev/null | awk '$2=="enabled"{print $1}' | sort > "$OUT/systemd-enabled.txt"
systemctl list-units --all --no-legend --type=service,timer,path 2>/dev/null | awk '{print $1, $3, $4}' | sort > "$OUT/systemd-units.txt"
systemctl list-timers --all --no-legend 2>/dev/null | awk '{print $(NF-1), $NF}' | sort -u > "$OUT/systemd-timers.txt"

sec "pm2 / docker"
if command -v pm2 >/dev/null 2>&1; then
  pm2 jlist 2>/dev/null | python3 -c "
import json,sys
try: d=json.load(sys.stdin)
except Exception: d=[]
for p in sorted(d, key=lambda x: x.get('name','')):
    e=p.get('pm2_env',{})
    print(p.get('name'), e.get('status'), 'inst=%s'%e.get('instances','-'), 'appinst=%s'%e.get('NODE_APP_INSTANCE','-'), (e.get('pm_exec_path') or '')[-70:])
" > "$OUT/pm2.txt" 2>&1
else note "pm2 not installed"; fi
command -v docker >/dev/null 2>&1 && docker ps -a --format '{{.Names}} {{.Image}} {{.Status}}' 2>/dev/null | sort > "$OUT/docker.txt" || note "docker not available"

sec "file hashes (config, jobs, units, scripts)"
hashes() { # hashes DIR-or-glob... -> "md5  path"  (names + md5 only)
  for g in "$@"; do
    for f in $g; do
      [ -f "$f" ] || continue
      case "$f" in *.bak*|*.log|*.pyc|*/node_modules/*|*/tls/*|*.pem|*.key|*/.voicemail-pin-pepper) continue ;; esac
      printf '%s  %s\n' "$(md5sum "$f" 2>/dev/null | cut -d' ' -f1)" "$f"
    done
  done | sort -k2
}
{ hashes "/etc/cron.d/*" "/usr/local/sbin/*" "/usr/local/bin/*" "/opt/*.py" "/opt/*.sh" "/opt/*/*.py" "/opt/*/*.sh" \
         "/etc/systemd/system/*.service" "/etc/systemd/system/*.timer" "/etc/systemd/system/*.path" \
         "/etc/nginx/conf.d/*" "/etc/nginx/sites-enabled/*" "/etc/nginx/nginx.conf"; } > "$OUT/files-system.md5" 2>/dev/null
{ [ -d /etc/freeswitch ] && find /etc/freeswitch -type f 2>/dev/null | grep -vE '/(tls|sounds)/|\.bak|\.pepper|/\.voicemail' | sort | while read -r f; do printf '%s  %s\n' "$(md5sum "$f" | cut -d' ' -f1)" "$f"; done; } > "$OUT/files-freeswitch.md5" 2>/dev/null
{ [ -d /etc/kamailio ] && find /etc/kamailio -type f 2>/dev/null | grep -vE '\.bak|/tls/|\.db$' | sort | while read -r f; do printf '%s  %s\n' "$(md5sum "$f" | cut -d' ' -f1)" "$f"; done; } > "$OUT/files-kamailio.md5" 2>/dev/null
{ for d in /etc/jitsi /opt/mcm-livekit/configs /opt/mcm-livekit /etc/turnserver.conf /root/captain-api-py /root/composio-service /root/livekit-service /root/livekit-agent /root/livekit-agent-104; do
    [ -e "$d" ] && find "$d" -maxdepth 3 -type f \( -name '*.py' -o -name '*.yaml' -o -name '*.yml' -o -name '*.conf' -o -name '*.cfg' -o -name '*.json' -o -name '*.sh' -o -name '*.js' \) 2>/dev/null \
      | grep -vE '\.bak|node_modules|/venv/|/\.venv/|__pycache__|/secrets/|package-lock' | sort | while read -r f; do printf '%s  %s\n' "$(md5sum "$f" | cut -d' ' -f1)" "$f"; done; done; } > "$OUT/files-ai-media.md5" 2>/dev/null

sec "application code (dist hashes, package versions, git heads)"
{ for d in /var/www/prod/*/; do
    n=$(basename "$d"); [ -d "$d/dist" ] || continue
    find "$d/dist" -type f ! -name '*.log' ! -name '*.map' ! -name '*.bak*' ! -path '*/logs/*' 2>/dev/null | sort | while read -r f; do printf '%s  %s\n' "$(md5sum "$f" | cut -d' ' -f1)" "${f#/var/www/prod/}"; done
  done; } > "$OUT/app-dist.md5" 2>/dev/null
{ for d in /var/www/prod/*/; do
    n=$(basename "$d")
    v=$(python3 -c "import json;p=json.load(open('$d/package.json'));print(p.get('version'),len(p.get('dependencies',{})))" 2>/dev/null)
    g=$(git -C "$d" log -1 --format='%h %cs %s' 2>/dev/null | cut -c1-90)
    echo "$n | pkg: ${v:-none} | git: ${g:-none}"
  done; } > "$OUT/app-versions.txt" 2>/dev/null
for d in /root/mycountrymobile-web /home/ucaas/mycountrymobile-web /root/695 /root/UCAAS/unified3-src /root/captain-api-py /root/composio-service /root/livekit-service /root/livekit-agent /root/livekit-agent-104; do
  [ -d "$d/.git" ] && echo "$d | $(git -C "$d" log -1 --format='%h %cs %s' 2>/dev/null | cut -c1-90) | branch $(git -C "$d" branch --show-current 2>/dev/null)"
done > "$OUT/git-heads.txt" 2>/dev/null
# web bundles served (frontend / admin)
for d in /var/www/*/dist /var/www/*/*/dist; do [ -f "$d/index.html" ] && echo "$d | index.html $(md5sum "$d/index.html" | cut -c1-12) | $(grep -oE 'assets/index-[A-Za-z0-9_-]+\.js' "$d/index.html" | head -1)"; done > "$OUT/web-bundles.txt" 2>/dev/null

sec "env key names (never values)"
python3 - > "$OUT/env-keys.tsv" 2>/dev/null <<'EOF'
import glob, re
pats = ["/var/www/prod/*/.env", "/opt/*/.env", "/opt/*/*.env", "/opt/mcm-livekit/secrets/.env", "/root/captain-api-py/.env",
        "/root/composio-service/.env", "/root/livekit-service/.env", "/root/livekit-agent/.env", "/root/livekit-agent-104/.env",
        "/etc/unified/*.env", "/etc/jitsi/jibri/upload.env", "/var/www/*/.env"]
seen = set()
for pat in pats:
    for p in sorted(glob.glob(pat)):
        if p in seen or ".bak" in p or "node_modules" in p: continue
        seen.add(p)
        try: lines = open(p, errors="replace").read().splitlines()
        except Exception: continue
        for ln in lines:
            s = ln.strip()
            if not s or s.startswith("#") or "=" not in s: continue
            k, v = s.split("=", 1); k = re.sub(r"^export\s+", "", k.strip())
            if re.match(r"^[A-Za-z_][A-Za-z0-9_]*$", k): print(f"{p}\t{k}\t{'set' if v.strip().strip(chr(39)+chr(34)) else 'empty'}")
EOF

sec "databases (schema and estimated counts only)"
DBPW=$(grep -h '^DB_PASSWORD=' /var/www/prod/default-api/.env 2>/dev/null | head -1 | cut -d= -f2- | tr -d "'\"")
DBU=$(grep -h '^DB_USER=' /var/www/prod/default-api/.env 2>/dev/null | head -1 | cut -d= -f2- | tr -d "'\"")
myq() { if [ -n "$DBPW" ]; then MYSQL_PWD="$DBPW" mysql -h 127.0.0.1 -u "${DBU:-root}" -N -B -e "$1" 2>/dev/null; else mysql -N -B -e "$1" 2>/dev/null; fi; }
if myq "select 1" | grep -q 1; then
  myq "select schema_name from information_schema.schemata where schema_name not in ('information_schema','performance_schema','sys','mysql') order by 1" > "$OUT/mysql-dbs.txt"
  myq "select table_name, ifnull(table_rows,0) from information_schema.tables where table_schema='mycountrymobile_db' order by 1" > "$OUT/mysql-main-tables.tsv"
  myq "select table_name, column_name, column_type, is_nullable from information_schema.columns where table_schema='mycountrymobile_db' order by 1, ordinal_position" > "$OUT/mysql-main-columns.tsv"
  # one tenant database as the tenant-schema sample: the newest
  T=$(myq "select schema_name from information_schema.schemata where schema_name like 'mcm\\_%' order by 1 desc limit 1")
  [ -n "$T" ] && { echo "$T" > "$OUT/mysql-tenant-sample-name.txt"; myq "select table_name, column_name, column_type, is_nullable from information_schema.columns where table_schema='$T' order by 1, ordinal_position" > "$OUT/mysql-tenant-columns.tsv"; }
  # tenant schema drift: how many tenant DBs have each table
  myq "select table_name, count(distinct table_schema) from information_schema.tables where table_schema like 'mcm\\_%' group by 1 order by 1" > "$OUT/mysql-tenant-table-spread.tsv"
  myq "select routine_name from information_schema.routines where routine_schema='mycountrymobile_db' order by 1" > "$OUT/mysql-main-routines.txt"
  myq "select trigger_name from information_schema.triggers where trigger_schema='mycountrymobile_db' order by 1" > "$OUT/mysql-main-triggers.txt"
  myq "select event_name from information_schema.events where event_schema='mycountrymobile_db' order by 1" > "$OUT/mysql-main-events.txt"
else note "mysql: could not connect"; fi
if command -v mongosh >/dev/null 2>&1; then
  mongosh --quiet --eval 'db.getMongo().getDBNames().forEach(n=>{const d=db.getSiblingDB(n); d.getCollectionNames().forEach(c=>print(n+"\t"+c+"\t"+d.getCollection(c).estimatedDocumentCount()))})' 2>/dev/null > "$OUT/mongo-collections.tsv"
elif command -v mongo >/dev/null 2>&1; then
  mongo --quiet --eval 'db.getMongo().getDBNames().forEach(function(n){var d=db.getSiblingDB(n); d.getCollectionNames().forEach(function(c){print(n+"\t"+c+"\t"+d.getCollection(c).count())})})' 2>/dev/null > "$OUT/mongo-collections.tsv"
else note "mongo shell not installed"; fi
if command -v psql >/dev/null 2>&1; then
  for pgdb in unified3_ai captain; do sudo -u postgres psql -At -d "$pgdb" -c "select table_name||E'\t'||column_name||E'\t'||data_type from information_schema.columns where table_schema='public' order by 1, ordinal_position" 2>/dev/null > "$OUT/pg-$pgdb-columns.tsv"; done
  sudo -u postgres psql -At -c "select extname||' '||extversion from pg_extension order by 1" -d unified3_ai 2>/dev/null > "$OUT/pg-extensions.txt"
else note "psql not installed"; fi
command -v redis-cli >/dev/null 2>&1 && redis-cli dbsize 2>/dev/null > "$OUT/redis-dbsize.txt"

sec "telephony state"
if command -v docker >/dev/null 2>&1 && docker ps --format '{{.Names}}' | grep -q '^mcm-freeswitch$'; then
  docker exec mcm-freeswitch fs_cli -x "version" 2>/dev/null | head -1 > "$OUT/fs-version.txt"
  docker exec mcm-freeswitch fs_cli -x "show modules" 2>/dev/null | awk -F, 'NR>1{print $2}' | sort -u > "$OUT/fs-modules.txt"
  docker exec mcm-freeswitch fs_cli -x "sofia status" 2>/dev/null | awk '$2=="profile"||$2=="gateway"{print $1,$2,$NF}' > "$OUT/fs-sofia.txt"
  docker exec mcm-freeswitch fs_cli -x "sofia xmlstatus profile internal" 2>/dev/null | grep -oE '<(multiple-registrations|apply-candidate-acl|rtp-ip|ext-rtp-ip)>[^<]*' > "$OUT/fs-internal-profile.txt"
  docker inspect mcm-freeswitch --format '{{.Config.Image}} {{.HostConfig.NetworkMode}}' 2>/dev/null > "$OUT/fs-container.txt"
  ls /etc/freeswitch/sounds/mcm 2>/dev/null > "$OUT/fs-mcm-sounds.txt"; find /etc/freeswitch/sounds/mcm -type f 2>/dev/null | sort > "$OUT/fs-mcm-sound-files.txt"
else note "no mcm-freeswitch container"; fi
command -v kamailio >/dev/null 2>&1 && kamailio -v 2>/dev/null | head -1 > "$OUT/kamailio-version.txt"

sec "nginx server names / listeners"
nginx -T 2>/dev/null | grep -E "^\s*(server_name|listen)\s" | sed 's/^\s*//' | sort | uniq -c | sort -rn | head -80 > "$OUT/nginx-servers.txt"
crontab -l 2>/dev/null | sed -E 's/(pass(word)?|secret|token|key)=[^ ]+/\1=<hidden>/Ig' > "$OUT/crontab-root.txt"

sec "packing"
( cd "$OUT" && for f in *; do [ -s "$f" ] || rm -f "$f"; done )
TGZ=/root/inventory-$HOST-$STAMP.tgz
tar -czf "$TGZ" -C "$(dirname "$OUT")" "$(basename "$OUT")" 2>/dev/null
echo
echo "DONE: $TGZ  ($(du -h "$TGZ" | cut -f1), $(ls "$OUT" | wc -l) files)"
echo "Contains names, hashes and counts only. Copy it to 695:  scp $TGZ root@45.58.113.194:/root/UCAAS/inventory/"
[ -f "$OUT/_notes.txt" ] && { echo "Skipped sections:"; sed 's/^/  - /' "$OUT/_notes.txt"; }
rm -rf "$OUT"
