#!/usr/bin/env bash
#
# MCM_INBOUND_DELIVERY_V2 (19 Oct 2026) - an inbound campaign caller reaches a
# free agent even when the first agent offered has no phone, and a lead of ANY
# of the company's campaigns is shown as that campaign's lead.
#
# Evidence (19 Oct 12:29 UTC, call 6075c7ae-3ac5-4bc2-b785-8848218c81ea,
# +12135103420 -> +16592427181, inbound campaign queue
# 6ad5ad43aef992403f3fe569, strategy ring-all):
#   - queue-agent-service (campaign_pick) offered ONE agent, 8706, whose phone
#     was not registered: "Originate Failed. Cause: USER_NOT_REGISTERED",
#     originate_disposition=USER_NOT_REGISTERED, BRIDGE_HANGUP_CAUSE=UNKNOWN
#     (FreeSWITCH sets the bridge cause only once a leg exists - in this log it
#     is UNKNOWN on every failed ring, so the ring-all retry rule, which reads
#     only BRIDGE_HANGUP_CAUSE, never fires);
#   - bridge_all_agents: should_retry only for NO_ANSWER/BUSY/REJECT/
#     CALL_REJECTED -> the ring-all loop ended "Bridge result:
#     USER_NOT_REGISTERED" -> mcm-inbound-fallback -> voicemail of 1000, while
#     1000 was registered and Available;
#   - fs-xml-api logged contact_type CONTACT for that caller. NOTE: that
#     number is in the contact book but is nobody's lead in any tenant
#     (checked read-only 19 Oct): part "identity" does NOT change how THAT
#     caller is shown - it shows real leads of other campaigns as leads.
#
# Two parts (default: both, queue first):
#
#   queue     /etc/freeswitch/scripts/callcenter-queue.lua (host path, mounted
#             into docker container mcm-freeswitch at the same path). The LIVE
#             file is patched by anchors (it differs from the repo copy
#             server/services-104/etc-freeswitch/scripts/callcenter-queue.lua).
#             A failed ring whose cause says "this person's phone could not
#             ring at all" - USER_NOT_REGISTERED, SUBSCRIBER_ABSENT, USER_BUSY,
#             NO_USER_RESPONSE, NORMAL_TEMPORARY_FAILURE,
#             DESTINATION_OUT_OF_ORDER, RECOVERY_ON_TIMER_EXPIRE,
#             NO_ROUTE_DESTINATION, INCOMPATIBLE_DESTINATION, MEDIA_TIMEOUT
#             (all checked as cause names in the container's libfreeswitch),
#             read from BRIDGE_HANGUP_CAUSE else originate_disposition - is
#             retryable in the ring-all loop: the queue service is asked again
#             after 1 s (hold audio on), and it skips whoever it already
#             offered for this call_uuid (tried_names, 2 x call_timeout = 90 s,
#             server side - the switch passes call_uuid on every lookup).
#             Never when the caller hung up (session not ready /
#             ORIGINATOR_CANCEL) or LOSE_RACE. Bounded: 6 such rounds per call,
#             and the queue timeout (60 s). NO_ANSWER / ALLOTTED_TIMEOUT
#             (a ring nobody picked up) behave exactly as today. The
#             one-at-a-time strategies already retried any failed ring - not
#             changed. No restart: mod_lua reads the script from disk for each
#             call. Calls already in a queue keep the copy they loaded; the
#             file is replaced atomically (rename), so patching while calls
#             are up is safe - new calls get the new script.
#
#   identity  /opt/fs-xml-api-1.2.5 (pm2 fs-xml-api; needs
#             MCM_INBOUND_CAMPAIGN_V1). New module inbound_lead_identity.py +
#             3 hooks in V1's glue in dialplan_service.py. A caller who is not
#             a lead of THIS campaign is looked up as a lead of ANY campaign of
#             the same company (tenant campaign_numbers by phone spellings,
#             indexed company_uuid+contactNumber; a RUNNING campaign first,
#             then the most recently touched row). New headers on the caller's
#             channel (FreeSWITCH copies sip_h_* onto each agent's INVITE):
#               X-ContactType: LEAD                  (was CONTACT/UNKNOWN)
#               X-LeadCampaignUuid                   the lead's campaign id
#               X-LeadCampaignName                   its name, URL-encoded
#               X-LeadRowUuid                        that campaign_numbers _id
#               X-LeadContactName                    the row's contactName,
#                                                    URL-encoded (when set)
#             X-CampaignNumberUuid is NOT set for another campaign's row (the
#             wrap-up binds an outcome to it for THIS campaign). A lead of THIS
#             campaign keeps V1's headers and also gets X-LeadCampaignUuid/Name
#             = this campaign, X-LeadRowUuid = the row; a rule-2 LEAD-route
#             call gets them from its campaign. The four headers are added to
#             the list the LEAD fallback unsets. A failed lookup (or a failed
#             module import) = today's behaviour. Nothing is written anywhere.
#
# Usage, as root:
#   bash server/services-104/apply-inbound-delivery-v2.sh                     # dry run: tests on copies + live checks
#   bash server/services-104/apply-inbound-delivery-v2.sh --apply [queue|identity]
#   bash server/services-104/apply-inbound-delivery-v2.sh --rollback [queue|identity]
#
# fs-xml-api restarts in ~5 s for "identity" (calls in progress are not
# affected; a call STARTING in those seconds may fail) - do it at a quiet
# moment. "queue" needs no restart.
#
# Rollback order and other patches:
#   - Each part rolls back on its own (patcher --revert, byte for byte); a
#     backup (*.bak-ibdeliv2-<stamp>) is restored only when that is
#     impossible, and never when it would drop a later patch.
#   - identity sits INSIDE MCM_INBOUND_CAMPAIGN_V1's glue: roll THIS back
#     BEFORE rolling V1 back (V1's --rollback refuses while this marker is in
#     the file - its edits no longer match and its backup lacks this marker).
#     Re-running apply-inbound-campaign.sh --apply only refreshes
#     inbound_campaign.py; this module and hooks stay.
#   - MCM_CAMPAIGN_SESSION_MODE_V1 edits another region of
#     dialplan_service.py (block 0.4 near the top of the dialplan): no shared
#     text; roll back in any order.
#   - queue: no other MCM marker is in callcenter-queue.lua today. A copy
#     dropped in from the repo removes this patch: run --apply queue again.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
KIT="$HERE/inbound-delivery-v2"
MARK=MCM_INBOUND_DELIVERY_V2
NEEDS=MCM_INBOUND_CAMPAIGN_V1
STAMP=$(date -u +%Y%m%d-%H%M%S)
BAK=bak-ibdeliv2

