#!/usr/bin/env bash
#
# MCM_MONITOR_RESTORE_V1 (19 Oct 2026) - supervisor Listen / Whisper / Barge
# (Join) / Takeover on live calls, put back into the LIVE esl-manager.
#
# Why: the portal emits socket event "call-monitor"; socket-api stamps the
# tenant + supervisor from the verified token and asks NATS "callcenter.monitor"
# (10 s). esl-manager answered that until the 11 Sep rebuild from
# /opt/esl-manager/src, which never had MonitorController - since then nobody
# answers, so every Listen ends in "call manager did not answer". Whisper and
# Join were never live.
#
# Two parts:
#   esl     /opt/esl-manager/lib/mcm-monitor.cjs        (new, self-contained)
#           /opt/esl-manager/lib/index.js               (2 marked insertions in
#             the NatsController webpack module: an ESL getter at module scope
#             and register({nc:g,codec:m,esl}) in init(), before the
#             cacheevents subscription; anchors must occur exactly once)
#           pm2 restart esl-manager.
#           Ported from MonitorController.ts (14 Sep) + the monitorv2 compiled
#           snippet, with fixes: whisper now uses eavesdrop_whisper_bleg on the
#           AGENT's leg (the old aleg setting would have put the supervisor's
#           voice to the CUSTOMER - checked by disassembling this switch's
#           mod_dptools/libfreeswitch 1.10.12); browser agent legs
#           (<rnd>@<rnd>.invalid) are recognised through presence_id /
#           dialed_user; the agent's leg is found from ANY leg uuid (call_uuid,
#           bridge_uuid, signal_bond) and agent_extension; tenant proof
#           (sip_h_X-Domain, else the leg's own domain) on every leg used;
#           the supervisor's registered devices ring (fallback <ext>_web).
#   socket  OPTIONAL hardening of socket-api's "call-monitor" handler
#           (/var/www/prod/socket-api/dist/src/index.js): today a token without
#           a domain or extension lets the browser's own domain /
#           supervisor_extension through; after it such a socket gets 422 and
#           nothing is published. pm2 restart socket-api (every portal tab
#           reconnects its socket; calls are not affected). The esl part works
#           without it - socket-api already passes call_uuid / agent_extension
#           / code through untouched.
#
# Usage, as root:
#   bash server/services-104/apply-monitor-restore.sh                  # dry run, both parts
#   bash server/services-104/apply-monitor-restore.sh --apply          # esl only
#   bash server/services-104/apply-monitor-restore.sh --apply socket   # socket only
#   bash server/services-104/apply-monitor-restore.sh --apply esl socket
#   bash server/services-104/apply-monitor-restore.sh --rollback       # whatever is installed
#   add --force to restart esl-manager while calls are up (see below)
#
# Calls up: restarting esl-manager does not drop calls on the switch, but its
# in-memory picture of them is rebuilt from nothing (campaign live board,
# CDR/history rows, park ring-back timers, transcripts of calls in progress).
# --apply / --rollback of the esl part therefore REFUSE while
# `show calls count` is above 0 (or cannot be read) unless --force is given.
#
# Rollback notes:
#   - --rollback takes out exactly the inserted blocks (patcher --revert,
#     byte-for-byte the original) and removes mcm-monitor.cjs; only if that is
#     impossible does it restore this kit's newest backup without the marker,
#     and it refuses when that backup would drop a later patch.
#   - Backups: <file>.bak-monitorrestore-<stamp> (before --apply) and
#     <file>.bak-monitorrestore-before-rollback-<stamp>.
#   - A rebuild of esl-manager from /opt/esl-manager/src, or a later kit that
#     restores an older lib/index.js backup, drops the insertions (the module
#     file stays, unused): run --apply again. A rebuild of socket-api's dist
#     drops the socket part the same way.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
KIT="$HERE/monitor-restore"
MARK=MCM_MONITOR_RESTORE_V1
STAMP=$(date -u +%Y%m%d-%H%M%S)

