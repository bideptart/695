#!/usr/bin/env bash
# Tests for the 10 Sep dialer/skill-routing web fixes (T1, T2, T4, T9).
# Plain node --test over esbuild bundles, the way the rest of tests/ runs;
# nothing here needs a browser or a server. Run from the repo root:
#     bash tests/run-web-t1-t9.sh
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="${TEST_BUILD_DIR:-tests/.build}"
mkdir -p "$OUT"

bundle() { # bundle <entry> <out> [extra esbuild args]
  local entry="$1" out="$2"; shift 2
  npx esbuild "$entry" --bundle --platform=node --format=cjs --log-level=warning \
    --outfile="$OUT/$out" --alias:@=./src --loader:.json=json "$@"
}

# T1: the wizard's dates in the campaign's zone (src/lib/campaign-dates.ts)
bundle src/lib/campaign-dates.test.ts campaign-dates.test.cjs
# T4: the server's per-row rejections (src/lib/upload-row-errors.ts)
bundle src/lib/upload-row-errors.test.ts upload-row-errors.test.cjs
# T4: the lead sample file and the dialog's column copy
bundle tests/lead-upload.test.ts lead-upload.test.cjs
# T2: the Review step rendered with react-dom/server
bundle tests/campaign-review.test.tsx campaign-review.test.cjs --jsx=automatic \
  --alias:@/services/api=./tests/campaign-stubs/api.cjs
# T9: the Skill coverage card and the Skill match filter
bundle tests/skill-coverage.test.tsx skill-coverage.test.cjs --jsx=automatic \
  --alias:@/services/api=./tests/campaign-stubs/api.cjs \
  --alias:@/lib/utils=./tests/campaign-stubs/utils.cjs \
  --alias:@/components/activity-list/activity-list=./tests/campaign-stubs/activity-list.cjs

node --test "$OUT"/campaign-dates.test.cjs "$OUT"/upload-row-errors.test.cjs \
  "$OUT"/lead-upload.test.cjs "$OUT"/campaign-review.test.cjs "$OUT"/skill-coverage.test.cjs
