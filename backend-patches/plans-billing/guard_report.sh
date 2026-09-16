#!/usr/bin/env bash
# What the plan guard would have refused, from the API log. Read-only.
#   bash guard_report.sh [lines]      default: last 20000 log lines
set -euo pipefail
N="${1:-20000}"
TMP="$(mktemp)"
cat > "$TMP" <<'PYEOF'
import sys, json, re, collections
would = collections.Counter(); absent = collections.Counter(); refused = collections.Counter()
by_company = collections.Counter(); routes = collections.Counter(); n = 0
pat = re.compile(r"planGuard: (report mode, would have refused|allowed, key not decided by the plan|refused) (\{.*\})")
for line in sys.stdin:
    m = pat.search(line)
    if not m:
        continue
    kind, payload = m.group(1), m.group(2)
    try:
        d = json.loads(payload)
    except Exception:
        continue
    n += 1
    key = str(d.get("key")) + "  (" + str(d.get("reason")) + ")"
    if kind.startswith("report"):
        would[key] += 1; by_company[str(d.get("company"))] += 1; routes[str(d.get("route"))] += 1
    elif kind.startswith("allowed"):
        absent[key] += 1
    else:
        refused[key] += 1
print(str(n) + " planGuard lines")
print("\nWOULD HAVE REFUSED (report mode) - by plan key:")
for k, v in would.most_common():
    print("  %6d  %s" % (v, k))
print("\n  by company:")
for c, v in by_company.most_common(15):
    print("  %6d  %s" % (v, c))
print("\n  by route:")
for r, v in routes.most_common(20):
    print("  %6d  %s" % (v, r))
print("\nALLOWED because the plan does not decide the key (absent / no tree):")
for k, v in absent.most_common():
    print("  %6d  %s" % (v, k))
if refused:
    print("\nREFUSED (enforce mode):")
    for k, v in refused.most_common():
        print("  %6d  %s" % (v, k))
PYEOF
ssh mcm-api-new "pm2 logs default-api --lines $N --nostream 2>/dev/null | grep 'planGuard:'" | python3 "$TMP"
rm -f "$TMP"
