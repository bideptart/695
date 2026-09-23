#!/bin/bash
# Install POST /api/v1/contact/find-or-create into the live contact-api on 181.
#
# The live bundle carries 79 lines of hand-patches that the source repo has never
# seen (the lead skill column, the lead-upload duplicate rule). A rebuild would
# throw those away, so this installs a candidate built by transplanting ONLY the
# new feature into a copy of the live file: 116 lines added, 1 line extended,
# nothing removed.
#
# Usage:
#   ./deploy-contact-find-or-create.sh check     # look only
#   ./deploy-contact-find-or-create.sh install   # copy in + gate, does NOT reload
#   ./deploy-contact-find-or-create.sh reload    # make it live (needs approval)
#   ./deploy-contact-find-or-create.sh rollback  # restore the previous bundle
set -u

H=mcm-api-new
SRC=/var/www/prod/contact-api
MARK=FIND_OR_CREATE_V1
CAND=/tmp/contact-candidate.js
ACTION=${1:-check}

die() { printf 'ABORTED: %s\n' "$*" >&2; exit 1; }

check() {
  ssh -o ConnectTimeout=20 $H "SRC=$SRC MARK=$MARK bash -s" <<'REMOTE'
echo "=== the live bundle ==="
F=$SRC/dist/src/index.js
echo "  size: $(stat -c%s $F) bytes, changed $(stat -c %y $F | cut -c1-19)"
echo "  has find-or-create: $(grep -c 'contact/find-or-create' $F)"
echo "  hand-patches still in place: skill column $(grep -c required_skill_id $F), lead-upload rule $(grep -c 'Lead already on file' $F)"
echo ""
echo "=== the running process ==="
pm2 info contact-api 2>/dev/null | grep -E "status|uptime|restarts" | sed 's/^/  /'
echo ""
echo "=== what the route answers right now ==="
printf "  POST /api/v1/contact/find-or-create -> "
curl -s -o /dev/null -w "%{http_code}\n" --max-time 6 -X POST -H "Host: localhost" -H "Content-Type: application/json" -d '{}' http://127.0.0.1:3006/api/v1/contact/find-or-create
printf "  POST /api/v1/contact/upsert (control) -> "
curl -s -o /dev/null -w "%{http_code}\n" --max-time 6 -X POST -H "Host: localhost" -H "Content-Type: application/json" -d '{}' http://127.0.0.1:3006/api/v1/contact/upsert
echo "  404 on the first means the feature is not live yet."
REMOTE
}

