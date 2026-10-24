#!/usr/bin/env bash
# Stage D (agent-day reports) web tests: the pure arithmetic of a day, the
# rows the Day/Breaks tabs and the Agent Status Summary put on the table, the
# CSV writer, the company time zone rule and the export-button rule.
# Plain node --test over esbuild bundles, the way the rest of tests/ runs.
#     bash tests/run-stage-d.sh
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="${TEST_BUILD_DIR:-tests/.build}"
mkdir -p "$OUT"
NODE22=/root/.nvm/versions/node/v22.23.2/bin
[ -d "$NODE22" ] && export PATH="$NODE22:$PATH"
ESBUILD="${ESBUILD:-./node_modules/.bin/esbuild}"
[ -x "$ESBUILD" ] || ESBUILD=/root/mycountrymobile-web/node_modules/.bin/esbuild

bundle() { # bundle <entry> <out> [extra esbuild args]
  local entry="$1" out="$2"; shift 2
  "$ESBUILD" "$entry" --bundle --platform=node --format=cjs --log-level=warning \
    --outfile="$OUT/$out" --alias:@=./src "$@"
}

bundle src/lib/agent-day.test.ts agent-day.test.cjs
bundle src/lib/agent-day-rows.test.ts agent-day-rows.test.cjs
bundle src/lib/csv-download.test.ts csv-download.test.cjs
bundle src/lib/company-time-zone.test.ts company-time-zone.test.cjs
bundle src/lib/report-export-rules.test.ts report-export-rules.test.cjs \
  --alias:@/context/user-context=./tests/workday-stubs/user-context.cjs
bundle src/lib/autofill-match.test.ts autofill-match.test.cjs
bundle src/lib/upstream-error-text.test.ts upstream-error-text.test.cjs
bundle src/lib/forwarding-people.test.ts forwarding-people.test.cjs
bundle src/lib/call-flow.test.ts call-flow.test.cjs

node --test "$OUT"/agent-day.test.cjs "$OUT"/agent-day-rows.test.cjs "$OUT"/csv-download.test.cjs \
  "$OUT"/company-time-zone.test.cjs "$OUT"/report-export-rules.test.cjs \
  "$OUT"/autofill-match.test.cjs "$OUT"/upstream-error-text.test.cjs "$OUT"/forwarding-people.test.cjs \
  "$OUT"/call-flow.test.cjs
