#!/usr/bin/env bash
# Supply-chain check for the static ffmpeg. Reads ffmpeg-pin.env next to it.
#
#   verify-ffmpeg.sh <artifact-dir> [archive|binary|all]     (default: all)
#
#   archive  the publisher's checksum file is the pinned one, it lists the
#            archive with the pinned sha256, and the archive on disk has it
#   binary   <artifact-dir>/ffmpeg has the pinned sha256
#   all      both
#
# Exit 0 only when every requested check passes. Reads files; changes nothing.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
DIR=${1:?usage: verify-ffmpeg.sh <artifact-dir> [archive|binary|all]}
WHAT=${2:-all}
pin() { sed -n "s/^$1=//p" "$HERE/ffmpeg-pin.env" | head -1; }
fail() { echo "FFMPEG SUPPLY CHECK FAILED: $*" >&2; exit 1; }
sum() { sha256sum "$1" | cut -d' ' -f1; }

ARCHIVE=$(pin FFMPEG_ARCHIVE); ARCHIVE_SHA=$(pin FFMPEG_ARCHIVE_SHA256)
CKFILE=$(pin FFMPEG_CHECKSUMS_FILE); CK_SHA=$(pin FFMPEG_CHECKSUMS_SHA256)
BIN_SHA=$(pin FFMPEG_BIN_SHA256)
for v in "$ARCHIVE" "$ARCHIVE_SHA" "$CKFILE" "$CK_SHA" "$BIN_SHA"; do [ -n "$v" ] || fail "ffmpeg-pin.env is incomplete"; done

check_archive() {
  [ -f "$DIR/$CKFILE" ] || fail "publisher checksum file $DIR/$CKFILE is missing"
  [ -f "$DIR/$ARCHIVE" ] || fail "archive $DIR/$ARCHIVE is missing"
  [ "$(sum "$DIR/$CKFILE")" = "$CK_SHA" ] || fail "$CKFILE is not the pinned publisher checksum file"
  # The publisher's line for this archive, matched on the exact file name.
  local line pub
  line=$(grep -E "^[0-9a-f]{64}  \*?${ARCHIVE//./\\.}\$" "$DIR/$CKFILE" || true)
  [ "$(printf '%s\n' "$line" | grep -c .)" = 1 ] || fail "$CKFILE does not list $ARCHIVE exactly once"
  pub=${line%% *}
  [ "$pub" = "$ARCHIVE_SHA" ] || fail "the publisher lists a different sha256 for $ARCHIVE than the pinned one"
  [ "$(sum "$DIR/$ARCHIVE")" = "$pub" ] || fail "$ARCHIVE does not match the publisher's sha256 ($pub)"
  echo "   ffmpeg archive $ARCHIVE matches the publisher's checksum file (sha256 $pub)"
}
check_binary() {
  [ -f "$DIR/ffmpeg" ] || fail "$DIR/ffmpeg is missing"
  [ "$(sum "$DIR/ffmpeg")" = "$BIN_SHA" ] || fail "$DIR/ffmpeg does not match the pinned binary sha256 ($BIN_SHA)"
  echo "   ffmpeg binary matches the pinned sha256 ($BIN_SHA)"
}
case "$WHAT" in
  archive) check_archive ;;
  binary)  check_binary ;;
  all)     check_archive; check_binary ;;
  *) fail "unknown check '$WHAT'" ;;
esac