LUA_DIR=/etc/freeswitch/scripts
LUA="$LUA_DIR/callcenter-queue.lua"
FS_CT=mcm-freeswitch
LIBLUA_CT=/usr/lib/x86_64-linux-gnu/liblua5.3.so.0

APP=/opt/fs-xml-api-1.2.5
DP="$APP/dialplan_service.py"
MOD=inbound_lead_identity.py
MOD_TEST=inbound_lead_identity_test.py
SVC=fs-xml-api
DP_URL=http://127.0.0.1:9000

MODE=""
case "${1:-}" in
  --apply|--rollback) MODE=$1; shift ;;
  ""|queue|identity) ;;
  -h|--help) sed -n '2,95p' "$0"; exit 0 ;;
  *) echo "Usage: $0 [--apply|--rollback] [queue] [identity]" >&2; exit 2 ;;
esac
PARTS="${*:-queue identity}"
WANT_Q=0; WANT_I=0
for p in $PARTS; do
  case "$p" in queue) WANT_Q=1 ;; identity) WANT_I=1 ;; *) echo "Unknown part: $p (queue|identity)" >&2; exit 2 ;; esac
done

[ "$(id -u)" = 0 ] || { echo "Run as root." >&2; exit 1; }
for f in $MOD $MOD_TEST patch_dialplan_lead_identity.py patch_queue_lua.py lua_check.py; do
  [ -f "$KIT/$f" ] || { echo "Kit file missing: $KIT/$f" >&2; exit 1; }
