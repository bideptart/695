#!/usr/bin/env bash
set -euo pipefail

build=/tmp/unified-central-final.adZIlm
live=/home/mycountrymobile-web/dist
expected=2887038fc48e287d720d1c87fc2cc238d409abe67e7058eeaba8f06d548a2098

test "$(id -u)" = 0
test -s "$build/index.html"
grep -q 'built in' "$build/build.log"
test "$(sha256sum "$live/index.html" | cut -d ' ' -f1)" = "$expected"
nginx -t

backup=$(mktemp -d /home/mycountrymobile-web/.central-profile-backup.XXXXXX)
cp -a "$live" "$backup/dist"
echo "BACKUP=$backup/dist"

# Keep previous hashed assets for existing open tabs and straightforward
# rollback. Publish index.html last, by atomic rename in the same directory.
rsync -a --checksum --chmod=D755,F644 --exclude=index.html --exclude=build.log "$build/" "$live/"
chmod --reference="$backup/dist" "$live"
cp "$build/index.html" "$live/.index-central-profile-next.html"
chmod 644 "$live/.index-central-profile-next.html"
mv "$live/.index-central-profile-next.html" "$live/index.html"
cmp "$build/index.html" "$live/index.html"
sha256sum "$live/index.html"
echo FRONTEND_DEPLOY_OK
