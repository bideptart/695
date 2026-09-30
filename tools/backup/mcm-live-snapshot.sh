#!/bin/bash
# Nightly snapshot of this server's settings and code into a private GitHub repo.
# Secrets never leave: .env files become key-name lists, keys/certs/DBs are skipped, every known
# secret value is replaced, and gitleaks must pass before anything is pushed.
#   mcm-live-snapshot.sh            snapshot, commit, push
#   mcm-live-snapshot.sh --dry-run  snapshot + scan, no commit/push
set -uo pipefail
REMOTE=git@github-live-snapshot:floatchatai/unified.git
BRANCH=main
WORK=/var/lib/mcm-live-snapshot
REPO=$WORK/repo
HOST=$(hostname)
ROOT=$REPO/servers/$HOST
LOG=/var/log/mcm-live-snapshot.log
MAXMB=50
DRY=0; [ "${1:-}" = "--dry-run" ] && DRY=1
say() { echo "$(date -u +%FT%TZ) $*" | tee -a "$LOG"; }
exec 9>/run/mcm-live-snapshot.lock; flock -n 9 || { say "already running"; exit 0; }
mkdir -p "$WORK" && chmod 700 "$WORK"
say "start (dry-run=$DRY)"

if [ ! -d "$REPO/.git" ]; then
  git clone -q "$REMOTE" "$REPO" 2>>"$LOG" || { mkdir -p "$REPO" && git -C "$REPO" init -q -b "$BRANCH" && git -C "$REPO" remote add origin "$REMOTE"; }
fi
cd "$REPO" || exit 1
git config user.name "mcm-live-snapshot"; git config user.email "mcm-live-snapshot@$HOST"
git fetch -q origin "$BRANCH" 2>/dev/null && git checkout -q -B "$BRANCH" "origin/$BRANCH" 2>/dev/null || git checkout -q -B "$BRANCH"
rm -rf "$ROOT"; mkdir -p "$ROOT"

EXC=(--exclude=node_modules --exclude=.git --exclude=tmp --exclude=__pycache__ --exclude=venv --exclude=.venv --exclude=site-packages
     --exclude=logs --exclude='*.log' --exclude='*.log.*' --exclude='*.gz' --exclude='*.bak*' --exclude='*.pristine*' --exclude='*.dpkg-*'
     --exclude='.env' --exclude='.env.*' --exclude='*.env' --exclude='*.pem' --exclude='*.key' --exclude='*.crt' --exclude='*.p12' --exclude='*.pfx'
     --exclude='*firebase-adminsdk*.json' --exclude='*service-account*.json' --exclude='*serviceAccount*.json' --exclude='*credentials*.json' --exclude='*.db' --exclude='*.sqlite*' --exclude='*.rdb' --exclude='*.wav' --exclude='*.mp3' --exclude='secrets' --exclude='*.archive' --exclude=data --exclude=cdr --exclude='failed_*' --exclude=recordings --exclude=voicemail --exclude=transcripts
     --max-size=${MAXMB}m)
cp_tree() { [ -e "$1" ] && mkdir -p "$ROOT$(dirname "$1")" && rsync -a --delete "${EXC[@]}" "$@" "$1" "$ROOT$(dirname "$1")/" 2>>"$LOG"; }

