#!/usr/bin/env bash
#
# MCM_INBOUND_CAMPAIGN_STRATEGY_V1 (21 Oct 2026) - a customer who rings IN to
# a campaign follows the queue's own ring strategy (Ring All rings every free
# agent who joined the campaign at once) instead of one agent at a time.
#
# The owner's report (21 Oct 2026 07:41 UTC, tenant 1788355756574, Inbound
# campaign "Test Inbound 2" 6ad5ad43aef992403f3fe574, queue
# 6ad5ad43aef992403f3fe569, type CAMPAIGN, ring strategy set to Ring All):
# a lead rang the campaign number and only ONE agent's phone rang.
#
# What the logs show:
#   FreeSWITCH  07:41:20 caller a246f24d... tagged X-CampaignInbound=1,
#               X-CampaignType=INBOUND, X-CampaignRoute=NUMBER (dialplan,
#               MCM_INBOUND_CAMPAIGN_V1); callcenter-queue.lua asks
#               GET .../queues/6ad5ad43.../agents?strategy=ring-all&call_uuid=a246f24d...
#               answer: 1 agent (8706), rings_together=false,
#               "Ringing ext 8706, one at a time." (on_duty 2)
#   queue svc   07:41:20 "campaign delivery" dialler=false target=""
#               offered=8706 mark=MCM_CAMPAIGN_TARGETED_V1
#
# Cause: queue_agent_service.py campaign_targeted() (MCM_CAMPAIGN_TARGETED_V1,
# ~line 2854) replaces the decision for EVERY caller of a CAMPAIGN queue with
# campaign_pick() (~line 2800), which returns one agent and forces
# rings_together=False. Right for a lead the dialler placed for an agent;
# wrong for a customer who rings in.
#
# The fix (queue-agent-service only; details in
# inbound-campaign-strategy/patch_queue_inbound_strategy.py):
#   - a caller with no dialler behind it (no hold, not PROGRESSIVE/PREDICTIVE)
#     whose channel carries sip_h_X-CampaignInbound=1 (read once over the event
#     socket) keeps the queue's own decision: ring-all -> everybody free at
#     once; other strategies -> their order, one at a time, tried passed over;
#   - narrowed by: the campaign's join list (campaign_event_logs; unreadable ->
#     the queue's Available status decides; INBOUND_CAMPAIGN_JOIN_LIST=0 in the
#     pm2 env turns the join-list rule off), nobody with a dialled lead of their
#     own in flight, nobody another campaign caller is being kept for;
#   - the priority check claims for such a caller everybody it would ring.
#   Dialler-placed leads and every other queue are unchanged.
#
# The switch side needs no change: callcenter-queue.lua chooses
# bridge_all_agents() from the queue's ring strategy (ring-all) and joins every
# agent's legs (cc_agent_leg.lua MCM_BROWSER_LEGS_V2, comma-joined per agent)
# with "," into ONE bridge, so every returned agent rings at once. A customer
# ringing in is not a "campaign_caller" there (X-ForwardType QUEUE), so
# MCM_INBOUND_DELIVERY_V2's retry rounds apply as for any queue caller; on
# ring-all nothing is written as "tried", so a round re-offers the free group,
# exactly as an ordinary ring-all queue does.
#
# Usage, as root:
#   bash server/services-104/apply-inbound-campaign-strategy.sh               # dry run (tests + checks + probe)
#   bash server/services-104/apply-inbound-campaign-strategy.sh --apply       # patch + restart + health check
#   bash server/services-104/apply-inbound-campaign-strategy.sh --rollback    # take it out again
#   add --force to --apply / --rollback to restart while a queue caller waits.
#
# What a restart of queue-agent-service costs (a few seconds):
#   in-memory only, all rebuilt from scratch: per-call memory (when each
#   waiting caller joined -> their wait, tier widening, position; whose phone
#   was already rung for them = "tried"; the dialler link of each campaign
#   caller), who is being offered right now (ringing state), the measured pace,
#   priority claims, the join-list and roster caches. A caller waiting at that
#   moment is treated as new: may be offered again to somebody who just did
#   not answer, wait estimate restarts, and a dialled lead whose hold has
#   lapsed loses its target. While the process is down the switch's lookups
#   come back empty (the caller hears hold music and the lua asks again) and
#   agent state reports are dropped. Callbacks live in the database and are
#   kept. --apply / --rollback therefore REFUSE while any queue caller is
#   waiting (or the switch cannot be asked) unless --force.
#
# Rollback order: this kit sits on MCM_CAMPAIGN_TARGETED_V1's code. Roll this
# back FIRST, then apply-campaign-targeted.sh --rollback if wanted.
# install-phone-bundle.sh copies its own queue_agent_service.py over the live
# one and removes this patch: run --apply again afterwards.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
KIT="$HERE/inbound-campaign-strategy"
MARK=MCM_INBOUND_CAMPAIGN_STRATEGY_V1
STAMP=$(date -u +%Y%m%d-%H%M%S)

