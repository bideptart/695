#!/usr/bin/env bash
# Draws the plans and add-ons screens in a real browser against stand-in data,
# at 380, 768 and 1440 pixels wide, and checks the layout (render.cjs).
#
#   bash admin-portal/tests/render/run.sh [output directory]
#   ONLY=12,17 bash admin-portal/tests/render/run.sh        # some scenarios
#   WIDTHS=1280,1366 bash admin-portal/tests/render/run.sh  # some widths
#
# Every scenario is drawn at 380, 768, 1024, 1100, 1280, 1366, 1440 and 1920
# pixels wide: a phone, a tablet, and the laptop widths at which the navigation
# is on screen beside the page. The whole run takes about a quarter of an hour.
#
# What it needs, and why it is not part of `npm run test`:
#   - docker, and the image $PLAYWRIGHT_IMAGE (a browser cannot start on this
#     host directly);
#   - a folder holding playwright-core of the SAME version as the image, in
#     $PLAYWRIGHT_MODULES (the back office does not depend on Playwright; the
#     customer portal's node_modules has it).
#
# It builds the working tree in a temporary copy with a stand-in API origin
# (http://api.standin.invalid) baked in, so the build it draws can never be
# mistaken for, or reach, a real API. Every request the screens make is
# answered inside the browser from tests/render/fixtures.cjs. It signs in to
# nothing and touches no served site.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP="$(cd "$HERE/../.." && pwd)"
OUT="${1:-${TMPDIR:-/tmp}/admin-portal-render}"
PLAYWRIGHT_IMAGE="${PLAYWRIGHT_IMAGE:-mcr.microsoft.com/playwright:v1.55.0-noble}"
PLAYWRIGHT_MODULES="${PLAYWRIGHT_MODULES:-$APP/node_modules}"

[ -d "$PLAYWRIGHT_MODULES/playwright-core" ] || { echo "STOPPING: no playwright-core in $PLAYWRIGHT_MODULES. Set PLAYWRIGHT_MODULES to a node_modules folder that has it (the same version as $PLAYWRIGHT_IMAGE)." >&2; exit 2; }
[ -d "$APP/node_modules/vite" ] || { echo "STOPPING: $APP/node_modules is not installed. Run npm ci there first." >&2; exit 2; }
command -v docker >/dev/null || { echo "STOPPING: docker is not available here." >&2; exit 2; }

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/app" "$OUT"
( cd "$APP" && tar --exclude=./node_modules --exclude=./dist --exclude=./tests/build -cf - . ) | tar -xf - -C "$WORK/app"
ln -s "$APP/node_modules" "$WORK/app/node_modules"
printf 'VITE_API_BASE_URL=http://api.standin.invalid\nVITE_API_BASE_URL_DUP=http://api.standin.invalid\nVITE_WEB_APP_URL=http://portal.standin.invalid\n' > "$WORK/app/.env.render"
echo "== building the working tree with a stand-in API origin"
( cd "$WORK/app" && npx --no-install vite build --mode render ) > "$WORK/build.log" 2>&1 || { tail -30 "$WORK/build.log"; echo "STOPPING: the build failed." >&2; exit 1; }
grep -q 'api.standin.invalid' "$WORK/app/dist/assets/"index-*.js || { echo "STOPPING: the build does not carry the stand-in API origin." >&2; exit 1; }

echo "== drawing the screens ($PLAYWRIGHT_IMAGE)"
docker run --rm --network none --ipc=host \
  -v "$WORK/app/dist:/dist:ro" -v "$HERE:/render:ro" -v "$PLAYWRIGHT_MODULES:/pw/node_modules:ro" -v "$OUT:/out" \
  -e DIST=/dist -e OUT=/out -e PLAYWRIGHT=/pw/node_modules -e ONLY="${ONLY:-}" -e WIDTHS="${WIDTHS:-}" \
  "$PLAYWRIGHT_IMAGE" node /render/render.cjs