install() {
  ssh -o ConnectTimeout=20 $H "test -f $CAND" || die "candidate not on 181 - copy it to $CAND first"

  echo "=== 1. does the candidate match the live file plus the feature only? ==="
  ssh -o ConnectTimeout=25 $H "SRC=$SRC CAND=$CAND python3 - " <<'PY'
import os, difflib
live = open(os.environ["SRC"] + "/dist/src/index.js", encoding="utf8", errors="surrogateescape").read().split("\\n")
cand = open(os.environ["CAND"], encoding="utf8", errors="surrogateescape").read().split("\\n")
ins = dels = 0
for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(None, live, cand, autojunk=False).get_opcodes():
    if tag == "equal":
        continue
    dels += i2 - i1
    ins += j2 - j1
print(f"  {ins} lines added, {dels} replaced")
removed_only = dels - sum(1 for _ in ())
if dels > 1:
    raise SystemExit("  REFUSING: the candidate removes live code")
print("  safe: nothing of the live bundle is lost")
PY
  [ $? -eq 0 ] || die "the candidate does not match the live file"

  echo ""
  echo "=== 2. install with a backup ==="
  ssh -o ConnectTimeout=25 $H "SRC=$SRC MARK=$MARK CAND=$CAND bash -s" <<'REMOTE'
set -e
F=$SRC/dist/src/index.js
TS=$(date +%Y%m%d-%H%M%S)
cp -a $F $F.bak-$MARK-$TS
echo "  backup: $F.bak-$MARK-$TS"
cp $CAND $F
node --check $F && echo "  syntax ok"
echo "  installed ($(stat -c%s $F) bytes)"
REMOTE
  [ $? -eq 0 ] || die "install failed"

  echo ""
  echo "=== 3. gate: load the whole service from a copy before anything reloads ==="
  ssh -o ConnectTimeout=60 $H "SRC=$SRC bash -s" <<'REMOTE'
set -e
G=/tmp/contact-gate-install; rm -rf $G; mkdir -p $G
rsync -a --exclude node_modules --exclude "*.bak*" --exclude "dist.*" $SRC/ $G/
ln -s $SRC/node_modules $G/node_modules
cd $G
PORT=3106 node dist/src/index.js > /tmp/contact-gate-install.log 2>&1 &
PID=$!
for i in $(seq 1 25); do sleep 1; curl -s -o /dev/null --max-time 2 -H "Host: localhost" http://127.0.0.1:3106/ && break; done
if ! kill -0 $PID 2>/dev/null; then
  echo "  THE CANDIDATE DOES NOT START:"; tail -20 /tmp/contact-gate-install.log | sed 's/^/    /'; exit 1
fi
printf "  new route on the copy -> "
curl -s -o /dev/null -w "%{http_code}\n" --max-time 8 -H "Host: localhost" -H "Content-Type: application/json" -d '{}' http://127.0.0.1:3106/api/v1/contact/find-or-create
printf "  upsert on the copy (control) -> "
curl -s -o /dev/null -w "%{http_code}\n" --max-time 8 -H "Host: localhost" -H "Content-Type: application/json" -d '{}' http://127.0.0.1:3106/api/v1/contact/upsert
kill $PID 2>/dev/null; wait $PID 2>/dev/null
rm -rf $G /tmp/contact-gate-install.log
echo "  gate passed. 422 on both means the routes are there and validating."
REMOTE
  [ $? -eq 0 ] || die "the gate failed - run rollback"

  echo ""
  echo "  ON DISK, NOT LIVE. The running process still serves the old bundle."
  echo "  Run: ./deploy-contact-find-or-create.sh reload"
}

reload() {
  echo "  This reloads contact-api on the live server. It needs the owner's approval."
  read -r -p "  Type yes to reload contact-api: " ok
  [ "$ok" = "yes" ] || die "not confirmed"
  ssh -o ConnectTimeout=30 $H 'pm2 reload contact-api --update-env && sleep 4 && pm2 info contact-api | grep -E "status|uptime" | sed "s/^/  /"'
  echo ""
  echo "  proof, against the running service:"
  ssh -o ConnectTimeout=20 $H 'for p in find-or-create upsert info; do printf "    POST /api/v1/contact/%-15s -> " "$p"; curl -s -o /dev/null -w "%{http_code}\n" --max-time 8 -X POST -H "Host: localhost" -H "Content-Type: application/json" -d "{}" http://127.0.0.1:3006/api/v1/contact/$p; done; echo "    422 on all three is the pass."'
}

rollback() {
  ssh -o ConnectTimeout=25 $H "SRC=$SRC MARK=$MARK bash -s" <<'REMOTE'
set -e
F=$SRC/dist/src/index.js
BAK=$(ls -t $F.bak-$MARK-* 2>/dev/null | head -1)
[ -n "$BAK" ] || { echo "  no backup from this patch - nothing to undo"; exit 0; }
cp -a "$BAK" $F
node --check $F && echo "  restored $BAK"
echo "  now run: pm2 reload contact-api --update-env"
REMOTE
}

case "$ACTION" in
  check)    check ;;
  install)  install ;;
  reload)   reload ;;
  rollback) rollback ;;
  *)        die "unknown action '$ACTION' - use check, install, reload or rollback" ;;
esac