QAS=/opt/queue-agent-service/queue_agent_service.py
QAS_URL=http://127.0.0.1:9006
APP=queue-agent-service
FS_CT=mcm-freeswitch
FS_FUNCS=/etc/freeswitch/scripts/functions.lua
SMOKE_QUEUE=mcm-inbound-strategy-smoke

MODE=""; FORCE=0
for a in "$@"; do
  case "$a" in
    --apply|--rollback) MODE="$a" ;;
    --force) FORCE=1 ;;
    *) echo "Usage: $0 [--apply|--rollback] [--force]" >&2; exit 2 ;;
  esac
done
[ "$(id -u)" = 0 ] || { echo "Run as root." >&2; exit 1; }

pm2_field() { # name field
  pm2 jlist | python3 -c "import json,sys
for p in json.load(sys.stdin):
    if p['name']=='$1':
        e=p['pm2_env']; print({'status':e.get('status'),'restarts':e.get('restart_time'),'err':e.get('pm_err_log_path','')}['$2']); break
else: print('missing')"
}
log_size() { [ -n "$1" ] && [ -f "$1" ] && stat -c %s "$1" || echo 0; }
new_lines() { [ -n "$1" ] && [ -f "$1" ] && tail -c +"$(( $2 + 1 ))" "$1" 2>/dev/null || true; }
# A KeyboardInterrupt traceback is the OLD process stopping cleanly (15 Oct lesson).
real_errors() { new_lines "$1" "$2" | grep -E "[A-Za-z_.]+(Error|Exception)(:|$)" | grep -vq "KeyboardInterrupt"; }
markers() { grep -oE "MCM_[A-Z_]+_V[0-9]+" "$1" 2>/dev/null | sort -u; }

restart_ok() { # NAME SECONDS: restart, wait, require online with no further restart
  local name=$1 wait=$2 before after
  pm2 restart "$name" >/dev/null
  sleep 2
  before=$(pm2_field "$name" restarts)
  sleep "$wait"
  after=$(pm2_field "$name" restarts)
  STATUS=$(pm2_field "$name" status)
  echo "   $name: $STATUS (restarts $before -> $after)"
  [ "$STATUS" = online ] && [ "$before" = "$after" ]
}

# The bearer token the switch itself sends (functions.lua curl()), read live,
# never written into this kit.
switch_token() {
  docker exec "$FS_CT" grep -oE "Authorization: Bearer [A-Za-z0-9+/=._-]+" "$FS_FUNCS" 2>/dev/null | head -1 | awk '{print $3}'
}

# "WAITING BRIDGED" queue callers on the switch right now, or "unknown".
queue_calls() {
  local json
  json=$(docker exec "$FS_CT" fs_cli -x 'show channels as json' 2>/dev/null) || { echo unknown; return; }
  FS_CT="$FS_CT" python3 -c '
import json, os, subprocess, sys
try:
    rows = json.loads(sys.stdin.read() or "{}").get("rows") or []
except Exception:
    print("unknown"); sys.exit(0)
def var(u, n):
    try:
        out = subprocess.run(["docker", "exec", os.environ["FS_CT"], "fs_cli", "-x", "uuid_getvar %s %s" % (u, n)],
                             capture_output=True, text=True, timeout=5).stdout.strip()
    except Exception:
        return None
    return "" if out in ("_undef_",) or out.startswith("-ERR") else out
waiting = bridged = 0
for r in rows:
    u = str(r.get("uuid") or "")
    if not u:
        continue
    q = var(u, "cc_queue_call")
    if q is None:
        print("unknown"); sys.exit(0)
    if q != "true":
        continue
    if var(u, "cc_agent_bridged") == "true":
        bridged += 1
    else:
        waiting += 1
print("%d %d" % (waiting, bridged))
' <<<"$json"
}

