#!/usr/bin/env bash
# Rebuilds the two artifacts the IVR kit installs, from pinned inputs, and
# checks them against SHA256SUMS. Nothing live is touched: everything happens in
# throwaway containers (removed by exact name) and in the output folder given.
#
#   bash build.sh /root/UCAAS/ivr-fix-artifacts
#
#   fs-configuration-manager  built from ./src with the pinned Go image. The
#                             build is reproducible (-trimpath, no VCS stamp, empty
#                             build id), so the same source always gives the same
#                             sha256, and the pin in SHA256SUMS proves the binary
#                             is this source and nothing else.
#   ffmpeg                    the static ffmpeg 7.1 binary from BtbN/FFmpeg-Builds,
#                             a FIXED dated release (ffmpeg-pin.env). The archive
#                             and the publisher's checksums.sha256 are downloaded
#                             into the output folder, the archive is verified
#                             against the publisher's file and our pin, and only
#                             bin/ffmpeg is extracted and checked against the pinned
#                             binary sha256. Nothing is installed if a check fails.
#                             No package is installed on the host.
#                             (Documented fallback: copy /ffmpeg out of
#                             mwader/static-ffmpeg:7.1.1@sha256:11a44711684c0b9f754c047dcd64235b8b52deab251bd0e0a86f22faa160749c;
#                             it ships no publisher checksum, so the kit refuses it.)
#
# Needs docker and, the first time, network access to pull the Go image, the Go
# modules listed in src/go.sum (verified by go against go.sum) and the ffmpeg
# archive from github.com. Existing files that fail their check are never
# replaced: build.sh stops and says which one to delete.
set -euo pipefail
OUT=${1:?usage: build.sh <output-dir>}
HERE=$(cd "$(dirname "$0")" && pwd)
GO_IMAGE="golang:1.23.12-alpine@sha256:383395b794dffa5b53012a212365d40c8e37109a626ca30d6151c8348d380b5f"
mkdir -p "$OUT"
WORK=$(mktemp -d /tmp/ivrfix-build.XXXXXX)
cleanup() { docker rm -fv ivrfix-gobuild >/tmp/ivrfix-build-cleanup.log 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT

cp -a "$HERE/src" "$WORK/src"
mkdir -p "$WORK/gopath" "$WORK/out"
echo "== building fs-configuration-manager (tests first)"
docker run --rm --name ivrfix-gobuild \
  -v "$WORK/src:/src" -v "$WORK/gopath:/go" -v "$WORK/out:/out" -w /src \
  -e CGO_ENABLED=0 -e GOOS=linux -e GOARCH=amd64 -e GOFLAGS=-mod=readonly \
  "$GO_IMAGE" sh -c 'go vet ./... && go test ./... && go build -trimpath -buildvcs=false -ldflags="-s -w -buildid=" -o /out/fs-configuration-manager .'
install -m 0755 "$WORK/out/fs-configuration-manager" "$OUT/fs-configuration-manager"

pin() { sed -n "s/^$1=//p" "$HERE/ffmpeg-pin.env" | head -1; }
fetch() {  # fetch <url> <dest>: download beside the destination, never over an existing file
  [ ! -e "$2" ] || return 0
  echo "   downloading $1"
  curl -fsSL --proto '=https' --tlsv1.2 --retry 3 --connect-timeout 20 --max-time 900 -o "$2.part" "$1" || { rm -f "$2.part"; die_fetch "$1"; }
  mv -f "$2.part" "$2"
}
die_fetch() { echo "STOPPING: could not download $1" >&2; exit 1; }

echo "== ffmpeg: fixed BtbN release $(pin FFMPEG_TAG)"
fetch "$(pin FFMPEG_CHECKSUMS_URL)" "$OUT/$(pin FFMPEG_CHECKSUMS_FILE)"
fetch "$(pin FFMPEG_ARCHIVE_URL)" "$OUT/$(pin FFMPEG_ARCHIVE)"
# An existing file that fails is never overwritten: delete it yourself if you mean to.
bash "$HERE/verify-ffmpeg.sh" "$OUT" archive
if [ ! -e "$OUT/ffmpeg" ]; then
  tar -xJOf "$OUT/$(pin FFMPEG_ARCHIVE)" "$(pin FFMPEG_MEMBER)" >"$WORK/ffmpeg"
  [ "$(sha256sum "$WORK/ffmpeg" | cut -d' ' -f1)" = "$(pin FFMPEG_BIN_SHA256)" ] \
    || { echo "STOPPING: the extracted ffmpeg does not match the pinned binary sha256; nothing installed" >&2; exit 1; }
  install -m 0755 "$WORK/ffmpeg" "$OUT/ffmpeg"
fi
bash "$HERE/verify-ffmpeg.sh" "$OUT" all

echo "== verifying against SHA256SUMS"
(cd "$OUT" && sha256sum -c "$HERE/SHA256SUMS")
