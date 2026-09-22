#!/usr/bin/env bash
# Section 12.2's precondition, not a test.
#
# The pack says, about load testing: "default-api had 173 restarts in 24 hours
# and campaign-api 264 in 25 hours, with a 58 MB error log. Establish why those
# restarts happen before load testing, or the results will not mean anything."
#
# This reads those numbers again today so the owner can see whether the
# precondition has been met. READ ONLY: `pm2 jlist` and `ls -la` on the log
# files. It never opens a log, never restarts anything, and never sends load.
#
# Run: bash tests/platform/baseline-181.sh

. "$(dirname "${BASH_SOURCE[0]}")/lib/common.sh"
SSH_HOST="${PA10_SSH_181:-mcm-api-new}"

banner "12.2-baseline" "why a load number measured on 181 would not mean anything yet"
echo " Read FROM: ${PA10_215} over ssh"
echo " Read ON:   ${PA10_181}   (pm2 jlist and ls -la only)"
echo

JSON="${PA10_EVIDENCE}/baseline-181-pm2.json"
timeout 120 ssh -o BatchMode=yes -o ConnectTimeout=10 "$SSH_HOST" 'pm2 jlist 2>/dev/null' > "$JSON" 2>/dev/null

if [ ! -s "$JSON" ]; then
  check "pm2 jlist returned something" "nothing" "a process list" "$PA10_181"
  verdict "12.2-baseline"; exit $?
fi

# TWO samples, because one cannot give a rate. pm2's restart_time is the count
# since pm2 started managing the process; pm_uptime is when it LAST restarted.
# Dividing one by the other is arithmetic that looks like a rate and is not -
# an earlier version of this script did exactly that and reported 71 restarts
# an hour for a service that had in fact been up for 3.7 hours. The delta
# between two samples is the only honest rate available from here.
GAP="${PA10_BASELINE_GAP:-180}"
echo "--- Sampling twice, ${GAP} seconds apart -------------------------"
sleep "$GAP"
JSON2="${PA10_EVIDENCE}/baseline-181-pm2-second.json"
timeout 120 ssh -o BatchMode=yes -o ConnectTimeout=10 "$SSH_HOST" 'pm2 jlist 2>/dev/null' > "$JSON2" 2>/dev/null

echo
echo "--- Restart counts, worst first --------------------------------"
python3 - "$JSON" "$JSON2" "$GAP" <<'PY'
import json, sys, datetime
a = {p.get("name"): p for p in json.load(open(sys.argv[1]))}
try:
    b = {p.get("name"): p for p in json.load(open(sys.argv[2]))}
except Exception:
    b = {}
gap = float(sys.argv[3])
now = datetime.datetime.now().timestamp() * 1000
rows = []
for name, p in a.items():
    env = p.get("pm2_env", {})
    up = env.get("pm_uptime")
    hours = (now - up) / 3600000 if up else None
    first = env.get("restart_time", 0)
    second = b.get(name, {}).get("pm2_env", {}).get("restart_time", first)
    rows.append((first, name, env.get("status"), hours, second - first))
rows.sort(reverse=True)
print(f"    {'restarts':>8}  {'in window':>9}  {'/hour':>7}  {'h since last':>12}  status      name")
for total, name, status, hours, delta in rows:
    per = f"{delta * 3600 / gap:.1f}" if delta else "0.0"
    hs = f"{hours:.1f}" if hours else "-"
    print(f"    {total:>8}  {delta:>9}  {per:>7}  {hs:>12}  {str(status):10}  {name}")
print()
print(f"    services: {len(rows)}   restarts counted in the {gap:.0f}s window: "
      f"{sum(r[4] for r in rows)}")
print("    'restarts' is pm2's lifetime count. 'in window' is what actually")
print("    happened while this script watched. Only the second is a rate.")
PY

TOP="$(python3 -c "
import json,sys
p=json.load(open('$JSON'))
m=max(p,key=lambda x:x.get('pm2_env',{}).get('restart_time',0))
print(m.get('pm2_env',{}).get('restart_time',0))")"

echo
echo "--- Error and output logs, sizes only --------------------------"
timeout 120 ssh -o BatchMode=yes -o ConnectTimeout=10 "$SSH_HOST" \
  'ls -la /root/.pm2/logs/*error*.log 2>/dev/null | sort -k5 -n -r | head -15' 2>/dev/null | sed 's/^/    /'
echo
echo "    [host: ${PA10_181}]  Sizes only. No log content was read."