done
[ $WANT_Q = 0 ] || [ -f "$LUA" ] || { echo "No $LUA" >&2; exit 1; }
[ $WANT_I = 0 ] || [ -f "$DP" ] || { echo "No $DP - is fs-xml-api installed here?" >&2; exit 1; }

WORK=$(mktemp -d "${TMPDIR:-/tmp}/mcm-ibdeliv2.XXXXXX")
trap 'rm -rf "$WORK"' EXIT

# ── helpers ────────────────────────────────────────────────────────────────
pm2_field() { # name field(status|restarts|err|out)
  pm2 jlist | python3 -c "import json,sys
for p in json.load(sys.stdin):
    if p['name']=='$1':
        e=p['pm2_env']; print({'status':e.get('status'),'restarts':e.get('restart_time'),'err':e.get('pm_err_log_path',''),'out':e.get('pm_out_log_path','')}['$2']); break
else: print('missing')"
}
log_size() { if [ -n "$1" ] && [ -f "$1" ]; then stat -c %s "$1"; else echo 0; fi; }
new_lines() { [ -n "$1" ] && [ -f "$1" ] && tail -c +"$(( $2 + 1 ))" "$1" 2>/dev/null || true; }
real_errors() { new_lines "$1" "$2" | grep -E "[A-Za-z_.]+(Error|Exception)(:|$)" | grep -vq "KeyboardInterrupt"; }
markers() { grep -oE 'MCM_[A-Z0-9_]+' "$1" 2>/dev/null | sort -u || true; }
later_markers() { comm -23 <(markers "$1") <(markers "$2") | grep -v "^$MARK\$" || true; }
newest_backup_without_mark() { # file
  local f
  for f in $(ls -t "$1".$BAK-2* 2>/dev/null); do
    grep -q "$MARK" "$f" || { echo "$f"; return 0; }
  done
  return 1
}
# Replace a file in one rename, keeping the owner and mode of the file it
# replaces: a call starting at that instant reads the old or the new file,
# never half of one.
atomic_install() { # src dest
  local tmp="$2.tmp-ibdeliv2-$STAMP"
  cp "$1" "$tmp"
  chown --reference="$2" "$tmp"; chmod --reference="$2" "$tmp"
  mv -f "$tmp" "$2"
}
calls_up() { docker exec "$FS_CT" fs_cli -x 'show calls count' 2>/dev/null | grep -oE '^[0-9]+ total' || echo unknown; }

