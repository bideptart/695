#!/usr/bin/env bash
# C14 -- READ ONLY. Reports what is on the host and changes nothing.
#
#   ./verify-c14.sh                 # against the live path on this host
#   ./verify-c14.sh /some/other/index.js
#
# It runs no mysql, restarts nothing and writes nothing.
set -uo pipefail

TARGET="${1:-/var/www/prod/default-api/dist/controllers/Roles/index.js}"
MARKER="MCM_C14_RESERVED_ROLE_NAMES_V1"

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

# The word, as a search. The zero is only meaningful beside the control.
RESERVED=$(grep -c 'SUPER ADMIN' "${TARGET}")
CONTROL=$(grep -c 'is the name of a built-in role' "${TARGET}")
echo "SUPER ADMIN occurrences                  ${RESERVED}   <- 1 is the fixed state"
echo "control: built-in refusal occurrences    ${CONTROL}   <- must be > 0, or the search above is broken"

if [ "${CONTROL}" -eq 0 ]; then
    echo "result          INCONCLUSIVE -- the control found nothing, so the zero above proves nothing"
    exit 4
fi

echo "upsertCustomRole  $(grep -c 'upsertCustomRole' "${TARGET}") occurrence(s)  <- must stay 1"

if command -v node >/dev/null 2>&1; then
    if node --check "${TARGET}" >/dev/null 2>&1; then
        echo "node --check    pass"
    else
        echo "node --check    FAIL"
    fi
fi

echo ""
if grep -q "${MARKER}" "${TARGET}" && [ "${RESERVED}" -ge 1 ]; then
    echo "result          PATCHED ON DISK. This does NOT mean the running process has it."
else
    echo "result          NOT PATCHED"
fi
