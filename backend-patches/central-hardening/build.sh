#!/usr/bin/env bash
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
OUT="$HERE/rollout"
ESBUILD="$ROOT/node_modules/.bin/esbuild"
API_SOURCE="${API_SOURCE:?set dependency-only API_SOURCE for the TypeScript compiler}"
mkdir -p "$OUT/dist/services" "$OUT/dist/helpers" "$OUT/dist/middlewares"
for name in policyRegistry settingsHierarchy policyResponse SettingsHierarchyService; do
  node "$HERE/compile.cjs" "$ROOT/backend-patches/central-office-policy/default-api/src/services/$name.ts" "$OUT/dist/services/$name.js"
done
for name in PropagationAuditService propagationHealth ProjectionVerificationService; do
  node "$HERE/compile.cjs" "$ROOT/backend-patches/propagation-dashboard/backend/$name.ts" "$OUT/dist/services/$name.js"
done
cp "$ROOT/backend-patches/default-api/audit-trail/helpers/auditRedaction.js" "$OUT/dist/helpers/"
cp "$ROOT/backend-patches/default-api/audit-trail/helpers/auditDiff.js" "$OUT/dist/helpers/"
cp "$ROOT/backend-patches/default-api/audit-trail/middlewares/AuditTrail.js" "$OUT/dist/middlewares/"
cp "$ROOT/backend-patches/default-api/audit-trail/services/AuditLogService.js" "$OUT/dist/services/"
"$ESBUILD" "$ROOT/backend-patches/company-settings/default-api/src/helpers/companyRuleFlags.ts" --platform=node --format=cjs --target=node18 --outfile="$OUT/dist/helpers/companyRuleFlags.js" --log-level=warning
TYPE_WORK="$(mktemp -d /tmp/central-hardening-types.XXXXXX)"
mkdir -p "$TYPE_WORK/services" "$TYPE_WORK/helpers"
cp "$ROOT/backend-patches/central-office-policy/default-api/src/services/"{policyRegistry,settingsHierarchy,policyResponse}.ts "$TYPE_WORK/services/"
cp "$ROOT/backend-patches/propagation-dashboard/backend/propagationHealth.ts" "$TYPE_WORK/services/"
cp "$ROOT/backend-patches/company-settings/default-api/src/helpers/companyRuleFlags.ts" "$TYPE_WORK/helpers/"
"$API_SOURCE/node_modules/.bin/tsc" --noEmit --strict --skipLibCheck --target es2020 --module commonjs "$TYPE_WORK/services/"*.ts
find "$OUT/dist" -name '*.js' -exec node --check {} \;
HARDENING_DIST="$OUT/dist" node --test "$HERE/tests/"*.test.cjs
node --test "$ROOT/backend-patches/default-api/audit-trail/tests/"*.test.cjs
MCM_WEB="$ROOT" API_SOURCE="$API_SOURCE" bash "$ROOT/backend-patches/central-office-policy/tests/run.sh"
cp "$HERE/expected-live.json" "$HERE/install.cjs" "$OUT/"
(cd "$OUT" && find dist -name '*.js' -type f -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS)
echo "Reviewed incremental bundle: $OUT"