restart_ok() { # name seconds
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
probe_live() {
  local body
  curl -fsS -m 3 "$DP_URL/health" >/dev/null || { echo "   health check failed"; return 1; }
  body=$(curl -sS -m 5 -X POST "$DP_URL/" \
    --data-urlencode "Caller-Context=public" --data-urlencode "Caller-Destination-Number=mcm-inbound-fallback" \
    --data-urlencode "Hunt-Destination-Number=mcm-inbound-fallback" 2>/dev/null || true)
  if grep -q 'extension name="mcm-inbound-fallback"' <<<"$body" && grep -q 'application="hangup"' <<<"$body"; then
    echo "   probe: health ok; the fallback destination answers (a bare request hangs up)"
    return 0
  fi
  echo "   probe: unexpected answer for mcm-inbound-fallback:"; echo "$body" | head -5 | sed 's/^/     /'
  return 1
}
# identity healthy: online, not restarting, probe ok, no new exception, and
# the module imported (the glue logs "module not loaded" otherwise).
identity_healthy() { # err_log err_size out_log out_size
  restart_ok "$SVC" 4 || return 1
  probe_live || return 1
  if real_errors "$1" "$2"; then echo "   new exception in $1:"; new_lines "$1" "$2" | tail -5 | sed 's/^/     /'; return 1; fi
  if new_lines "$3" "$4" | grep -q "$MARK module not loaded"; then
    echo "   $MOD did not import:"; new_lines "$3" "$4" | grep "$MARK module not loaded" | tail -2 | sed 's/^/     /'; return 1
  fi
  return 0
}
test_signature() { # dir test
  local dir=$1 test=$2 out rc=0
  out=$(cd "$dir" && timeout 180 python3 -B "$test" 2>&1) || rc=$?
  printf 'exit=%s\n' "$rc"
  printf '%s\n' "$out" | grep -E '^(FAIL|ERROR):' | sort || true
}

LIBLUA=""
get_liblua() {
  [ -n "$LIBLUA" ] && return 0
  if docker exec "$FS_CT" cat "$LIBLUA_CT" >"$WORK/liblua.so" 2>/dev/null && [ -s "$WORK/liblua.so" ] \
     && python3 -c "import ctypes,sys; ctypes.CDLL(sys.argv[1]).luaL_newstate" "$WORK/liblua.so" 2>/dev/null; then
    LIBLUA="$WORK/liblua.so"; return 0
  fi
  echo "   cannot copy/load $LIBLUA_CT from $FS_CT - the Lua script cannot be checked"
  return 1
}
lua_compile() { python3 "$KIT/lua_check.py" "$LIBLUA" compile "$1"; }

# ── tests (copies only; nothing live is touched) ───────────────────────────
test_queue() {
  echo "== queue: tests (on copies)"
  get_liblua || return 1
  local base="$LUA"
  if grep -q "$MARK" "$LUA"; then
    base=$(newest_backup_without_mark "$LUA") || { echo "   live is patched and no pre-patch backup was found"; return 1; }
    echo "   live is already patched; testing from $base"
  fi
  cp -p "$base" "$WORK/q-before.lua"; cp -p "$base" "$WORK/q-after.lua"
  python3 "$KIT/patch_queue_lua.py" "$WORK/q-after.lua" --apply | sed 's/^ */   /' || return 1
  grep -q "$MARK" "$WORK/q-after.lua" || return 1
  lua_compile "$WORK/q-before.lua" | sed 's/compile/compile (before)/' || return 1
  lua_compile "$WORK/q-after.lua" | sed 's/compile/compile (after)/' || return 1
  python3 "$KIT/lua_check.py" "$LIBLUA" causes "$WORK/q-after.lua" || return 1
  echo "   whole script on a fake session / clock / queue service - BEFORE (today; shows the 19 Oct fault):"
  python3 "$KIT/lua_check.py" "$LIBLUA" simulate "$WORK/q-before.lua" "$LUA_DIR" | sed 's/^/   /' \
    || echo "   (today's script differs from what these expectations describe - informational only)"
  echo "   AFTER:"
  python3 "$KIT/lua_check.py" "$LIBLUA" simulate "$WORK/q-after.lua" "$LUA_DIR" --patched | sed 's/^/   /' || { echo "   simulation FAILED - nothing changed"; return 1; }
  cp -p "$WORK/q-after.lua" "$WORK/q-rev.lua"
  python3 "$KIT/patch_queue_lua.py" "$WORK/q-rev.lua" --revert >/dev/null
  cmp -s "$WORK/q-rev.lua" "$base" && echo "   --revert restores the original byte for byte" || { echo "   --revert does NOT restore the original"; return 1; }
  cp -p "$WORK/q-after.lua" "$WORK/q-twice.lua"
  python3 "$KIT/patch_queue_lua.py" "$WORK/q-twice.lua" --apply >/dev/null
  cmp -s "$WORK/q-twice.lua" "$WORK/q-after.lua" && echo "   a second --apply changes nothing" || { echo "   a second --apply changed the file"; return 1; }
  echo "   what changes in the live file:"
  diff -u "$base" "$WORK/q-after.lua" | grep -E '^[+-][^+-]' | grep -vE '^\+\s*--' | head -12 | sed 's/^/     /'
  echo "     ... ($(diff "$base" "$WORK/q-after.lua" | grep -c '^>') lines added, $(diff "$base" "$WORK/q-after.lua" | grep -c '^<') removed)"
}

test_identity() {
  echo "== identity: tests (on copies)"
  if ! grep -q "$NEEDS" "$DP"; then echo "   $NEEDS is not in $DP - apply apply-inbound-campaign.sh first"; return 1; fi
  [ -f "$APP/inbound_campaign.py" ] || { echo "   $APP/inbound_campaign.py missing ($NEEDS module)"; return 1; }
  local base="$DP"
  if grep -q "$MARK" "$DP"; then
    base=$(newest_backup_without_mark "$DP") || { echo "   live is patched and no pre-patch backup was found"; return 1; }
    echo "   live is already patched; testing from $base"
  fi
  mkdir -p "$WORK/before" "$WORK/after"
  local d
  for d in before after; do
    cp -a "$APP"/*.py "$WORK/$d/"
    rm -f "$WORK/$d/$MOD" "$WORK/$d/$MOD_TEST"
    cp -p "$base" "$WORK/$d/dialplan_service.py"
    [ -d "$APP/templates" ] && cp -a "$APP/templates" "$WORK/$d/" || true
  done
  cp -p "$KIT/$MOD" "$KIT/$MOD_TEST" "$WORK/after/"
  python3 "$KIT/patch_dialplan_lead_identity.py" "$WORK/after/dialplan_service.py" --apply | sed 's/^ */   /' || return 1
  grep -q "$MARK" "$WORK/after/dialplan_service.py" || return 1
  python3 -m py_compile "$WORK/after/dialplan_service.py" "$WORK/after/$MOD" || { echo "   the patched copy does not compile"; return 1; }
  echo "   py_compile: ok"
  local tlog="$WORK/tests.log"
  if (cd "$WORK/after" && timeout 180 python3 -B "$MOD_TEST" --plan) >"$tlog" 2>&1; then
    echo "   $MOD_TEST --plan: $(grep -E '^Ran ' "$tlog") $(tail -1 "$tlog")"
  else
    echo "   $MOD_TEST FAILED:"; grep -E '^(FAIL|ERROR|AssertionError|Traceback)' "$tlog" | head -8 | sed 's/^/     /'; return 1
  fi
  if [ -f "$WORK/after/inbound_campaign_test.py" ]; then
    if (cd "$WORK/after" && timeout 180 python3 -B inbound_campaign_test.py --plan) >"$tlog" 2>&1; then
      echo "   inbound_campaign_test.py --plan ($NEEDS) on the patched copy: $(tail -1 "$tlog")"
    else
      echo "   inbound_campaign_test.py FAILED on the patched copy:"; tail -3 "$tlog" | sed 's/^/     /'; return 1
    fi
  fi
  # No other test's result may change (some may fail today already).
  local t name sb sa
  for t in "$WORK/before"/*_test.py; do
    name=$(basename "$t")
    sb=$(test_signature "$WORK/before" "$name"); sa=$(test_signature "$WORK/after" "$name")
    if [ "$sb" = "$sa" ]; then echo "   $name: unchanged ($(head -1 <<<"$sb"))"
    else echo "   $name: DIFFERENT after the patch"; diff <(echo "$sb") <(echo "$sa") || true; return 1; fi
  done
  cp -p "$WORK/after/dialplan_service.py" "$WORK/dp-rev.py"
  python3 "$KIT/patch_dialplan_lead_identity.py" "$WORK/dp-rev.py" --revert >/dev/null
  cmp -s "$WORK/dp-rev.py" "$base" && echo "   --revert restores the original byte for byte" || { echo "   --revert does NOT restore the original"; return 1; }
  cp -p "$WORK/after/dialplan_service.py" "$WORK/dp-twice.py"
  python3 "$KIT/patch_dialplan_lead_identity.py" "$WORK/dp-twice.py" --apply >/dev/null
  cmp -s "$WORK/dp-twice.py" "$WORK/after/dialplan_service.py" && echo "   a second --apply changes nothing" || { echo "   a second --apply changed the file"; return 1; }
  cp -p "$WORK/after/dialplan_service.py" "$WORK/dp-patched.py"
}

# ── rollback ───────────────────────────────────────────────────────────────
rollback_queue() {
  echo "== queue: rollback"
  if ! grep -q "$MARK" "$LUA"; then echo "   not patched - nothing to do"; return 0; fi
  get_liblua || return 1
  cp -p "$LUA" "$LUA.$BAK-before-rollback-$STAMP"
  cp -p "$LUA" "$WORK/q-live.lua"
  if python3 "$KIT/patch_queue_lua.py" "$WORK/q-live.lua" --revert && lua_compile "$WORK/q-live.lua"; then
    atomic_install "$WORK/q-live.lua" "$LUA"
    echo "   took the 4 edits out (previous file kept as $LUA.$BAK-before-rollback-$STAMP)"
  else
    local b later
    b=$(newest_backup_without_mark "$LUA") || { echo "   cannot take the edits out and no clean backup - nothing changed"; return 1; }
    later=$(later_markers "$LUA" "$b")
    [ -z "$later" ] || { echo "   the backup $b lacks later patches ($later) - refusing; nothing changed"; return 1; }
    atomic_install "$b" "$LUA"; echo "   restored $b"
  fi
  lua_compile "$LUA" && ! grep -q "$MARK" "$LUA" || { echo "   the restored script does not check out - putting the patched one back"; atomic_install "$LUA.$BAK-before-rollback-$STAMP" "$LUA"; return 1; }
  echo "   $MARK (queue) rolled back - takes effect on the next call, no restart"
}

rollback_identity() {
  echo "== identity: rollback"
  if ! grep -q "$MARK" "$DP"; then
    echo "   not patched"
    [ -f "$APP/$MOD" ] && { rm -f "$APP/$MOD" "$APP/$MOD_TEST"; echo "   removed a leftover $MOD"; }
    return 0
  fi
  cp -p "$DP" "$DP.$BAK-before-rollback-$STAMP"
  cp -p "$DP" "$WORK/dp-live.py"
  if python3 "$KIT/patch_dialplan_lead_identity.py" "$WORK/dp-live.py" --revert && python3 -m py_compile "$WORK/dp-live.py"; then
    atomic_install "$WORK/dp-live.py" "$DP"
    echo "   took the 3 edits out (previous file kept as $DP.$BAK-before-rollback-$STAMP)"
  else
    local b later
    b=$(newest_backup_without_mark "$DP") || { echo "   cannot take the edits out and no clean backup - nothing changed"; return 1; }
    later=$(later_markers "$DP" "$b")
    [ -z "$later" ] || { echo "   the backup $b lacks later patches ($later) - refusing; nothing changed"; return 1; }
    atomic_install "$b" "$DP"; echo "   restored $b"
  fi
  [ -f "$APP/$MOD" ] && cp -p "$APP/$MOD" "$WORK/$MOD.removed"
  rm -f "$APP/$MOD" "$APP/$MOD_TEST"
  local err out es os
  err=$(pm2_field "$SVC" err); out=$(pm2_field "$SVC" out); es=$(log_size "$err"); os=$(log_size "$out")
  if identity_healthy "$err" "$es" "$out" "$os"; then
    echo "   $MARK (identity) rolled back."
    return 0
  fi
  echo "   $SVC did not come back cleanly after the rollback - restoring the patched file"
  atomic_install "$DP.$BAK-before-rollback-$STAMP" "$DP"
  [ -f "$WORK/$MOD.removed" ] && install -m 644 -o "$(stat -c %u "$DP")" -g "$(stat -c %g "$DP")" "$WORK/$MOD.removed" "$APP/$MOD"
  restart_ok "$SVC" 4 || true
  return 1
}

if [ "$MODE" = "--rollback" ]; then
  rc=0
  [ $WANT_I = 0 ] || rollback_identity || rc=1
  [ $WANT_Q = 0 ] || rollback_queue || rc=1
  exit $rc
fi

# ── dry run / pre-apply checks ─────────────────────────────────────────────
OKQ=1; OKI=1
if [ $WANT_Q = 1 ]; then test_queue || { OKQ=0; echo "   queue: tests FAILED"; }; fi
if [ $WANT_I = 1 ]; then test_identity || { OKI=0; echo "   identity: tests FAILED"; }; fi

echo "== checks against the live files (read only)"
if [ $WANT_Q = 1 ]; then
  if grep -q "$MARK" "$LUA"; then echo "   queue: already patched"
  else python3 "$KIT/patch_queue_lua.py" "$LUA" --check | sed 's/^ */   queue: /' || OKQ=0; fi
  [ -n "$LIBLUA" ] && lua_compile "$LUA" | sed 's/^ */   queue: live /' || true
  echo "   queue: calls up right now: $(calls_up) (safe either way: each call reads the script when it enters the queue)"
fi
if [ $WANT_I = 1 ]; then
  if grep -q "$MARK" "$DP"; then
    echo "   identity: already patched"
    cmp -s "$KIT/$MOD" "$APP/$MOD" && echo "   identity: $MOD up to date" || echo "   identity: $MOD differs from this kit (--apply refreshes it)"
  else
    python3 "$KIT/patch_dialplan_lead_identity.py" "$DP" --check | sed 's/^ */   identity: /' || OKI=0
  fi
  echo "   identity: other patches in dialplan_service.py: $(markers "$DP" | grep -v "^$MARK$" | tr '\n' ' ')"
  curl -fsS -m 3 "$DP_URL/health" >/dev/null && echo "   identity: $SVC answers on $DP_URL" || echo "   identity: WARNING - $SVC does not answer on $DP_URL right now"
fi

if [ "$MODE" != "--apply" ]; then
  echo
  if [ $OKQ = 1 ] && [ $OKI = 1 ]; then echo "Dry run passed - nothing changed. Re-run with --apply [queue|identity]."
  else echo "Dry run FAILED (queue ok=$OKQ identity ok=$OKI) - nothing changed."; exit 1; fi
  exit 0
fi

# ── apply ──────────────────────────────────────────────────────────────────
apply_queue() {
  echo "== queue: install"
  if grep -q "$MARK" "$LUA"; then echo "   already patched - nothing to do"; return 0; fi
  echo "   calls up right now: $(calls_up) - not affected (they keep the script they loaded)"
  cp -p "$LUA" "$LUA.$BAK-$STAMP"; echo "   backup: $LUA.$BAK-$STAMP"
  cp -p "$LUA" "$WORK/q-live.lua"
  python3 "$KIT/patch_queue_lua.py" "$WORK/q-live.lua" --apply | sed 's/^ */   /'
  lua_compile "$WORK/q-live.lua" >/dev/null || { echo "   the patched live copy does not compile - nothing changed"; return 1; }
  atomic_install "$WORK/q-live.lua" "$LUA"
  if lua_compile "$LUA" && grep -q "$MARK" "$LUA" && cmp -s "$LUA" "$WORK/q-live.lua" \
     && docker exec "$FS_CT" grep -q "$MARK" "$LUA"; then
    echo "   installed; the container sees it. Takes effect on the next call into a queue (no restart)."
    return 0
  fi
  echo "   post-install check failed - restoring the backup"
  atomic_install "$LUA.$BAK-$STAMP" "$LUA"
  return 1
}

apply_identity() {
  echo "== identity: install"
  local owner group err out es os
  owner=$(stat -c %u "$DP"); group=$(stat -c %g "$DP")
  err=$(pm2_field "$SVC" err); out=$(pm2_field "$SVC" out)
  if grep -q "$MARK" "$DP"; then
    if cmp -s "$KIT/$MOD" "$APP/$MOD"; then echo "   already patched and up to date"; probe_live || true; return 0; fi
    echo "   already patched - refreshing $MOD only"
    [ -f "$APP/$MOD" ] && cp -p "$APP/$MOD" "$APP/$MOD.$BAK-$STAMP"
    install -m 644 -o "$owner" -g "$group" "$KIT/$MOD" "$APP/$MOD"
  else
    cp -p "$DP" "$DP.$BAK-$STAMP"; echo "   backup: $DP.$BAK-$STAMP"
    cp -p "$DP" "$WORK/dp-live.py"
    python3 "$KIT/patch_dialplan_lead_identity.py" "$WORK/dp-live.py" --apply | sed 's/^ */   /'
    python3 -m py_compile "$WORK/dp-live.py"
    install -m 644 -o "$owner" -g "$group" "$KIT/$MOD" "$APP/$MOD"
    install -m 644 -o "$owner" -g "$group" "$KIT/$MOD_TEST" "$APP/$MOD_TEST"
    atomic_install "$WORK/dp-live.py" "$DP"
  fi
  echo "   calls up right now: $(calls_up)"
  es=$(log_size "$err"); os=$(log_size "$out")
  if identity_healthy "$err" "$es" "$out" "$os"; then
    echo "   installed."
    return 0
  fi
  echo "   $SVC failed after the install - restoring"
  if [ -f "$DP.$BAK-$STAMP" ]; then
    atomic_install "$DP.$BAK-$STAMP" "$DP"; rm -f "$APP/$MOD" "$APP/$MOD_TEST"
  fi
  [ -f "$APP/$MOD.$BAK-$STAMP" ] && cp -p "$APP/$MOD.$BAK-$STAMP" "$APP/$MOD"
  restart_ok "$SVC" 4 || true
  return 1
}

rc=0
if [ $WANT_Q = 1 ]; then
  if [ $OKQ = 1 ]; then apply_queue || rc=1; else echo "== queue: tests failed - not installed"; rc=1; fi
fi
if [ $WANT_I = 1 ]; then
  if [ $OKI = 1 ]; then apply_identity || rc=1; else echo "== identity: tests failed - not installed"; rc=1; fi
fi
[ $rc = 0 ] || { echo; echo "Something was not installed - see above. Parts are independent."; exit 1; }
echo
echo "Done. Test it (on-net; tenant 1788355756574, Campaign > Test Inbound, queue 6ad5ad43aef992403f3fe569):"
echo "  1. 8706 logged out everywhere (no phone registered); 1000 Ready in the campaign."
echo "  2. From another 695 tenant dial +16592427181."
echo "     Expect in freeswitch.log: 'MCM_INBOUND_DELIVERY_V2: no phone could ring [USER_NOT_REGISTERED]'"
echo "     then 'round 1, ringing 1 agent(s) offered next' and 1000's phone rings."
echo "     docker exec $FS_CT grep -a 'MCM_INBOUND_DELIVERY_V2' /var/log/freeswitch/freeswitch.log | tail"
echo "  3. Call from a number that is a lead of another campaign (e.g. a Progressive campaign's lead):"
echo "     the offer shows LEAD + that campaign. grep -a 'lead of another campaign' /root/.pm2/logs/$SVC-out.log | tail -3"
echo "Undo: bash $0 --rollback [queue|identity]   (identity BEFORE any rollback of $NEEDS)"
