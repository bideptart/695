#!/usr/bin/env bash
# S9 - dependency scan. "Clean, or every finding accepted in writing with a
# named owner."
#
# WHAT IS AND IS NOT POSSIBLE ON 215, checked with `which` rather than assumed:
#   npm audit        present  (npm 10.9.8) - used
#   pip-audit        absent            }   the Python repos are scanned by
#   safety           absent            }   listing their dependencies instead,
#                                          which is an inventory, not a scan
#   govulncheck/go   absent   - the Go services cannot be scanned here at all
#   trivy            absent   - no container scan
# Nothing is installed to close those gaps: this lane does not add global
# packages. The gaps are reported as gaps.
#
# `npm audit` reaches the npm registry. It installs nothing.
#
# HOST: 134.119.214.215. Nothing here touches 104.194.8.181.
#
# Run: bash tests/platform/s9-dependency-scan.sh

. "$(dirname "${BASH_SOURCE[0]}")/lib/common.sh"

banner "S9" "dependency and container scan, and what could not be scanned here"

npm_audit() { # npm_audit <label> <dir>
  local label="$1" dir="$2"
  echo "--- ${label} -------------------------------------------------"
  echo "    ${dir}"
  if [ ! -f "${dir}/package.json" ]; then
    not_testable "${label}: no package.json" "a checkout with dependencies"
    return
  fi
  local json="${PA10_EVIDENCE}/s9-$(basename "$dir").json"
  ( cd "$dir" && npm audit --json ) > "$json" 2>/dev/null
  if [ ! -s "$json" ]; then
    not_testable "${label}: npm audit produced nothing" "network access to the npm registry"
    return
  fi
  python3 - "$json" "$label" <<'PY'
import json, sys
path, label = sys.argv[1], sys.argv[2]
try:
    d = json.load(open(path))
except Exception as e:
    print(f"    could not read the audit output: {e}"); sys.exit(0)
meta = d.get("metadata", {}).get("vulnerabilities", {})
order = ["critical", "high", "moderate", "low", "info"]
counts = {k: meta.get(k, 0) for k in order}
print("    " + "  ".join(f"{k}={counts[k]}" for k in order)
      + f"   total={meta.get('total', sum(counts.values()))}")
vulns = d.get("vulnerabilities", {})
rows = []
for name, v in vulns.items():
    sev = v.get("severity", "?")
    via = v.get("via", [])
    titles = sorted({x.get("title", "") for x in via if isinstance(x, dict)})
    rows.append((order.index(sev) if sev in order else 9, sev, name,
                 "; ".join(t for t in titles if t)[:90],
                 "yes" if v.get("fixAvailable") else "no"))
rows.sort()
for _, sev, name, title, fix in rows[:40]:
    print(f"      {sev:9} {name:32} fix={fix:3} {title}")
if len(rows) > 40:
    print(f"      ... and {len(rows) - 40} more packages")
PY
  local CRIT HIGH
  CRIT="$(python3 -c "import json;d=json.load(open('$json'));print(d.get('metadata',{}).get('vulnerabilities',{}).get('critical',0))" 2>/dev/null || echo x)"
  HIGH="$(python3 -c "import json;d=json.load(open('$json'));print(d.get('metadata',{}).get('vulnerabilities',{}).get('high',0))" 2>/dev/null || echo x)"
  check "${label}: no critical advisories" "${CRIT}" "0" "$PA10_215"
  check "${label}: no high advisories" "${HIGH}" "0" "$PA10_215"
  echo
}

npm_audit "platform-api" "$PLATFORM_API"
npm_audit "default-api (via the admin gate worktree)" "$ADMIN_GATE"
npm_audit "admin-portal console" "$CONSOLE"

echo "--- CONTROL: npm audit can find something when there is ---------"
echo "  A throwaway project pinned to a package with a published advisory."
echo "  Without this, three clean results prove only that audit is silent."
CTL="$(mktemp -d /tmp/pa10-s9-control-XXXX)"
cat > "${CTL}/package.json" <<'JSON'
{ "name": "pa10-s9-control", "version": "1.0.0", "private": true,
  "dependencies": { "lodash": "4.17.15", "minimist": "0.0.8" } }
JSON
( cd "$CTL" && npm install --package-lock-only --no-audit --no-fund >/dev/null 2>&1 \
  && npm audit --json > "${PA10_EVIDENCE}/s9-control.json" 2>/dev/null )
CTOT="$(python3 -c "import json;d=json.load(open('${PA10_EVIDENCE}/s9-control.json'));print(d.get('metadata',{}).get('vulnerabilities',{}).get('total',0))" 2>/dev/null || echo 0)"
if [ "${CTOT:-0}" -ge 1 ]; then
  check "the control project reports advisories, so the scanner works" "${CTOT} found" "${CTOT} found" "$PA10_215"
else
  check "the control project reports advisories" "0 found" "at least 1" "$PA10_215"
  echo "  The scanner is silent even on packages with known advisories."
  echo "  Treat every clean result above as unproven."
fi
rm -rf "$CTL"

echo
echo "--- The Python repositories ------------------------------------"
for repo in "$METERING" "$DIALPLAN"; do
  echo "    $(basename "$repo"): $(ls "${repo}"/requirements*.txt 2>/dev/null | head -1 || echo 'no requirements file')"
  if [ -x "${repo}/.venv/bin/pip" ]; then
    echo "      installed into its venv:"
    "${repo}/.venv/bin/pip" list --format=freeze 2>/dev/null | sed 's/^/        /'
  fi
done
not_testable "a real vulnerability scan of the Python dependencies" \
  "pip-audit or safety on 215 (neither is installed), or the same list run through one elsewhere"

echo
echo "--- The Go services --------------------------------------------"
echo "    call-manager-api and fs-xml-api are Go. Per"
echo "    /home/ucaas/pa3-delivery/DEPLOY-fs-xml-api.md they are only present"
echo "    on 215 as git bundles, and \`which go\` returns nothing here."
not_testable "govulncheck over call-manager-api and fs-xml-api" \
  "a Go toolchain on 215, the bundles unpacked, and credentials for the private Bitbucket module main.go imports"

echo
echo "--- Containers -------------------------------------------------"
not_testable "a container image scan" \
  "trivy or grype on 215; neither is installed, and the six containers that matter run on 181, which this lane may not scan"

verdict "S9"
