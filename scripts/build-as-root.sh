#!/usr/bin/env bash
#
# Build a DEPLOYABLE bundle, and hand the output directory back afterwards.
#
# Why building as root is necessary
# ---------------------------------
# vite.config.ts sets envDir=/etc/mycountrymobile-web, which is drwx------ root.
# Built as anyone else, vite finds no VITE_API_BASE_URL, prints no warning and
# EXITS 0 with a perfectly valid bundle whose every API call goes to the page's
# own origin. So a deployable build has to run as root.
#
# Why this wrapper exists
# -----------------------
# Root's vite run leaves dist/ owned by root:root. The 'ucaas' account is not in
# sudoers, so from that moment nobody can run `npm run build` again -- vite has
# to empty dist/ before it writes, and it gets EACCES on rmdir dist/assets. That
# is exactly what happened on 19 Sep 2026 at 13:52 and it blocked every build
# afterwards.
#
# Handing the directory back is the whole job of this script. It is not optional
# politeness: without it, one root build disables the build gate for everyone.
#
# Note it is the BUILD that does the damage, not the deploy. The 13:52 build was
# never deployed at all -- its bundle hash appears nowhere in
# /var/log/mcm-web-deploys.log -- so a hand-back that only ran at deploy time
# would have missed it. That is why this exists as well as the one in
# deploy-frontend.sh, not instead of it.
#
#   sudo bash scripts/build-as-root.sh
#
# The hand-back runs whether the build passed or failed, because a failed build
# still leaves root-owned files behind.

set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$HERE"

if [ "$(id -u)" != "0" ]; then
  echo "This must run as root, or the bundle comes out with no API origin:"
  echo "    sudo bash $0"
  exit 2
fi

# Who to give it back to: whoever invoked sudo, else the checkout's own owner.
OWNER="${SUDO_USER:-$(stat -c '%U' "$HERE")}"
GROUP="$(id -gn "$OWNER" 2>/dev/null || echo "$OWNER")"

echo "== building as root, output will be handed back to $OWNER:$GROUP =="
npm run build
STATUS=$?          # captured immediately, before the hand-back can overwrite it

echo
echo "== handing $HERE/dist back to $OWNER:$GROUP =="
if [ -e "$HERE/dist" ]; then
  if chown -R "$OWNER:$GROUP" "$HERE/dist"; then
    echo "   done: $(stat -c '%U:%G' "$HERE/dist")"
  else
    echo "   WARNING: chown failed. $OWNER will not be able to build again until"
    echo "   somebody runs: chown -R $OWNER:$GROUP $HERE/dist"
  fi
else
  echo "   no dist/ to hand back (the build did not get that far)"
fi

echo
if [ "$STATUS" = 0 ]; then
  echo "== build exited 0 =="
else
  echo "== build exited $STATUS - the bundle is NOT deployable =="
fi
exit $STATUS
