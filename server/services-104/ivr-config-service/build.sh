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
#   ffmpeg                    the static ffmpeg 7.1.1 binary copied out of the
#                             pinned mwader/static-ffmpeg image. No package is
#                             installed on the host.
#
# Needs docker and, the first time, network access to pull the two images and
# the Go modules listed in src/go.sum (verified by go against go.sum).
set -euo pipefail
OUT=${1:?usage: build.sh <output-dir>}
HERE=$(cd "$(dirname "$0")" && pwd)
GO_IMAGE="golang:1.23.12-alpine@sha256:383395b794dffa5b53012a212365d40c8e37109a626ca30d6151c8348d380b5f"
FFMPEG_IMAGE="mwader/static-ffmpeg:7.1.1@sha256:11a44711684c0b9f754c047dcd64235b8b52deab251bd0e0a86f22faa160749c"
mkdir -p "$OUT"
WORK=$(mktemp -d /tmp/ivrfix-build.XXXXXX)
cleanup() { docker rm -fv ivrfix-gobuild ivrfix-ffmpeg-extract >/tmp/ivrfix-build-cleanup.log 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT

cp -a "$HERE/src" "$WORK/src"
mkdir -p "$WORK/gopath" "$WORK/out"
echo "== building fs-configuration-manager (tests first)"
docker run --rm --name ivrfix-gobuild \
  -v "$WORK/src:/src" -v "$WORK/gopath:/go" -v "$WORK/out:/out" -w /src \
  -e CGO_ENABLED=0 -e GOOS=linux -e GOARCH=amd64 -e GOFLAGS=-mod=readonly \
  "$GO_IMAGE" sh -c 'go vet ./... && go test ./... && go build -trimpath -buildvcs=false -ldflags="-s -w -buildid=" -o /out/fs-configuration-manager .'
install -m 0755 "$WORK/out/fs-configuration-manager" "$OUT/fs-configuration-manager"

echo "== extracting static ffmpeg"
docker create --name ivrfix-ffmpeg-extract "$FFMPEG_IMAGE" >"$WORK/cid"
docker cp ivrfix-ffmpeg-extract:/ffmpeg "$WORK/ffmpeg"
docker rm -fv ivrfix-ffmpeg-extract >"$WORK/rm.log"
install -m 0755 "$WORK/ffmpeg" "$OUT/ffmpeg"

echo "== verifying against SHA256SUMS"
(cd "$OUT" && sha256sum -c "$HERE/SHA256SUMS")
