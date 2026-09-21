#!/usr/bin/env bash
# C7 -- READ ONLY. Reports what is on the host and changes nothing.
#
#   ./verify-c7.sh                 # against the live path on this host
#   ./verify-c7.sh /some/other/UserController.js
#
# It runs no mysql, restarts nothing and writes nothing. Run it on 181 over
# ssh, or locally against a copy.
set -uo pipefail

TARGET="${1:-/var/www/prod/default-api/dist/controllers/UserController.js}"
MARKER="MCM_C7_DELETE_KEEPS_ROUTING_V1"

echo "host            $(hostname) $(hostname -I 2>/dev/null | awk '{print $1}')"
echo "target          ${TARGET}"

if [ ! -f "${TARGET}" ]; then
    echo "result          MISSING -- no file at that path"
    exit 3
fi

echo "md5             $(md5sum "${TARGET}" | awk '{print $1}')"
echo "mtime           $(date -u -r "${TARGET}" '+%Y-%m-%dT%H:%M:%SZ')"

if grep -q "${MARKER}" "${TARGET}"; then
    echo "patch           PRESENT (${MARKER})"
else
    echo "patch           ABSENT"
fi

# The defect, stated as a search. A zero here is only meaningful beside the
# control below, which must be non-zero on any real UserController.js.
DESTRUCTIVE=$(grep -c 'forward_call_actions: null' "${TARGET}")
CONTROL=$(grep -c 'user_uuid: null' "${TARGET}")
echo "forward_call_actions: null occurrences   ${DESTRUCTIVE}   <- 0 is the fixed state"
echo "control: user_uuid: null occurrences     ${CONTROL}   <- must be > 0, or the search above is broken"

if [ "${CONTROL}" -eq 0 ]; then
    echo "result          INCONCLUSIVE -- the control found nothing, so the zero above proves nothing"
    exit 4
fi

echo "lane P anchor   $(grep -c 'cleanupDeletedUserReferences' "${TARGET}") occurrence(s)  <- must stay 1"

if command -v node >/dev/null 2>&1; then
    if node --check "${TARGET}" >/dev/null 2>&1; then
        echo "node --check    pass"
    else
        echo "node --check    FAIL"
    fi
fi

# A patch on disk is not a patch in the running process.
if command -v pm2 >/dev/null 2>&1; then
    echo ""
    echo "The process must be NEWER than the file above. Compare by hand:"
    pm2 jlist 2>/dev/null | node -e '
        let raw = ""; process.stdin.on("data", (d) => (raw += d)).on("end", () => {
            try {
                for (const app of JSON.parse(raw)) {
                    if (!/default-api/i.test(app.name || "")) continue;
                    const up = app.pm2_env && app.pm2_env.pm_uptime;
                    console.log("  " + app.name + "  started " + (up ? new Date(up).toISOString() : "unknown"));
                }
            } catch (e) { console.log("  (could not read pm2 list)"); }
        });
    ' 2>/dev/null || echo "  (could not read pm2 list)"
fi

echo ""
if grep -q "${MARKER}" "${TARGET}" && [ "${DESTRUCTIVE}" -eq 0 ]; then
    echo "result          PATCHED ON DISK. This does NOT mean the running process has it."
else
    echo "result          NOT PATCHED"
fi