guard_calls() { # VERB
  local got waiting bridged
  got=$(queue_calls)
  if [ "$got" = unknown ]; then
    if [ $FORCE = 1 ]; then echo "   could not read the switch's calls; --force given, going ahead"; return 0; fi
    echo "   could not read the switch's calls - refusing to $1 (add --force if you are sure no queue caller waits)"; return 1
  fi
  waiting=${got% *}; bridged=${got#* }
  echo "   queue callers now: $waiting waiting, $bridged connected to an agent"
  if [ "$waiting" -gt 0 ]; then
    if [ $FORCE = 1 ]; then echo "   --force given: going ahead with $waiting caller(s) waiting (they lose their tried/offered memory)"; return 0; fi
    echo "   refusing to $1 while $waiting queue caller(s) wait: the restart forgets who was already rung for them. Re-run when idle, or add --force."
    return 1
  fi
}

check_live() {
  local token body code
  curl -fsS -m 3 "$QAS_URL/health" >/dev/null || { echo "   health check failed"; return 1; }
  token=$(switch_token)
  [ -n "$token" ] || echo "   note: switch token not found in $FS_CT:$FS_FUNCS - asking without it"
  # The lookup the switch makes, for a queue that does not exist: the patched
  # request path runs end to end and nothing is written (no agents, no offer).
  body=$(curl -sS -m 5 -w '\n%{http_code}' ${token:+-H "Authorization: Bearer $token"} \
    "$QAS_URL/api/callcenter/queues/$SMOKE_QUEUE/agents?strategy=ring-all&call_uuid=00000000-0000-0000-0000-000000000000&call_timeout=45" || true)
  code=$(echo "$body" | tail -1); body=$(echo "$body" | sed '$d')
  if [ "$code" != 200 ] || ! echo "$body" | grep -q '"agents"'; then
    echo "   GET .../agents answered HTTP $code: $(echo "$body" | head -c 200)"; return 1
  fi
  echo "   GET .../queues/$SMOKE_QUEUE/agents answers (HTTP 200, authorised as the switch)"
}

newest_backup_without_mark() {
  local f
  for f in $(ls -t "$QAS".bak-inbound-strategy-2* 2>/dev/null); do
    grep -q "$MARK" "$f" || { echo "$f"; return 0; }
  done
  return 1
}

# atomic_install SRC: same-directory temp file + rename, keeping owner/mode.
atomic_install() {
  local src=$1 tmp="$QAS.new-$STAMP"
  cp -p "$QAS" "$tmp"
  cat "$src" > "$tmp"
  # compiled to a throwaway .pyc, so no stray cache file lands next to the service
  python3 -c 'import os, py_compile, sys, tempfile; py_compile.compile(sys.argv[1], cfile=os.path.join(tempfile.mkdtemp(), "c.pyc"), doraise=True)' "$tmp" \
    || { rm -f "$tmp"; echo "   $src does not compile - nothing changed"; return 1; }
  mv -f "$tmp" "$QAS"
}

run_tests() {
  echo "== tests (patched copies only; nothing live is touched)"
  local tlog=/tmp/mcm-inbound-strategy-tests-$STAMP.log
  if python3 -m unittest "$KIT/test/test_queue_inbound_strategy.py" >"$tlog" 2>&1; then
    echo "   pass ($(grep -oE 'Ran [0-9]+ tests' "$tlog" | head -1)$(grep -oE 'skipped=[0-9]+' "$tlog" | head -1 | sed 's/^/, /'))"
    rm -f "$tlog"
  else
    echo "   FAILED - nothing changed. See $tlog"; return 1
  fi
}

# ── rollback ───────────────────────────────────────────────────────────────
if [ "$MODE" = "--rollback" ]; then
  echo "== rollback: $QAS"
  if ! grep -q "$MARK" "$QAS"; then echo "   not patched - nothing to do"; exit 0; fi
  guard_calls "roll back" || exit 1
  tmp=$(mktemp -d); cp -p "$QAS" "$tmp/q.py"
  cp -p "$QAS" "$QAS.bak-inbound-strategy-before-rollback-$STAMP"
  if python3 "$KIT/patch_queue_inbound_strategy.py" "$tmp/q.py" --revert >/dev/null; then
    atomic_install "$tmp/q.py"
    echo "   took the 3 edits out (current file kept as $QAS.bak-inbound-strategy-before-rollback-$STAMP)"
  else
    b=$(newest_backup_without_mark) || { echo "   no backup without $MARK - nothing changed"; rm -rf "$tmp"; exit 1; }
    later=$(comm -23 <(markers "$QAS") <(markers "$b") | grep -v "^$MARK\$" || true)
    if [ -n "$later" ]; then
      echo "   STOPPING: restoring $b would also drop:"; echo "$later" | sed 's/^/     /'
      echo "   roll those back first. Nothing changed."; rm -rf "$tmp"; exit 1
    fi
    atomic_install "$b"; echo "   restored $b"
  fi
  rm -rf "$tmp"
  restart_ok "$APP" 4 && check_live && { echo; echo "$MARK rolled back."; exit 0; }
  echo "   rollback restart/health failed - see pm2 logs $APP"; exit 1
fi

# ── dry run / apply ────────────────────────────────────────────────────────
run_tests || exit 1

echo "== checks against the live file (read only)"
if grep -q "$MARK" "$QAS"; then
  echo "   already patched"
else
  python3 "$KIT/patch_queue_inbound_strategy.py" "$QAS" --check | sed 's/^/   /'
fi
echo "   patches on it now: $(markers "$QAS" | tr '\n' ' ')"
echo "   pm2 $APP: $(pm2_field "$APP" status), restarts $(pm2_field "$APP" restarts)"
curl -fsS -m 3 "$QAS_URL/health" >/dev/null && echo "   $QAS_URL/health ok" || echo "   $QAS_URL/health NOT answering"
[ -n "$(switch_token)" ] && echo "   switch token found (used for the health check)" || echo "   switch token NOT found in $FS_CT:$FS_FUNCS"

echo "== who a ringing-in customer would be offered (read only)"
python3 "$KIT/live_probe.py" /opt/queue-agent-service/.env 2>/dev/null || true
echo "   (an agent must be Available on the queue AND have pressed Join on the campaign;"
echo "    INBOUND_CAMPAIGN_JOIN_LIST=0 in the pm2 env of $APP drops the join-list rule)"

echo "== queue callers on the switch (read only)"
got=$(queue_calls); [ "$got" = unknown ] && echo "   could not read" || echo "   ${got% *} waiting, ${got#* } connected"

if [ "$MODE" != "--apply" ]; then
  echo
  echo "Dry run - nothing changed. Re-run with --apply (refuses while a queue caller waits unless --force)."
  exit 0
fi

echo "== apply: $QAS"
if grep -q "$MARK" "$QAS"; then echo "   already patched"; check_live || true; exit 0; fi
guard_calls "restart $APP" || exit 1
BACKUP="$QAS.bak-inbound-strategy-$STAMP"
cp -p "$QAS" "$BACKUP"; echo "   backup: $BACKUP"
tmp=$(mktemp -d); cp -p "$QAS" "$tmp/q.py"
python3 "$KIT/patch_queue_inbound_strategy.py" "$tmp/q.py" --apply | sed 's/^/   /'
grep -q "$MARK" "$tmp/q.py" || { echo "   the patcher did not patch the copy - nothing changed"; rm -rf "$tmp"; exit 1; }
atomic_install "$tmp/q.py"; rm -rf "$tmp"
err=$(pm2_field "$APP" err); size=$(log_size "$err")
if restart_ok "$APP" 4 && check_live && ! real_errors "$err" "$size"; then
  echo
  echo "Done. Watch it work (ring the campaign number with two joined agents free):"
  echo "  pm2 logs $APP --lines 0 | grep -E '$MARK|campaign delivery'"
  echo "    expect inbound=true rings_together=true offered=<both agents>"
  echo "  docker exec $FS_CT grep 'Ring all agents' /var/log/freeswitch/freeswitch.log | tail -1"
  echo "    expect one bridge with every agent's legs, comma-joined"
  echo "Undo: bash $0 --rollback"
  exit 0
fi
echo "   apply failed - restoring $BACKUP"; new_lines "$err" "$size" | tail -5 | sed 's/^/     /'
atomic_install "$BACKUP"; restart_ok "$APP" 3 || true
check_live || true
exit 1
