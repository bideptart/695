#!/usr/bin/env bash
# Publish the super-admin portal with the company Manage drawer (admin-unified.mycountrymobile.com).
#
#   bash backend-patches/admin-company-ops-104-131/deploy-portal.sh            # preflight (default)
#   bash backend-patches/admin-company-ops-104-131/deploy-portal.sh --apply    # back up, publish, verify
#
# The build is /home/ucaas/wt-portal-support-line/dist, branch admin-portal/feat/company-ops:
# the live portal source + Companies search by user email and the Manage drawer for the
# admin/company-ops API, visible Manage button, row selection and bulk actions. Superset-checked 28 Sep: 0 live UI strings lost.
set -euo pipefail
MCM_PATCH_DRY='--check'
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
CHECK=0; [ "${1:-}" = "--check" ] && CHECK=1
R=${MCM_API_HOST:-mcm-backend-new}; LIVE=/var/www/admin-unified/dist
BUILD=${PORTAL_BUILD:-/home/ucaas/wt-portal-support-line/dist}
EXPECT_LIVE=2b26bc4aa2c4   # the live portal the Number Stock purchase build (f6558dd) was superset-checked against (28 Sep)
tree() { find . -type f | LC_ALL=C sort | xargs md5sum | md5sum | cut -c1-12; }
echo "== 1. preflight"
[ -f "$BUILD/index.html" ] || { echo "no build at $BUILD"; exit 1; }
NOW=$(ssh "$R" "cd $LIVE && find . -type f | LC_ALL=C sort | xargs md5sum | md5sum | cut -c1-12")
echo "   live portal fingerprint: $NOW (compared build against $EXPECT_LIVE)"
[ "$NOW" = "$EXPECT_LIVE" ] || { echo "STOP: the live portal changed since the comparison - re-run the superset check first"; exit 1; }
echo "   build entry: $(grep -oE 'index-[A-Za-z0-9_-]+\.js' $BUILD/index.html | head -1); live entry: $(ssh "$R" "grep -oE 'index-[A-Za-z0-9_-]+\.js' $LIVE/index.html | head -1")"
[ "$CHECK" = 1 ] && { echo "== --check: nothing written. Re-run with --apply."; exit 0; }
STAMP=$(date -u +%Y%m%d-%H%M%S)
echo "== 2. back up and publish"
ssh "$R" "cp -a $LIVE ${LIVE}.bak-$STAMP && echo '   backup: ${LIVE}.bak-$STAMP'"
rsync -a --delete "$BUILD"/ "$R:$LIVE/"
echo "== 3. verify: the host serves exactly the build"
A=$(cd "$BUILD" && tree); B=$(ssh "$R" "cd $LIVE && find . -type f | LC_ALL=C sort | xargs md5sum | md5sum | cut -c1-12")
echo "   build $A, live $B"; [ "$A" = "$B" ] || { echo "FAIL: mismatch - restoring"; ssh "$R" "rsync -a --delete ${LIVE}.bak-$STAMP/ $LIVE/"; exit 1; }
echo "== done. Roll back: ssh $R 'rsync -a --delete ${LIVE}.bak-$STAMP/ $LIVE/'"
