#!/usr/bin/env bash
set -euo pipefail

EXPECTED_HOST="104.194.8.181"
TARGET="/opt/fs-xml-api-1.2.5/dialplan_service.py"
SOURCE="$(cd "$(dirname "$0")" && pwd)/dialplan_service.py"
EXPECTED_SOURCE_SHA="73aca71c10463d4e26dccb83f1c7ef78aa39a461e7f3725a7404142c3c1a0c26"
KNOWN_PREDEPLOY_SHA="bc34c79b7aab0c1740638478f6a5b418ff411987713984281737c5b6f2cd44e7"

if ! ip -o -4 addr show | grep -q " ${EXPECTED_HOST}/"; then
  echo "Refusing: this installer is only for the verified Unified switch ${EXPECTED_HOST}." >&2
  exit 1
fi

source_sha="$(sha256sum "$SOURCE" | awk '{print $1}')"
if [[ "$source_sha" != "$EXPECTED_SOURCE_SHA" ]]; then
  echo "Refusing: packaged source hash does not match the reviewed build." >&2
  exit 1
fi

current_sha="$(sha256sum "$TARGET" | awk '{print $1}')"
if [[ "$current_sha" == "$EXPECTED_SOURCE_SHA" ]]; then
  echo "Already installed."
  exit 0
fi
if [[ "$current_sha" != "$KNOWN_PREDEPLOY_SHA" ]]; then
  echo "Refusing: live source changed since review (${current_sha}). Rebase and retest." >&2
  exit 1
fi

stamp="$(date -u +%Y%m%d-%H%M%S)"
cp -a "$TARGET" "${TARGET}.bak-central-office-policy-${stamp}"
python3 -m py_compile "$SOURCE"
install -o root -g root -m 0644 "$SOURCE" "$TARGET"
systemctl restart fs-xml-api
systemctl is-active --quiet fs-xml-api
http_code="$(curl --silent --show-error --max-time 5 http://127.0.0.1:9000/ \
  -o /dev/null -w '%{http_code}')"
[[ "$http_code" == "404" ]]
echo "Installed central office policy reader (${EXPECTED_SOURCE_SHA})."