ESL_APP=/opt/esl-manager
ESL_LIB="$ESL_APP/lib/index.js"
ESL_MOD="$ESL_APP/lib/mcm-monitor.cjs"
ESL_SVC=esl-manager
ACORN="$ESL_APP/node_modules/acorn"

SOCK_APP=/var/www/prod/socket-api
SOCK_LIB="$SOCK_APP/dist/src/index.js"
SOCK_SVC=socket-api

MODE=""; FORCE=0; PARTS=""
for a in "$@"; do
  case "$a" in
    --apply|--rollback) [ -z "$MODE" ] || { echo "Only one of --apply / --rollback" >&2; exit 2; }; MODE="$a" ;;
    --force) FORCE=1 ;;
    esl|socket) PARTS="$PARTS $a" ;;
    -h|--help) sed -n '2,68p' "$0"; exit 0 ;;
    *) echo "Usage: $0 [--apply|--rollback] [--force] [esl] [socket]" >&2; exit 2 ;;
  esac
done
if [ -z "$PARTS" ]; then
  case "$MODE" in --apply) PARTS="esl" ;; *) PARTS="esl socket" ;; esac
fi
want() { case " $PARTS " in *" $1 "*) return 0 ;; *) return 1 ;; esac; }

[ "$(id -u)" = 0 ] || { echo "Run as root." >&2; exit 1; }
want esl && { [ -f "$ESL_LIB" ] || { echo "No $ESL_LIB - is esl-manager installed here?" >&2; exit 1; }; }
want socket && { [ -f "$SOCK_LIB" ] || { echo "No $SOCK_LIB - is socket-api installed here?" >&2; exit 1; }; }
for f in mcm-monitor.cjs patch_esl_monitor.py patch_socket_monitor.py nats_probe.cjs \
         tests/monitor.test.cjs tests/bundle.test.cjs tests/socket.test.cjs; do
  [ -f "$KIT/$f" ] || { echo "Kit file missing: $KIT/$f" >&2; exit 1; }
done
[ -d "$ACORN" ] || { echo "No $ACORN (needed by the tests)" >&2; exit 1; }

TMPROOT="${TMPDIR:-/tmp}"
WORK=$(mktemp -d "$TMPROOT/mcm-monitor-restore.XXXXXX")
trap 'rm -rf "$WORK"' EXIT

