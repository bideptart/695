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

echo
echo "--- What this means for section 12.2 ---------------------------"
echo "  Highest lifetime restart count on the box: ${TOP}"
echo "  Restarts observed while this script watched: ${WINDOW}"
if [ "${WINDOW:-0}" -ge 1 ]; then
  amber "  Something is still restarting right now. A load figure measured"
  amber "  against 181 would be measuring the restarts, not the load. The"
  amber "  pack's precondition is NOT met."
  check "nothing restarted on 181 during the observation window" "${WINDOW}" "0" "$PA10_181"
else
  check "nothing restarted on 181 during the observation window" "0" "0" "$PA10_181"
  amber "  A quiet window is not a clean bill of health: the lifetime counts"
  amber "  above and the 60 MB error log say these services HAVE been"
  amber "  restarting. The pack asks why, and this does not answer it."
fi
echo
echo "  Either way this lane load-tested ${PA10_215} and not 181, which is"
echo "  what pack section 12.4 requires."

verdict "12.2-baseline"
