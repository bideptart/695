#!/usr/bin/env bash
#
# MCM_CAMPAIGN_DELIVERY_V1 (14 Oct 2026) - a Progressive lead that answers is
# delivered to the agent the dialer dialled it for; "Bring to my phone" works.
#
# The owner's report: "some user not receive the call ... if the lead answer
# the call the call are not back return to the some user and its showing the
# bring to my phone option ... 'Bringing <lead> to your phone..' and then the
# Dialing for your team interface are showing, the call is not connected."
#
# What the logs show (tenant 1788355756574, campaign 6acf81c965cc48dbac6f0a79,
# queue 6acf81c965cc48dbac6f0a63 = ext 3078, members 8706 and 1000):
#
#   1. The dialer and the queue disagreed about who is free. campaign-api held
#      1000 and dialled a lead for them (13:22:59, 13:26:25, 13:29:35). Each
#      lead answered and went to the queue, and the queue service (port 9006,
#      /opt/queue-agent-service) answered every poll with nobody:
#        "Round 1 of 2: Ringing 1 together: 8706"            (13:22:43)
#        "Nobody can take it right now - 1 on a call."      (13:23:06, 8706 busy)
#        "Nobody can take it right now - 1 on a break."     (13:26:30, 13:29:41)
#      campaign-api writes each campaign member's tier as level = their index
#      in the member list (8706 level 0, 1000 level 1). The queue widens one
#      level every 15 s, so 1000 was only offered after the lead had waited
#      15 s in hold music - nobody chose that; the campaign form has no tier.
#
#   2. "Bring to my phone" ran `uuid_transfer <lead> 1000 XML extension`. The
#      lead's leg carries sip_h_X-Outbound=1 (the dialer's carrier flag);
#      FreeSWITCH copied it onto the INVITE to 1000's browser, Kamailio took
#      its carrier branch ("forwarding request outbound"), skipped the browser
#      alias, failed to resolve "j9lg1t16mp.invalid" and answered 478. The
#      lead went to 1000's voicemail (13:23:15). The queue script never hit
#      this: it unsets sip_h_X-Outbound before it rings an agent.
#
# The fix, three parts (each backed up, checked and rolled back on its own):
#
#   queue   /opt/queue-agent-service/queue_agent_service.py
#           - a CAMPAIGN queue's tiers count as one ring: every member is
#             offered at once (the old level still orders one-at-a-time rings);
#             ordinary queues are untouched;
#           - GET /api/callcenter/queues/<queue>/deliverable (read only): who
#             the queue would ring for a caller arriving now, and why not the rest.
#           pm2 restart queue-agent-service
#
#   dialer  /var/www/prod/campaign-api/dist/mcm-ready-agents.cjs (helper only;
#           the bundle is NOT edited - it already calls this helper through
#           MCM_DIALER_READY_AGENTS_V1, which must be installed)
#           - once a tick the dialer asks the queue service the question above
#             and dials only for people the queue would ring: one rule, one
#             place. No endpoint (404) = no opinion (rules as before); the
#             service cannot be asked = nobody dialled this tick (the queue
#             could not ring the lead either).
#           pm2 restart campaign-api
#
#   esl     /opt/esl-manager/lib/index.js (+ src/controllers/CallController.ts
#           so a rebuild keeps it)
#           - a transfer to an extension / queue / IVR / department / voicemail
#             unsets sip_h_X-Outbound on the moved leg first. Transfers to an
#             outside number or to AI are untouched.
#           pm2 restart esl-manager
#
# Nothing in the database is written by this script.
#
# Usage, as root, when no call is waiting in a queue and nobody is mid-call
# (the queue service and the call manager restart; a waiting caller keeps
# hold music, but call control - hold lists, transfers - pauses for a few s):
#
#   bash server/services-104/apply-campaign-delivery.sh                 # dry run (tests + checks)
#   bash server/services-104/apply-campaign-delivery.sh --apply         # all three parts
#   bash server/services-104/apply-campaign-delivery.sh --apply queue   # one part (queue|dialer|esl)
#   bash server/services-104/apply-campaign-delivery.sh --rollback      # all three parts
#   bash server/services-104/apply-campaign-delivery.sh --rollback esl  # one part
#
# Rollback order and other patches:
#   - MCM_CAMPAIGN_TARGETED_V1 (apply-campaign-targeted.sh, 15 Oct) builds on
#     this: for an actual campaign caller it narrows "every member in the
#     first ring" to ONE agent - the one the dialler held for the lead. Roll
#     it back before this script's --rollback (either order works on the
#     queue file; without this script's queue part the dialler's /deliverable
#     check is gone).
#   - Each part's --rollback takes out exactly its own edit (patcher
#     --revert); only if that is impossible does it restore this script's
#     backup, refusing when that would drop a later patch.
#   - dialer: this part replaces the MCM_DIALER_READY_AGENTS_V1 helper with
#     the same helper plus the queue check (the kit's file in
#     dialer-ready-agents/ is the new one). Roll THIS part back before
#     apply-dialer-ready-agents.sh --rollback; after this part's rollback,
#     running apply-dialer-ready-agents.sh --apply re-installs the new helper.
#     The campaign-api bundle's other patches (MCM_DIALER_LIVE_PHONE_V1,
#     MCM_CAMPAIGN_CALLBACKS_V1, MCM_SCRIPT_ANSWERS_V1, MCM_SIP_CONTACT_V1,
#     MCM_SCRIPT_ANSWERS_REPORT_V1) are not touched.
#   - queue: install-phone-bundle.sh copies its own queue_agent_service.py
#     over the live one and so removes this part: run --apply queue again.
#   - esl: a rebuild of esl-manager from /opt/esl-manager/src keeps it (the
#     source is patched too, when it matches); a different lib/index.js
#     dropped in from elsewhere does not: run --apply esl again.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
KIT="$HERE/campaign-delivery"
READY="$HERE/dialer-ready-agents"
MARK=MCM_CAMPAIGN_DELIVERY_V1
STAMP=$(date -u +%Y%m%d-%H%M%S)