# ── shared helpers ─────────────────────────────────────────────────────────
pm2_field() { # name field (status|restarts|err|out|exec)
  pm2 jlist | python3 -c "import json,sys
for p in json.load(sys.stdin):
    if p['name']=='$1':
        e=p['pm2_env']; print({'status':e.get('status'),'restarts':e.get('restart_time'),'err':e.get('pm_err_log_path',''),'out':e.get('pm_out_log_path',''),'exec':e.get('pm_exec_path','')}['$2']); break
else: print('missing')"
}
log_size() { if [ -n "$1" ] && [ -f "$1" ]; then stat -c %s "$1"; else echo 0; fi; }
new_lines() { [ -n "$1" ] && [ -f "$1" ] && tail -c +"$(( $2 + 1 ))" "$1" 2>/dev/null || true; }
markers() { grep -aoE 'MCM_[A-Z0-9_]+' "$1" 2>/dev/null | sort -u || true; }
same_owner_install() { # src dest [ref]
  local src=$1 dest=$2 ref=${3:-$2}
  install -m "$(stat -c %a "$ref")" -o "$(stat -c %u "$ref")" -g "$(stat -c %g "$ref")" "$src" "$dest"
}
newest_backup_without_mark() { # file
  local f
  for f in $(ls -t "$1".bak-monitorrestore-2* 2>/dev/null); do
    grep -q "$MARK" "$f" || { echo "$f"; return 0; }
  done
  return 1
}
later_markers() { comm -23 <(markers "$1") <(markers "$2") | grep -v "^$MARK" || true; }
run_quiet() { # prints indented output; returns the command's status
  local out rc=0
  out=$("$@" 2>&1) || rc=$?
  printf '%s\n' "$out" | sed 's/^/   /'
  return $rc
}
calls_up() { docker exec mcm-freeswitch fs_cli -x 'show calls count' 2>/dev/null | grep -oE '^[0-9]+ total' | grep -oE '^[0-9]+' || echo unknown; }
calls_guard() { # what
  local n; n=$(calls_up)
  echo "   calls up right now: $n"
  if [ "$n" = 0 ]; then return 0; fi
  if [ $FORCE = 1 ]; then echo "   --force given: going ahead with $n call(s) up"; return 0; fi
  if [ "$n" = unknown ]; then
    echo "   could not read the call count from the switch - refusing to $1. Re-run with --force if you are sure no call is up."
  else
    echo "   refusing to $1 with $n call(s) up: esl-manager would lose its picture of them"
    echo "   (live board, history rows, park ring-back). Re-run when idle, or add --force."
  fi
  return 1
}
restart_ok() { # name seconds -> online and not restarting on its own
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
test_counts() { echo "$(grep -E '^# pass' "$1" | awk '{print $3}') pass, $(grep -E '^# fail' "$1" | awk '{print $3}') fail"; }
run_node_test() { # label log env... -- file
  local label=$1 log=$2; shift 2
  if env "$@" >"$log" 2>&1; then
    echo "   $label: $(test_counts "$log")"
  else
    cp "$log" "$TMPROOT/mcm-monitor-restore-tests-$STAMP.log"
    echo "   $label FAILED - nothing changed. See $TMPROOT/mcm-monitor-restore-tests-$STAMP.log"
    grep -E '^not ok' "$log" | head -5 | sed 's/^/     /'
    return 1
  fi
}
probe() { (cd "$KIT" && timeout 20 node nats_probe.cjs "$ESL_APP") 2>&1; }

# ── esl ────────────────────────────────────────────────────────────────────
esl_check_pm2() {
  local st ex
  st=$(pm2_field "$ESL_SVC" status); ex=$(pm2_field "$ESL_SVC" exec)
  if [ "$st" = missing ]; then echo "   pm2 has no process named $ESL_SVC - refusing"; return 1; fi
  if [ "$ex" != "$ESL_LIB" ]; then echo "   pm2 $ESL_SVC runs $ex, not $ESL_LIB - refusing"; return 1; fi
  echo "   pm2 $ESL_SVC: $st, runs $ex"
}

esl_tests() {
  echo "== esl: tests (on copies; nothing live is touched)"
  local d="$WORK/esl" log="$WORK/esl-tests.log"
  mkdir -p "$d"
  cp -p "$ESL_LIB" "$d/original.js"
  if grep -q "$MARK" "$ESL_LIB"; then
    python3 "$KIT/patch_esl_monitor.py" "$d/original.js" --revert >/dev/null \
      || { echo "   live is patched and the blocks cannot be taken out of a copy - tests need an unpatched copy"; return 1; }
    echo "   live is already patched; testing from a copy with the blocks taken out"
  fi
  cp -p "$d/original.js" "$d/index.js"
  run_quiet python3 "$KIT/patch_esl_monitor.py" "$d/index.js" --apply || { echo "   the patcher refused the copy - nothing changed"; return 1; }
  cp -p "$KIT/mcm-monitor.cjs" "$d/mcm-monitor.cjs"
  node --check "$d/index.js" && node --check "$d/mcm-monitor.cjs" || { echo "   the patched copy does not parse - nothing changed"; return 1; }
  node -e "const m=require('$d/mcm-monitor.cjs'); if(m.MARK!=='$MARK'||typeof m.register!=='function') process.exit(1)" \
    || { echo "   mcm-monitor.cjs does not load - nothing changed"; return 1; }
  echo "   patched copy parses; mcm-monitor.cjs loads"
  run_node_test "monitor logic (fake switch + fake NATS)" "$log" \
    MCM_MONITOR_MODULE="$d/mcm-monitor.cjs" timeout 120 node --test "$KIT/tests/monitor.test.cjs" || return 1
  run_node_test "bundle wiring (NatsController module of the patched copy, fake NATS/ESL)" "$log" \
    MCM_PATCHED_BUNDLE="$d/index.js" MCM_ORIGINAL_BUNDLE="$d/original.js" MCM_MONITOR_MODULE="$d/mcm-monitor.cjs" \
    MCM_ACORN="$ACORN" timeout 120 node --test "$KIT/tests/bundle.test.cjs" || return 1
  cp -p "$d/index.js" "$d/rev.js"
  python3 "$KIT/patch_esl_monitor.py" "$d/rev.js" --revert >/dev/null
  cmp -s "$d/rev.js" "$d/original.js" && echo "   --revert restores the original byte for byte" \
    || { echo "   --revert does NOT restore the original - nothing changed"; return 1; }
  cp -p "$d/index.js" "$d/twice.js"
  if python3 "$KIT/patch_esl_monitor.py" "$d/twice.js" --apply >/dev/null 2>&1; then
    echo "   a second --apply was not refused - nothing changed"; return 1
  fi
  cmp -s "$d/twice.js" "$d/index.js" && echo "   a second --apply is refused and changes nothing" \
    || { echo "   a second --apply changed the file - nothing changed"; return 1; }
  echo "   what --apply inserts into lib/index.js ($(( $(stat -c %s "$d/index.js") - $(stat -c %s "$d/original.js") )) bytes):"
  grep -aoE "/\*$MARK:A\*/.*/\*$MARK:A_END\*/" "$d/index.js" | sed 's/^/     /'
  grep -aoE "/\*$MARK:B\*/.*/\*$MARK:B_END\*/" "$d/index.js" | sed 's/^/     /'
  echo "   plus $ESL_MOD ($(wc -l <"$KIT/mcm-monitor.cjs") lines)"
}

esl_live_check() {
  echo "== esl: checks against the live files (read only)"
  esl_check_pm2 || return 1
  echo "   markers in lib/index.js now: $(markers "$ESL_LIB" | tr '\n' ' ')"
  if grep -q "$MARK" "$ESL_LIB"; then echo "   lib/index.js: already patched"
  else run_quiet python3 "$KIT/patch_esl_monitor.py" "$ESL_LIB" --check || return 1; fi
  if [ ! -f "$ESL_MOD" ]; then echo "   mcm-monitor.cjs: not installed - --apply installs it"
  elif cmp -s "$KIT/mcm-monitor.cjs" "$ESL_MOD"; then echo "   mcm-monitor.cjs: installed and up to date"
  else echo "   mcm-monitor.cjs: installed, differs from this kit - --apply replaces it"; fi
  echo "   live callcenter.monitor right now: $(probe | tail -1)"
  echo "   calls up right now: $(calls_up)"
}

# esl_healthy OUTLOG OUTSIZE ERRLOG ERRSIZE want(installed|removed)
esl_healthy() {
  local out=$1 osz=$2 err=$3 esz=$4 want=$5 i p rc
  for i in $(seq 1 20); do
    new_lines "$out" "$osz" | grep -q "Connected to FreeSWITCH ESL" && break
    sleep 1
  done
  if new_lines "$out" "$osz" | grep -q "Connected to FreeSWITCH ESL"; then echo "   ESL: Connected to FreeSWITCH ESL"
  else echo "   ESL: no 'Connected to FreeSWITCH ESL' line after the restart"; return 1; fi
  if new_lines "$out" "$osz" | grep -q "NatsController ~ init ~ err"; then
    echo "   NATS: init error after the restart:"; new_lines "$out" "$osz" | grep -a "init ~ err" | head -2 | sed 's/^/     /'; return 1
  fi
  if [ "$want" = installed ]; then
    for i in $(seq 1 15); do
      new_lines "$out" "$osz" | grep -q "\[$MARK\] answering callcenter.monitor" && break
      sleep 1
    done
    new_lines "$out" "$osz" | grep -q "\[$MARK\] answering callcenter.monitor" \
      || { echo "   NATS: no '[$MARK] answering callcenter.monitor' line"; return 1; }
    if { new_lines "$out" "$osz"; new_lines "$err" "$esz"; } | grep -q "monitor responder not registered"; then
      echo "   the responder did not register:"; { new_lines "$out" "$osz"; new_lines "$err" "$esz"; } | grep "not registered" | head -2 | sed 's/^/     /'; return 1
    fi
    echo "   NATS: [$MARK] answering callcenter.monitor"
    rc=0; p=$(probe) || rc=$?
    echo "   live probe: $(echo "$p" | tail -1)"
    [ $rc = 0 ] || return 1
  else
    rc=0; p=$(probe) || rc=$?
    echo "   live probe: $(echo "$p" | tail -1)"
    [ $rc = 3 ] || { echo "   (expected nobody to answer after the rollback)"; return 1; }
  fi
}

esl_restart_verify() { # want
  local out err osz esz
  out=$(pm2_field "$ESL_SVC" out); err=$(pm2_field "$ESL_SVC" err)
  osz=$(log_size "$out"); esz=$(log_size "$err")
  restart_ok "$ESL_SVC" 6 && esl_healthy "$out" "$osz" "$err" "$esz" "$1"
}

esl_rollback() {
  echo "== esl: rollback"
  esl_check_pm2 || return 1
  if ! grep -q "$MARK" "$ESL_LIB"; then
    echo "   lib/index.js does not carry $MARK - nothing to take out"
    if [ -f "$ESL_MOD" ]; then cp -p "$ESL_MOD" "$ESL_MOD.bak-monitorrestore-before-rollback-$STAMP"; rm -f "$ESL_MOD"; echo "   removed the unused $ESL_MOD"; fi
    return 0
  fi
  calls_guard "restart esl-manager for the rollback" || return 1
  cp -p "$ESL_LIB" "$WORK/esl-rb.js"
  if python3 "$KIT/patch_esl_monitor.py" "$WORK/esl-rb.js" --revert >/dev/null && node --check "$WORK/esl-rb.js"; then
    cp -p "$ESL_LIB" "$ESL_LIB.bak-monitorrestore-before-rollback-$STAMP"
    same_owner_install "$WORK/esl-rb.js" "$ESL_LIB"
    echo "   took the 2 blocks out (current file kept as $ESL_LIB.bak-monitorrestore-before-rollback-$STAMP)"
  else
    local b later
    b=$(newest_backup_without_mark "$ESL_LIB") || { echo "   cannot take the blocks out and no clean backup - nothing changed"; return 1; }
    later=$(later_markers "$ESL_LIB" "$b")
    if [ -n "$later" ]; then echo "   the backup $b lacks later patches ($(echo $later)) - refusing; nothing changed"; return 1; fi
    cp -p "$ESL_LIB" "$ESL_LIB.bak-monitorrestore-before-rollback-$STAMP"
    cp -p "$b" "$ESL_LIB"; node --check "$ESL_LIB"
    echo "   restored $b"
  fi
  if [ -f "$ESL_MOD" ]; then cp -p "$ESL_MOD" "$ESL_MOD.bak-monitorrestore-before-rollback-$STAMP"; rm -f "$ESL_MOD"; fi
  if esl_restart_verify removed; then echo "   esl: $MARK rolled back"; return 0; fi
  echo "   $ESL_SVC did not come back cleanly after the rollback - putting the patched files back"
  cp -p "$ESL_LIB.bak-monitorrestore-before-rollback-$STAMP" "$ESL_LIB"
  [ -f "$ESL_MOD.bak-monitorrestore-before-rollback-$STAMP" ] && cp -p "$ESL_MOD.bak-monitorrestore-before-rollback-$STAMP" "$ESL_MOD"
  restart_ok "$ESL_SVC" 6 || true
  return 1
}

esl_apply() {
  echo "== esl: install"
  esl_check_pm2 || return 1
  if grep -q "$MARK" "$ESL_LIB" && [ -f "$ESL_MOD" ] && cmp -s "$KIT/mcm-monitor.cjs" "$ESL_MOD"; then
    echo "   already patched and up to date"
    echo "   live probe: $(probe | tail -1)"
    return 0
  fi
  calls_guard "restart esl-manager" || return 1
  if grep -q "$MARK" "$ESL_LIB"; then
    echo "   lib/index.js already patched - refreshing mcm-monitor.cjs only"
    [ -f "$ESL_MOD" ] && cp -p "$ESL_MOD" "$ESL_MOD.bak-monitorrestore-$STAMP"
    same_owner_install "$KIT/mcm-monitor.cjs" "$ESL_MOD.new" "$ESL_LIB"
    node --check "$ESL_MOD.new" || { rm -f "$ESL_MOD.new"; echo "   the new module does not parse - nothing changed"; return 1; }
    mv -f "$ESL_MOD.new" "$ESL_MOD"
    if esl_restart_verify installed; then return 0; fi
    echo "   $ESL_SVC failed after the refresh - restoring the previous module"
    if [ -f "$ESL_MOD.bak-monitorrestore-$STAMP" ]; then cp -p "$ESL_MOD.bak-monitorrestore-$STAMP" "$ESL_MOD"; fi
    restart_ok "$ESL_SVC" 6 || true
    return 1
  fi
  cp -p "$ESL_LIB" "$WORK/esl-live.js"
  run_quiet python3 "$KIT/patch_esl_monitor.py" "$WORK/esl-live.js" --apply || { echo "   the patcher refused the live file - nothing changed"; return 1; }
  node --check "$WORK/esl-live.js" || { echo "   the patched file does not parse - nothing changed"; return 1; }
  cp -p "$ESL_LIB" "$ESL_LIB.bak-monitorrestore-$STAMP"; echo "   backup: $ESL_LIB.bak-monitorrestore-$STAMP"
  [ -f "$ESL_MOD" ] && cp -p "$ESL_MOD" "$ESL_MOD.bak-monitorrestore-$STAMP"
  same_owner_install "$KIT/mcm-monitor.cjs" "$ESL_MOD" "$ESL_LIB"
  node --check "$ESL_MOD" || { rm -f "$ESL_MOD"; echo "   the module does not parse - nothing changed"; return 1; }
  same_owner_install "$WORK/esl-live.js" "$ESL_LIB"
  if esl_restart_verify installed; then return 0; fi
  echo "   $ESL_SVC failed after the install - restoring $ESL_LIB.bak-monitorrestore-$STAMP"
  cp -p "$ESL_LIB.bak-monitorrestore-$STAMP" "$ESL_LIB"
  if [ -f "$ESL_MOD.bak-monitorrestore-$STAMP" ]; then cp -p "$ESL_MOD.bak-monitorrestore-$STAMP" "$ESL_MOD"; else rm -f "$ESL_MOD"; fi
  if restart_ok "$ESL_SVC" 6; then echo "   restored; $ESL_SVC is online on the previous build"
  else echo "   WARNING: $ESL_SVC is not healthy even on the restored build - check: pm2 logs $ESL_SVC --lines 50"; fi
  return 1
}

# ── socket (socket-api) ────────────────────────────────────────────────────
sock_check_pm2() {
  local st ex
  st=$(pm2_field "$SOCK_SVC" status); ex=$(pm2_field "$SOCK_SVC" exec)
  if [ "$st" = missing ]; then echo "   pm2 has no process named $SOCK_SVC - refusing"; return 1; fi
  if [ "$ex" != "$SOCK_LIB" ]; then echo "   pm2 $SOCK_SVC runs $ex, not $SOCK_LIB - refusing"; return 1; fi
  echo "   pm2 $SOCK_SVC: $st, runs $ex"
}

sock_tests() {
  echo "== socket: tests (on copies; nothing live is touched)"
  local d="$WORK/sock" log="$WORK/sock-tests.log"
  mkdir -p "$d"
  cp -p "$SOCK_LIB" "$d/original.js"
  if grep -q "$MARK" "$SOCK_LIB"; then
    python3 "$KIT/patch_socket_monitor.py" "$d/original.js" --revert >/dev/null \
      || { echo "   live is patched and cannot be reverted on a copy - tests need an unpatched copy"; return 1; }
    echo "   live is already patched; testing from a reverted copy"
  fi
  cp -p "$d/original.js" "$d/index.js"
  run_quiet python3 "$KIT/patch_socket_monitor.py" "$d/index.js" --apply || { echo "   the patcher refused the copy - nothing changed"; return 1; }
  node --check "$d/index.js" || { echo "   the patched copy does not parse - nothing changed"; return 1; }
  run_node_test "call-monitor handler (real handler code, fake socket/NATS)" "$log" \
    MCM_SOCKET_ORIGINAL="$d/original.js" MCM_SOCKET_PATCHED="$d/index.js" MCM_ACORN="$ACORN" \
    timeout 120 node --test "$KIT/tests/socket.test.cjs" || return 1
  cp -p "$d/index.js" "$d/rev.js"
  python3 "$KIT/patch_socket_monitor.py" "$d/rev.js" --revert >/dev/null
  cmp -s "$d/rev.js" "$d/original.js" && echo "   --revert restores the original byte for byte" \
    || { echo "   --revert does NOT restore the original - nothing changed"; return 1; }
  cp -p "$d/index.js" "$d/twice.js"
  if python3 "$KIT/patch_socket_monitor.py" "$d/twice.js" --apply >/dev/null 2>&1; then echo "   a second --apply was not refused - nothing changed"; return 1; fi
  cmp -s "$d/twice.js" "$d/index.js" && echo "   a second --apply is refused and changes nothing" \
    || { echo "   a second --apply changed the file - nothing changed"; return 1; }
  echo "   what --apply puts in place of the 4 fallback lines:"
  python3 - "$d/index.js" <<'PY' | sed 's/^/     /'
import sys
t = open(sys.argv[1]).read()
a = t.find("/* MCM_MONITOR_RESTORE_V1:"); b = t.find("MCM_MONITOR_RESTORE_V1_END */")
print(t[a:b + 29].replace("\\n", "\n").replace('\\"', '"'))
PY
}

sock_live_check() {
  echo "== socket: checks against the live files (read only)"
  sock_check_pm2 || return 1
  if grep -q "$MARK" "$SOCK_LIB"; then echo "   dist/src/index.js: already patched"
  else run_quiet python3 "$KIT/patch_socket_monitor.py" "$SOCK_LIB" --check || return 1; fi
}

sock_healthy() { # errlog size
  if new_lines "$1" "$2" | grep -qE "SyntaxError|ReferenceError|Cannot find module"; then
    echo "   $SOCK_SVC logged an error after the restart:"; new_lines "$1" "$2" | grep -E "SyntaxError|ReferenceError|Cannot find module" | head -3 | sed 's/^/     /'; return 1
  fi
  echo "   $SOCK_SVC: no start-up errors"
}

sock_rollback() {
  echo "== socket: rollback"
  sock_check_pm2 || return 1
  if ! grep -q "$MARK" "$SOCK_LIB"; then echo "   not patched - nothing to take out"; return 0; fi
  local err size
  cp -p "$SOCK_LIB" "$WORK/sock-rb.js"
  if python3 "$KIT/patch_socket_monitor.py" "$WORK/sock-rb.js" --revert >/dev/null && node --check "$WORK/sock-rb.js"; then
    cp -p "$SOCK_LIB" "$SOCK_LIB.bak-monitorrestore-before-rollback-$STAMP"
    same_owner_install "$WORK/sock-rb.js" "$SOCK_LIB"
    echo "   took the block out (current file kept as $SOCK_LIB.bak-monitorrestore-before-rollback-$STAMP)"
  else
    local b later
    b=$(newest_backup_without_mark "$SOCK_LIB") || { echo "   cannot take the block out and no clean backup - nothing changed"; return 1; }
    later=$(later_markers "$SOCK_LIB" "$b")
    if [ -n "$later" ]; then echo "   the backup $b lacks later patches ($(echo $later)) - refusing; nothing changed"; return 1; fi
    cp -p "$SOCK_LIB" "$SOCK_LIB.bak-monitorrestore-before-rollback-$STAMP"; cp -p "$b" "$SOCK_LIB"; echo "   restored $b"
  fi
  err=$(pm2_field "$SOCK_SVC" err); size=$(log_size "$err")
  if restart_ok "$SOCK_SVC" 5 && sock_healthy "$err" "$size"; then echo "   socket: $MARK rolled back"; return 0; fi
  echo "   $SOCK_SVC did not come back cleanly - putting the patched file back"
  cp -p "$SOCK_LIB.bak-monitorrestore-before-rollback-$STAMP" "$SOCK_LIB"; restart_ok "$SOCK_SVC" 5 || true
  return 1
}

sock_apply() {
  echo "== socket: install"
  sock_check_pm2 || return 1
  if grep -q "$MARK" "$SOCK_LIB"; then echo "   already patched"; return 0; fi
  local err size
  cp -p "$SOCK_LIB" "$WORK/sock-live.js"
  run_quiet python3 "$KIT/patch_socket_monitor.py" "$WORK/sock-live.js" --apply || { echo "   the patcher refused the live file - nothing changed"; return 1; }
  node --check "$WORK/sock-live.js" || { echo "   the patched file does not parse - nothing changed"; return 1; }
  cp -p "$SOCK_LIB" "$SOCK_LIB.bak-monitorrestore-$STAMP"; echo "   backup: $SOCK_LIB.bak-monitorrestore-$STAMP"
  same_owner_install "$WORK/sock-live.js" "$SOCK_LIB"
  err=$(pm2_field "$SOCK_SVC" err); size=$(log_size "$err")
  if restart_ok "$SOCK_SVC" 5 && sock_healthy "$err" "$size"; then return 0; fi
  echo "   $SOCK_SVC failed after the install - restoring $SOCK_LIB.bak-monitorrestore-$STAMP"
  cp -p "$SOCK_LIB.bak-monitorrestore-$STAMP" "$SOCK_LIB"; restart_ok "$SOCK_SVC" 5 || true
  return 1
}

# ── main ───────────────────────────────────────────────────────────────────
echo "$MARK - parts: $PARTS - mode: ${MODE:-dry run}"
if [ "$MODE" = "--rollback" ]; then
  rc=0
  if want socket; then sock_rollback || rc=1; fi
  if want esl; then esl_rollback || rc=1; fi
  echo
  [ $rc = 0 ] && echo "$MARK rolled back ($PARTS)." || echo "Rollback did not finish cleanly - read the lines above."
  exit $rc
fi

if want esl; then esl_tests || exit 1; fi
if want socket; then sock_tests || exit 1; fi
if want esl; then esl_live_check || exit 1; fi
if want socket; then sock_live_check || exit 1; fi

if [ "$MODE" != "--apply" ]; then
  echo
  echo "Dry run - nothing changed. Install with:"
  echo "  bash $0 --apply              # esl-manager only (restarts esl-manager; refuses while calls are up)"
  echo "  bash $0 --apply socket       # optional socket-api hardening (restarts socket-api)"
  exit 0
fi

if want esl; then
  esl_apply || { echo; echo "esl install failed and was undone."; exit 1; }
fi
if want socket; then
  if ! sock_apply; then
    echo; echo "socket install failed and was undone."
    if want esl; then echo "The esl part stays installed (it works without the socket part)."; fi
    exit 1
  fi
fi
echo
echo "Done ($PARTS). Test it (two browser phones signed in to the same company):"
echo "  1. Start a campaign call (or any call) as agent A; as supervisor S open the campaign board and press Listen."
echo "     S's phone rings with caller 'Listen <agent ext>'; answer: S hears both sides, nobody hears S."
echo "  2. Whisper (*86, needs agent_extension from the portal): only the agent hears S."
echo "     Join/Barge (*88): agent and customer both hear S.  Takeover (*89): S gets the customer, the agent drops."
echo "  Log:  grep -a '$MARK' /root/.pm2/logs/$ESL_SVC-out.log | tail"
echo "Undo: bash $0 --rollback [esl] [socket]"
