#!/usr/bin/env bash
set -euo pipefail
cd /home/ucaas/mycountrymobile-web
test_dir=$(mktemp -d /tmp/unified-account-verification.XXXXXX)
for source_test in src/pages/settings/general/preferences-payload.test.ts src/pages/settings/basic-info/profile-photo-messages.test.ts; do
  output="$test_dir/$(basename "$source_test").cjs"
  node_modules/.bin/esbuild "$source_test" --bundle --platform=node --format=cjs --alias:@=./src '--define:import.meta.env={"MODE":"test"}' --inject:tests/browser-globals-stub.js --outfile="$output"
  node --test "$output"
done
node --test backend-patches/dnd-call-verification/frontend.test.cjs
python3 backend-patches/dnd-call-verification/test_call_plan.py backend-patches/dnd-call-verification/backend/dialplan_service.py