QAS=/opt/queue-agent-service/queue_agent_service.py
QAS_PORT_URL=http://127.0.0.1:9006
CAPI=/var/www/prod/campaign-api
CAPI_BUNDLE="$CAPI/dist/src/index.js"
HELPER="$CAPI/dist/mcm-ready-agents.cjs"
ESL=/opt/esl-manager
ESL_LIB="$ESL/lib/index.js"
ESL_SRC="$ESL/src/controllers/CallController.ts"

MODE="${1:-}"
shift || true
PARTS="${*:-queue dialer esl}"

[ "$(id -u)" = 0 ] || { echo "Run as root." >&2; exit 1; }
case "$MODE" in ""|--apply|--rollback) ;; *) echo "Usage: $0 [--apply|--rollback] [queue] [dialer] [esl]" >&2; exit 2;; esac
for p in $PARTS; do case "$p" in queue|dialer|esl) ;; *) echo "Unknown part: $p (queue, dialer, esl)" >&2; exit 2;; esac; done
want() { case " $PARTS " in *" $1 "*) return 0;; *) return 1;; esac; }

pm2_field() { # name field
  pm2 jlist | python3 -c "import json,sys
for p in json.load(sys.stdin):
    if p['name']=='$1':
        e=p['pm2_env']; print({'status':e.get('status'),'restarts':e.get('restart_time'),'err':e.get('pm_err_log_path','')}['$2']); break
else: print('missing')"
}
log_size() { [ -n "$1" ] && [ -f "$1" ] && stat -c %s "$1" || echo 0; }
new_lines() { [ -n "$1" ] && [ -f "$1" ] && tail -c +"$(( $2 + 1 ))" "$1" 2>/dev/null || true; }
# real_errors LOG SIZE: true when the new log lines carry a Python exception
# other than the KeyboardInterrupt pm2's restart causes in the old process.
real_errors() { new_lines "$1" "$2" | grep -E "[A-Za-z_.]+(Error|Exception)(:|$)" | grep -vq "KeyboardInterrupt"; }

