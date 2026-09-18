#!/usr/bin/env bash
#
# Build the SPA as root (the only user who can read the env file) and deploy it
# through the guarded deploy script. One command, start to finish.
#
#   sudo bash scripts/root-build-and-deploy.sh            # build + report, no publish
#   sudo bash scripts/root-build-and-deploy.sh --apply    # build + publish
#
# WHY THIS EXISTS. vite.config.ts sets envDir=/etc/mycountrymobile-web, which is
# root-only. Build as anyone else and Vite finds no env file and says nothing:
# exit 0, a clean-looking bundle, tests green - but VITE_API_BASE_URL is empty, so
# every request goes to the page's own origin, nginx has no /api/ proxy, and the
# whole portal answers 405. That happened on 18 Sep. The fix is not "remember to
# build as root", it is this script plus the origin check in the deploy script.
#
# Do NOT build from /root/mycountrymobile-web. Checked 18 Sep: no 'origin' remote,
# branch 'master' at an unrelated commit, and its git status lists files under
# ../UCAAS/unified5 - it is a subdirectory of a different repository. The nginx
# vhost comment that points there is wrong.

set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENVDIR=/etc/mycountrymobile-web
APPLY=""
[ "${1:-}" = "--apply" ] && APPLY="--apply"

die() { echo; echo "STOPPING: $*"; exit 1; }
say() { echo; echo "== $* =="; }

echo "checkout: $HERE"
echo "mode:     $([ -n "$APPLY" ] && echo 'build + PUBLISH' || echo 'build + report only')"

say "1. running as root?"
[ "$(id -u)" = "0" ] || die "must run as root - only root can read $ENVDIR.
  sudo bash $0 ${APPLY:---apply}"
echo "   yes"

say "2. is the env file actually readable?"
# The check that would have prevented the outage. Vite will not complain, so we do.
if ! ls "$ENVDIR" >/dev/null 2>&1; then
  die "cannot read $ENVDIR even as root. Without it VITE_API_BASE_URL is empty and
  the build is silently broken. Fix the directory before building."
fi
ENVCOUNT=$(ls -A "$ENVDIR" 2>/dev/null | wc -l)
[ "$ENVCOUNT" -gt 0 ] || die "$ENVDIR is empty - there is no env for Vite to read."
echo "   readable, $ENVCOUNT entr$([ "$ENVCOUNT" = 1 ] && echo y || echo ies)"

say "3. building"
cd "$HERE" || die "cannot enter $HERE"
rm -rf dist
if ! npm run build; then
  chown -R ucaas:ucaas "$HERE/dist" "$HERE/node_modules/.vite" 2>/dev/null || true
  die "build failed - nothing was deployed"
fi

say "4. giving the build back to ucaas"
# Root just wrote into a ucaas-owned checkout. Hand it back so the normal user can
# rebuild later without hitting permission errors of our own making.
chown -R ucaas:ucaas "$HERE/dist" 2>/dev/null || true
chown -R ucaas:ucaas "$HERE/node_modules/.vite" 2>/dev/null || true
echo "   done"

say "5. handing over to the deploy script"
# It re-checks everything independently: that the build carries every backend
# origin the live bundle has, that the API can serve it, that nobody deployed
# underneath us, and that the site really serves the new bundle afterwards.
exec bash "$HERE/scripts/deploy-frontend.sh" $APPLY "$HERE/dist"