# voice
cp_tree /etc/kamailio
cp_tree /etc/freeswitch --exclude=sounds --exclude=tls --exclude=db --exclude=log --exclude=recordings --exclude=storage
[ -d /etc/freeswitch/sounds ] && find /etc/freeswitch/sounds -type f -printf '%P %s\n' | sort > "$ROOT/etc/freeswitch/SOUNDS-LIST.txt"
cp_tree /opt/freeswitch-mods
# services and jobs in /opt (code only)
for d in /opt/*; do case "$(basename "$d")" in mcm-repos|call-recordings|call-json-cdr|containerd|digitalocean|__pycache__) continue;; esac; cp_tree "$d"; done
# live API code
for d in /var/www/prod/*/; do cp_tree "${d%/}"; done
# system
mkdir -p "$ROOT/etc/systemd/system"
find /etc/systemd/system -maxdepth 1 -type f \( -name '*.service' -o -name '*.timer' -o -name '*.path' -o -name '*.socket' \) -exec cp -p {} "$ROOT/etc/systemd/system/" \;
cp_tree /etc/nginx --exclude=ssl
cp_tree /etc/cron.d; cp_tree /etc/iptables; cp_tree /etc/fail2ban/jail.d; cp_tree /etc/fail2ban/filter.d; cp_tree /etc/fail2ban/jail.local
cp_tree /etc/prosody; cp_tree /etc/jitsi; cp_tree /etc/turnserver.conf; cp_tree /etc/redis/redis.conf; cp_tree /etc/mongod.conf; cp_tree /etc/mysql/mysql.conf.d
[ -d /etc/letsencrypt/renewal ] && cp_tree /etc/letsencrypt/renewal
mkdir -p "$ROOT/usr/local/sbin"; find /usr/local/sbin -maxdepth 1 -type f -size -1024k ! -name "*.bak*" -exec cp -p {} "$ROOT/usr/local/sbin/" \;
mkdir -p "$ROOT/root-scripts"; find /root -maxdepth 1 -type f \( -name '*.sh' -o -name '*.py' -o -name '*.js' \) -size -1024k -exec cp -p {} "$ROOT/root-scripts/" \;
# built web apps served from this server (current build only)
for w in /var/www/admin-unified /var/www/web-portal /var/www/html; do [ -d "$w/dist" ] && cp_tree "$w/dist" || { [ -d "$w" ] && [ "$w" = /var/www/html ] && cp_tree "$w"; }; done
# git-backed service run from mcm-repos (also pushed by mcm-code-backup.sh)
cp_tree /opt/mcm-repos/unified3-ai-service
# LiveKit (keys are blanked below), VPC peering, notes
cp_tree /etc/livekit; cp_tree /var/lib/cloud/scripts
for h in /home/*/README*; do [ -f "$h" ] && cp_tree "$h"; done

# generated inventories (no secrets)
M="$ROOT/_inventory"; mkdir -p "$M"
crontab -l > "$M/root-crontab.txt" 2>/dev/null || true
pm2 jlist 2>/dev/null | python3 -c '
import json,sys
out=[{k:p.get("pm2_env",{}).get(k) for k in ("name","pm_exec_path","pm_cwd","args","exec_mode","instances","interpreter","node_args")} for p in json.load(sys.stdin)]
print(json.dumps(out,indent=1))' > "$M/pm2-processes.json" 2>/dev/null || true
for c in $(docker ps --format '{{.Names}}' 2>/dev/null); do
  docker inspect "$c" | python3 -c '
import json,sys
d=json.load(sys.stdin)[0]; c=d["Config"]; h=d["HostConfig"]
print(json.dumps({"name":d["Name"].strip("/"),"image":c["Image"],"image_id":d["Image"],"env_keys":[e.split("=",1)[0] for e in (c.get("Env") or [])],
 "cmd":c.get("Cmd"),"entrypoint":c.get("Entrypoint"),"network_mode":h.get("NetworkMode"),"restart":h.get("RestartPolicy"),"privileged":h.get("Privileged"),
 "cap_add":h.get("CapAdd"),"mounts":[{"src":m["Source"],"dst":m["Destination"],"rw":m["RW"]} for m in d["Mounts"]],"ports":h.get("PortBindings")},indent=1))' > "$M/docker-$c.json"
done
[ -f "$M/docker-mcm-freeswitch.json" ] && python3 - "$M/docker-mcm-freeswitch.json" "$M/docker-compose.freeswitch.yml" <<'PY'
import json,sys
d=json.load(open(sys.argv[1]))
vols="\n".join('      - %s:%s%s' % (m["src"],m["dst"],"" if m["rw"] else ":ro") for m in d["mounts"])
open(sys.argv[2],"w").write("""# Recreates the FreeSWITCH container exactly as it runs today (generated from docker inspect).
# Before use: copy /opt/freeswitch-mods into the image or mount it (mod_audio_stream).
services:
  %s:
    image: %s   # image id at snapshot time: %s
    container_name: %s
    network_mode: %s
    restart: %s
    volumes:
%s
""" % (d["name"],d["image"],d["image_id"],d["name"],d["network_mode"],(d["restart"] or {}).get("Name") or "unless-stopped",vols))
PY
{ for f in $(find /var/www/prod /opt /etc/livekit -maxdepth 2 \( -name '.env' -o -name '*.env' \) -type f ! -name '*.bak*' 2>/dev/null | grep -v mcm-repos); do echo "## $f"; grep -oE '^[A-Za-z_][A-Za-z0-9_]*=' "$f" | tr -d '=' ; done; } > "$M/env-key-names.txt"
dpkg-query -W -f='${Package} ${Version}\n' > "$M/packages.txt" 2>/dev/null
# Kamailio's own database (carrier IP allow-list: address + trusted tables) as text
[ -f /etc/kamailio/kamailio.db ] && python3 -c "import sqlite3,sys;c=sqlite3.connect('file:/etc/kamailio/kamailio.db?mode=ro',uri=True);print('\n'.join(c.iterdump()))" > "$M/kamailio.db.sql" 2>>"$LOG"
# third-party binaries: versions only (reinstall from their releases)
{ for b in /usr/local/bin/*; do [ -f "$b" ] || continue; case "$(basename "$b")" in gitleaks) v=$($b version);; livekit-server) v=$($b --version 2>&1|head -1);; nats-server) v=$($b --version 2>&1);; lk|livekit-cli) v=$($b --version 2>&1|head -1);; *) v="";; esac; echo "$b $(sha256sum "$b"|cut -c1-16) $v"; done; } > "$M/usr-local-bin.txt" 2>/dev/null
for i in $(docker images --format '{{.Repository}}:{{.Tag}}' 2>/dev/null); do echo "$i $(docker image inspect --format '{{index .RepoDigests 0}}' $i 2>/dev/null)"; done > "$M/docker-images.txt"
{ kamailio -v 2>/dev/null | head -1; docker exec mcm-freeswitch fs_cli -x version 2>/dev/null; node -v; python3 -V; nginx -v 2>&1; } > "$M/versions.txt"
uname -a > "$M/uname.txt"; ss -lntup 2>/dev/null | awk '{print $1,$5,$7}' | sed -E 's/pid=[0-9]+,//g' > "$M/listening-ports.txt"
cat > "$ROOT/README.md" <<EOF
# $HOST — nightly settings + code snapshot
Taken by /usr/local/sbin/mcm-live-snapshot.sh. Paths mirror the server (etc/, opt/, var/www/prod/ …).
NOT here (by design): .env values, TLS keys, databases, recordings, sound files, node_modules, logs.
Secrets: see _inventory/env-key-names.txt for which keys each service needs; values are in the encrypted secrets backup.
Databases: nightly dumps by /usr/local/sbin/mcm-db-backup.sh (copied to 215).
EOF

# redact: every known secret value from all .env files, plus password-like settings in text configs
python3 - "$ROOT" <<'PY' 2>>"$LOG"
import os,re,sys,glob
root=sys.argv[1]; vals=set()
for f in glob.glob('/var/www/prod/*/.env')+glob.glob('/opt/*/.env')+glob.glob('/opt/*/*/.env')+glob.glob('/opt/*.env')+glob.glob('/etc/livekit/*.env'):
    for line in open(f,errors='ignore'):
        m=re.match(r'\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$',line)
        if m:
            v=m.group(2).strip().strip('"').strip("'")
            if len(v)>=8 and not re.fullmatch(r'(true|false|\d+|https?://[^@]*|/[\w./-]*|[\w.-]+\.(com|net|io|in|org))',v,re.I): vals.add(v)
vals=sorted(vals,key=len,reverse=True)
KEY=r'(pass(word|wd)?|secret|token|api[_-]?key|apikey|private[_-]?key|auth[_-]?key|client[_-]?secret|access[_-]?key|credential|esl[_-]?password|ha1)'
pats=[(re.compile(r'(name\s*=\s*"[^"]*%s[^"]*"\s+value\s*=\s*")[^"]*(")'%KEY,re.I),r'\1REDACTED\3'),
      (re.compile(r'(\b[\w.-]*%s[\w.-]*\s*[:=]\s*["\']?)([^"\'\s,;]{6,})'%KEY,re.I),r'\1REDACTED'),
      (re.compile(r'(Bearer\s+)[A-Za-z0-9._~+/=-]{12,}'),r'\1REDACTED'),(re.compile(r'(Basic\s+)[A-Za-z0-9+/=]{12,}'),r'\1REDACTED'),
      (re.compile(r'(mongodb(\+srv)?://[^:/\s]+:)[^@\s]+@'),r'\1REDACTED@'),(re.compile(r'(mysql://[^:/\s]+:)[^@\s]+@'),r'\1REDACTED@'),
      (re.compile(r'(amqps?://[^:/\s]+:)[^@\s]+@'),r'\1REDACTED@'),(re.compile(r'(redis://[^:/\s]*:)[^@\s]+@'),r'\1REDACTED@')]
for yml in glob.glob('/etc/livekit/*.yaml'):
    blk=False
    for line in open(yml,errors='ignore'):
        if re.match(r'^\w',line): blk=line.startswith('keys:')
        m=re.match(r'\s*([A-Za-z0-9_]+)\s*:\s*["\']?([A-Za-z0-9+/=_-]{16,})',line) if blk else re.match(r'\s*(api_key|api_secret|secret|password|key)\s*:\s*["\']?([^"\'\s]{8,})',line)
        if m: vals.append(m.group(2)); vals.append(m.group(1)) if blk and len(m.group(1))>=10 else None
vals=sorted(set(vals),key=len,reverse=True)
n=0
for dp,dn,fn in os.walk(root):
    for x in fn:
        p=os.path.join(dp,x)
        try:
            b=open(p,'rb').read()
            if b'\0' in b[:4096]: continue
            t=b.decode('utf-8'); o=t
        except Exception: continue
        for v in vals:
            if v in t: t=t.replace(v,'REDACTED')
        for rx,rep in pats: t=rx.sub(rep,t)
        if t!=o: open(p,'w').write(t); n+=1
print("redacted files:",n,"known secret values:",len(vals))
PY

# second gate: no secret value from any .env may appear anywhere (addresses, hostnames and IDs are allowed)
python3 - "$ROOT" <<'PY' >>"$LOG" 2>&1 || { say "FAILED secret-value check (see log)"; exit 2; }
import os,re,sys,glob
root=sys.argv[1]; vals={}
for yml in glob.glob('/etc/livekit/*.yaml'):
    blk=False
    for line in open(yml,errors='ignore'):
        if re.match(r'^\w',line): blk=line.startswith('keys:')
        m=re.match(r'\s*([A-Za-z0-9_]+)\s*:\s*["\']?([A-Za-z0-9+/=_-]{16,})',line) if blk else None
        if m: vals[m.group(2)]='livekit key'
for f in glob.glob('/var/www/prod/*/.env')+glob.glob('/opt/*/.env')+glob.glob('/opt/*/*/.env')+glob.glob('/opt/*.env')+glob.glob('/etc/livekit/*.env'):
    for line in open(f,errors='ignore'):
        m=re.match(r'\s*([A-Za-z_]\w*)\s*=\s*(.*)$',line)
        if not m: continue
        k,v=m.group(1),m.group(2).strip().strip('"').strip("'")
        if len(v)<8 or (re.fullmatch(r'[A-Za-z_-]+',v) and len(v)<20) or v.startswith(('http://','https://','/')) or re.fullmatch(r'[\w.-]+\.[a-z]{2,}(:\d+)?',v) or re.fullmatch(r'[\d.:]+',v) \
           or re.fullmatch(r'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}',v) or re.search(r'(URL|HOST|ADDR|PORT|DOMAIN|CLIENT_ID|NAME|REGION|BUCKET|PATH|MODE|ENV)$',k): continue
        vals[v]=k
bad=0
for dp,dn,fn in os.walk(root):
    for x in fn:
        p=os.path.join(dp,x)
        try: t=open(p,'rb').read()
        except Exception: continue
        for v,k in vals.items():
            if v.encode() in t: print('secret value of',k,'found in',p.replace(root,'')); bad+=1
print('secret-value check:',len(vals),'values,',bad,'hits'); sys.exit(1 if bad else 0)
PY
# size guard
big=$(find "$ROOT" -type f -size +${MAXMB}M | head -5); [ -n "$big" ] && { say "FAILED files over ${MAXMB} MB: $big"; exit 1; }
# secret scan: nothing is pushed unless this passes
if ! gitleaks dir "$ROOT" -c /etc/mcm-live-snapshot/gitleaks.toml --redact --no-banner --exit-code 1 -r "$WORK/gitleaks-report.json" >>"$LOG" 2>&1; then
  say "FAILED secret scan: $(python3 -c "import json;r=json.load(open('$WORK/gitleaks-report.json'));print(len(r),'findings:',sorted({(x['RuleID'],x['File'].replace('$ROOT/','')) for x in r})[:12])")"
  exit 2
fi
git add -A
if git diff --cached --quiet; then say "done: no changes"; exit 0; fi
files=$(git diff --cached --name-only | wc -l); size=$(du -sh "$ROOT" | cut -f1)
[ $DRY = 1 ] && { say "dry-run OK: $files files changed, snapshot $size; not committed"; git reset -q; exit 0; }
git commit -q -m "Snapshot $HOST $(date -u +%F): $files files changed" && \
git push -q origin "$BRANCH" 2>>"$LOG" && say "done: pushed $files changed files, snapshot $size, commit $(git rev-parse --short HEAD) status=OK" || { say "FAILED push"; exit 3; }