WINDOW="$(python3 -c "
import json
a={p['name']:p['pm2_env'].get('restart_time',0) for p in json.load(open('$JSON'))}
try: b={p['name']:p['pm2_env'].get('restart_time',0) for p in json.load(open('${PA10_EVIDENCE}/baseline-181-pm2-second.json'))}
except Exception: b=a
print(sum(max(0,b.get(k,v)-v) for k,v in a.items()))" 2>/dev/null || echo 0)"

# The service that matters is NOT the one with the biggest lifetime total - it
# is the one that restarted MOST RECENTLY among those that restart at all. The
# first version of this check picked the biggest total, which was campaign-api
# at 266 and 308 minutes of uptime, and passed - while default-api sat on 226
# restarts having started 60 minutes earlier. Youngest uptime, not biggest count.
RESTARTY="${PA10_BASELINE_MIN_RESTARTS:-10}"
YOUNGEST="$(python3 -c "
import json, time
p=[x for x in json.load(open('$JSON'))
   if x['pm2_env'].get('restart_time',0) >= $RESTARTY and x['pm2_env'].get('pm_uptime')]
if not p:
    print('none 0 999999')
else:
    y=max(p,key=lambda x:x['pm2_env']['pm_uptime'])
    mins=(time.time()*1000-y['pm2_env']['pm_uptime'])/60000
    print(f\"{y['name']} {y['pm2_env'].get('restart_time',0)} {mins:.0f}\")" 2>/dev/null || echo "? ? -1")"
W_NAME="$(echo "$YOUNGEST" | awk '{print $1}')"
W_COUNT="$(echo "$YOUNGEST" | awk '{print $2}')"
W_MINS="$(echo "$YOUNGEST" | awk '{print $3}')"

echo
echo "--- What this means for section 12.2 ---------------------------"
echo "  Highest lifetime restart count on the box: ${TOP}
  Most recently restarted service that restarts at all: ${W_NAME} (${W_COUNT} lifetime)"
echo "  That process last started ${W_MINS} minutes ago"
echo "  Restarts observed while this script watched (${GAP}s): ${WINDOW}"
echo "  Read at $(date -u '+%Y-%m-%d %H:%M:%S UTC') on ${PA10_181}"

# THE TEST. An observation window this short cannot tell "stopped" from
# "bursty", so it is not allowed to be the evidence on its own. A build-up is
# only credible if BOTH are true: nothing moved in the window, AND the busiest
# service has been up long enough that a burst would have shown.
SETTLE_MINS="${PA10_BASELINE_SETTLE_MINS:-120}"
if [ "${WINDOW:-0}" -ge 1 ]; then
  check "nothing restarted on 181 during the observation window" "${WINDOW}" "0" "$PA10_181"
  amber "  Something is restarting right now."
elif [ "${W_MINS%.*}" -lt "$SETTLE_MINS" ] 2>/dev/null; then
  check "the service that restarts most recently has been up at least ${SETTLE_MINS} minutes" \
        "${W_MINS} minutes" "at least ${SETTLE_MINS}" "$PA10_181"
  amber "  ${W_NAME} restarted ${W_MINS} minutes ago and carries ${W_COUNT}"
  amber "  lifetime restarts. A quiet ${GAP}-second window after a fresh start"
  amber "  is not evidence that the restarts have stopped - it is evidence"
  amber "  that this script looked between bursts. This is exactly the"
  amber "  mistake D-PA10-1 caught: a reading of 183 at 12:42 on 22 Sep was"
  amber "  read as 'the storm has stopped', and the same counter was 226"
  amber "  fifty minutes later."
else
  check "nothing restarted on 181 during the observation window" "0" "0" "$PA10_181"
  check "the service that restarts most recently has been up at least ${SETTLE_MINS} minutes" \
        "${W_MINS} minutes" "${W_MINS} minutes" "$PA10_181"
  amber "  Even then this is not a clean bill of health: the lifetime counts"
  amber "  above and the 60 MB error log say these services HAVE restarted,"
  amber "  and the pack asks WHY. Nothing here answers that."
fi

echo
echo "--- The only honest way to settle this -------------------------"
echo "  Sample pm2 on a timer for a full day and keep the series. Two"
echo "  readings minutes apart cannot separate 'stopped' from 'bursty', and"
echo "  no load figure taken on 181 means anything until the series exists."
echo "  This harness does not install a timer on a live box; the owner's"
echo "  developer should."
echo
echo "  Either way this lane load-tested ${PA10_215} and not 181, which is"
echo "  what pack section 12.4 requires."

verdict "12.2-baseline"