# restart NAME SECONDS: restart, wait, and require online with no further restart.
restart_ok() {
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

newest_backup_without_mark() { # file
  local f
  for f in $(ls -t "$1".bak-delivery-2* 2>/dev/null); do
    grep -q "$MARK" "$f" || { echo "$f"; return 0; }
  done
  return 1
}

# ── queue ──────────────────────────────────────────────────────────────────
queue_check_live() {
  local body
  curl -fsS -m 3 "$QAS_PORT_URL/health" >/dev/null || { echo "   health check failed"; return 1; }
  body=$(curl -sS -m 3 "$QAS_PORT_URL/api/callcenter/queues/mcm-delivery-smoke/deliverable" || true)
  echo "$body" | grep -q "$MARK" || { echo "   GET .../deliverable did not answer: $body"; return 1; }
  echo "   GET .../deliverable answers ($body)"
}
queue_apply() {
  echo "== queue: $QAS"
  if grep -q "$MARK" "$QAS"; then echo "   already patched"; queue_check_live || true; return 0; fi
  local err size
  cp -p "$QAS" "$QAS.bak-delivery-$STAMP"; echo "   backup: $QAS.bak-delivery-$STAMP"
  python3 "$KIT/patch_queue_service.py" "$QAS" --apply
  err=$(pm2_field queue-agent-service err); size=$(log_size "$err")
  # A real failure is an exception from the new code (ImportError, NameError,
  # OSError ...). pm2 stops the OLD process with SIGINT, which prints a
  # "Traceback ... KeyboardInterrupt" on the way out - that is a clean stop,
  # and treating it as a failure rolled back a working apply on 15 Oct.
  if restart_ok queue-agent-service 4 && queue_check_live && ! real_errors "$err" "$size"; then
    return 0
  fi
  echo "   queue part failed - restoring"; new_lines "$err" "$size" | tail -5 | sed 's/^/     /'
  cp -p "$QAS.bak-delivery-$STAMP" "$QAS"; restart_ok queue-agent-service 3 || true
  return 1
}
queue_rollback() {
  echo "== queue: rollback"
  if ! grep -q "$MARK" "$QAS"; then echo "   not patched - nothing to do"; return 0; fi
  local tmp; tmp=$(mktemp -d); cp -p "$QAS" "$tmp/q.py"; cp -p "$(dirname "$QAS")/queue_exit.py" "$tmp/" 2>/dev/null || true
  if python3 "$KIT/patch_queue_service.py" "$tmp/q.py" --revert >/dev/null; then
    cp -p "$QAS" "$QAS.bak-delivery-before-rollback-$STAMP"; cp -p "$tmp/q.py" "$QAS"
    echo "   took the 3 edits out (current file kept as $QAS.bak-delivery-before-rollback-$STAMP)"
  else
    local b; b=$(newest_backup_without_mark "$QAS") || { echo "   cannot take the edits out and no clean backup - nothing changed"; rm -rf "$tmp"; return 1; }
    cp -p "$QAS" "$QAS.bak-delivery-before-rollback-$STAMP"; cp -p "$b" "$QAS"; echo "   restored $b"
  fi
  rm -rf "$tmp"
  restart_ok queue-agent-service 4
  curl -fsS -m 3 "$QAS_PORT_URL/health" >/dev/null && echo "   health ok"
}

# ── dialer (campaign-api helper) ───────────────────────────────────────────
dialer_apply() {
  echo "== dialer: $HELPER"
  if ! grep -q MCM_DIALER_READY_AGENTS_V1 "$CAPI_BUNDLE"; then
    echo "   campaign-api's bundle does not carry MCM_DIALER_READY_AGENTS_V1 - run apply-dialer-ready-agents.sh --apply first (it installs this same helper)."
    return 1
  fi
  if [ -f "$HELPER" ] && cmp -s "$READY/mcm-ready-agents.cjs" "$HELPER"; then echo "   already up to date"; return 0; fi
  local err size new
  [ -f "$HELPER" ] && cp -p "$HELPER" "$HELPER.bak-delivery-$STAMP" && echo "   backup: $HELPER.bak-delivery-$STAMP"
  install -m 0644 "$READY/mcm-ready-agents.cjs" "$HELPER.new"
  node -e "const h=require('$HELPER.new'); if(!h.DELIVERY_MARK||typeof h.gate!=='function') process.exit(1)" || { echo "   the new helper does not load - nothing changed"; rm -f "$HELPER.new"; return 1; }
  mv -f "$HELPER.new" "$HELPER"
  err=$(pm2_field campaign-api err); size=$(log_size "$err")
  if restart_ok campaign-api 12; then
    new=$(new_lines "$err" "$size" | grep -E "\[dialer\].*tick failed|mcm-ready-agents|Cannot find module" | grep -v "nobody is dialled for this tick" | head -5 || true)
    if [ -z "$new" ]; then
      echo "   no dialer tick errors in the first ticks"
      new=$(new_lines "$err" "$size" | grep "the queue service" | head -2 || true)
      [ -n "$new" ] && { echo "   WARNING - the dialer cannot ask the queue service, so it dials nobody (fail safe):"; echo "$new" | sed 's/^/     /'; }
      return 0
    fi
    echo "   the dialer logged errors after the restart:"; echo "$new" | sed 's/^/     /'
  fi
  echo "   dialer part failed - restoring the previous helper"
  if [ -f "$HELPER.bak-delivery-$STAMP" ]; then cp -p "$HELPER.bak-delivery-$STAMP" "$HELPER"; fi
  restart_ok campaign-api 8 || true
  return 1
}
dialer_rollback() {
  echo "== dialer: rollback"
  if [ ! -f "$HELPER" ] || ! grep -q "$MARK" "$HELPER"; then echo "   the helper does not carry $MARK - nothing to do"; return 0; fi
  local b; b=$(newest_backup_without_mark "$HELPER") || { echo "   no backup of the helper without $MARK - nothing changed"; return 1; }
  cp -p "$HELPER" "$HELPER.bak-delivery-before-rollback-$STAMP"; cp -p "$b" "$HELPER"
  node -e "require('$HELPER')"
  echo "   restored $b"
  restart_ok campaign-api 10
}

# ── esl (esl-manager) ──────────────────────────────────────────────────────
esl_apply() {
  echo "== esl: $ESL_LIB"
  if grep -q "$MARK" "$ESL_LIB"; then echo "   already patched"; return 0; fi
  cp -p "$ESL_LIB" "$ESL_LIB.bak-delivery-$STAMP"; echo "   backup: $ESL_LIB.bak-delivery-$STAMP"
  [ -f "$ESL_SRC" ] && cp -p "$ESL_SRC" "$ESL_SRC.bak-delivery-$STAMP"
  python3 "$KIT/patch_esl_transfer.py" "$ESL" --apply
  if ! node --check "$ESL_LIB"; then
    echo "   the patched build does not parse - restoring"; cp -p "$ESL_LIB.bak-delivery-$STAMP" "$ESL_LIB"
    [ -f "$ESL_SRC.bak-delivery-$STAMP" ] && cp -p "$ESL_SRC.bak-delivery-$STAMP" "$ESL_SRC"; return 1
  fi
  if restart_ok esl-manager 10; then return 0; fi
  echo "   esl part failed - restoring"
  cp -p "$ESL_LIB.bak-delivery-$STAMP" "$ESL_LIB"; [ -f "$ESL_SRC.bak-delivery-$STAMP" ] && cp -p "$ESL_SRC.bak-delivery-$STAMP" "$ESL_SRC"
  restart_ok esl-manager 8 || true
  return 1
}
esl_rollback() {
  echo "== esl: rollback"
  if ! grep -q "$MARK" "$ESL_LIB" && { [ ! -f "$ESL_SRC" ] || ! grep -q "$MARK" "$ESL_SRC"; }; then echo "   not patched - nothing to do"; return 0; fi
  cp -p "$ESL_LIB" "$ESL_LIB.bak-delivery-before-rollback-$STAMP"
  if ! python3 "$KIT/patch_esl_transfer.py" "$ESL" --revert; then
    local b; b=$(newest_backup_without_mark "$ESL_LIB") || { echo "   cannot take the edit out and no clean backup - nothing changed"; return 1; }
    cp -p "$b" "$ESL_LIB"; echo "   restored $b"
  fi
  node --check "$ESL_LIB"
  restart_ok esl-manager 8
}

# ── rollback ───────────────────────────────────────────────────────────────
if [ "$MODE" = "--rollback" ]; then
  rc=0
  # The dialer first: it asks the queue service, not the other way round.
  want dialer && { dialer_rollback || rc=1; }
  want queue && { queue_rollback || rc=1; }
  want esl && { esl_rollback || rc=1; }
  echo; [ $rc = 0 ] && echo "$MARK rolled back ($PARTS)." || echo "Rollback finished with problems - see above."
  exit $rc
fi

# ── tests (copies only; nothing live is touched) ───────────────────────────
echo "== tests"
TLOG=/tmp/mcm-campaign-delivery-tests-$STAMP.log
if python3 -m unittest "$KIT/test/test_queue_service.py" >"$TLOG" 2>&1 \
   && node --test "$KIT/test/esl-transfer.test.cjs" "$READY/test/ready-agents.test.cjs" "$READY/test/engine.test.cjs" >>"$TLOG" 2>&1; then
  echo "   pass (queue service: $(grep -oE 'Ran [0-9]+ tests' "$TLOG"); node: $(grep -E '^# pass' "$TLOG" | awk '{s+=$3} END {print s}') passed, $(grep -E '^# skipped' "$TLOG" | awk '{s+=$3} END {print s}') skipped)"
  rm -f "$TLOG"
else
  echo "   FAILED - nothing changed. See $TLOG"; exit 1
fi

echo "== checks against the live files (read only)"
if want queue; then
  if grep -q "$MARK" "$QAS"; then echo "   queue: already patched"; else python3 "$KIT/patch_queue_service.py" "$QAS" --check | sed 's/^/   queue: /'; fi
fi
if want dialer; then
  if ! grep -q MCM_DIALER_READY_AGENTS_V1 "$CAPI_BUNDLE"; then echo "   dialer: campaign-api lacks MCM_DIALER_READY_AGENTS_V1 - run apply-dialer-ready-agents.sh --apply first"
  elif [ -f "$HELPER" ] && cmp -s "$READY/mcm-ready-agents.cjs" "$HELPER"; then echo "   dialer: helper up to date"
  else echo "   dialer: helper differs from this kit - --apply replaces it (bundle patches on it: $(grep -oE 'MCM_[A-Z_]+_V[0-9]+' "$CAPI_BUNDLE" | sort -u | tr '\n' ' '))"; fi
fi
if want esl; then
  python3 "$KIT/patch_esl_transfer.py" "$ESL" --check | sed 's/^   /   esl: /'
fi

if [ "$MODE" != "--apply" ]; then
  echo
  echo "Dry run - nothing changed. Re-run with --apply (optionally naming parts: queue dialer esl)."
  exit 0
fi

rc=0
# The queue first, so its endpoint exists when the dialer starts asking.
want queue && { queue_apply || rc=1; }
want dialer && { dialer_apply || rc=1; }
want esl && { esl_apply || rc=1; }
echo
if [ $rc = 0 ]; then
  echo "Done ($PARTS). Watch it work:"
  echo "  pm2 logs campaign-api --lines 0 | grep -E 'MCM_CAMPAIGN_DELIVERY_V1|holding agent'"
  echo "  pm2 logs queue-agent-service --lines 0 | grep 'queue lookup'"
  echo "  curl -s $QAS_PORT_URL/api/callcenter/queues/<campaign queue id>/deliverable"
  echo "Undo: bash $0 --rollback [queue|dialer|esl]"
else
  echo "Some parts were not applied (each failed part was restored) - see above."
fi
exit $rc
