#!/usr/bin/env bash
set -euo pipefail

EXPECTED_HOST="104.194.8.181"
ROOT="$(cd "$(dirname "$0")" && pwd)"
STAMP="$(date -u +%Y%m%d-%H%M%S)"
API="/var/www/prod/default-api/dist"

if ! ip -o -4 addr show | grep -q " ${EXPECTED_HOST}/"; then
  echo "Refusing: this installer is only for the verified Unified runtime ${EXPECTED_HOST}." >&2
  exit 1
fi

(cd "$ROOT" && sha256sum -c SHA256SUMS)

api_changed=0
fs_changed=0

install_reviewed() {
  local source="$1" target="$2" base_sha="$3" kind="$4"
  local wanted current
  wanted="$(sha256sum "$source" | awk '{print $1}')"
  current="$(sha256sum "$target" | awk '{print $1}')"
  if [[ "$current" == "$wanted" ]]; then return; fi
  if [[ "$current" != "$base_sha" ]]; then
    echo "Refusing: ${target} changed since review (${current})." >&2
    exit 1
  fi
  cp -a "$target" "${target}.bak-central-media-${STAMP}"
  install -o root -g root -m 0644 "$source" "$target"
  if [[ "$kind" == "api" ]]; then api_changed=1; else fs_changed=1; fi
}

install_reviewed "$ROOT/default-api/controllers/CallTranscribe/index.js" \
  "$API/controllers/CallTranscribe/index.js" \
  "f8f22ebffa817d53aecae74369a20070b924db868310d49f897280debb44e6f7" api
install_reviewed "$ROOT/default-api/controllers/VoicemailProcess/index.js" \
  "$API/controllers/VoicemailProcess/index.js" \
  "1b4453c2bcdc9996c0542e95c39db74218a8559d0609821fd480e2cdc042bf36" api
install_reviewed "$ROOT/default-api/services/SitePolicyService.js" \
  "$API/services/SitePolicyService.js" \
  "9211a74f2a605880f718ac0142a9c8c906987ac61c686bff04d6d632127cb246" api
install_reviewed "$ROOT/default-api/routers/internalRoute.js" \
  "$API/routers/internalRoute.js" \
  "2dcf432f28217064fd8b603f298e1041bab00cbaa3081fad17e004d7be09ebec" api
install_reviewed "$ROOT/fs-xml-api/dialplan_service.py" \
  "/opt/fs-xml-api-1.2.5/dialplan_service.py" \
  "73aca71c10463d4e26dccb83f1c7ef78aa39a461e7f3725a7404142c3c1a0c26" fs

lua_target="/etc/freeswitch/scripts/verify-voicemail-pin.lua"
lua_wanted="$(sha256sum "$ROOT/freeswitch/verify-voicemail-pin.lua" | awk '{print $1}')"
if [[ -e "$lua_target" ]]; then
  lua_current="$(sha256sum "$lua_target" | awk '{print $1}')"
  if [[ "$lua_current" != "$lua_wanted" ]]; then
    echo "Refusing: ${lua_target} exists with unreviewed content." >&2
    exit 1
  fi
else
  install -o root -g root -m 0644 "$ROOT/freeswitch/verify-voicemail-pin.lua" "$lua_target"
fi

if [[ ! -s /etc/freeswitch/.voicemail-pin-pepper ]]; then
  umask 077
  openssl rand -hex 32 > /etc/freeswitch/.voicemail-pin-pepper
fi
chmod 0600 /etc/freeswitch/.voicemail-pin-pepper

node --check "$API/controllers/CallTranscribe/index.js"
node --check "$API/controllers/VoicemailProcess/index.js"
node --check "$API/services/SitePolicyService.js"
node --check "$API/routers/internalRoute.js"
python3 -m py_compile /opt/fs-xml-api-1.2.5/dialplan_service.py

if [[ "$api_changed" == "1" ]]; then pm2 restart default-api; fi
if [[ "$fs_changed" == "1" ]]; then systemctl restart fs-xml-api; fi

pm2 jlist | node -e '
let text=""; process.stdin.on("data",d=>text+=d).on("end",()=>{
  const app=JSON.parse(text).find(p=>p.name==="default-api");
  if (!app || app.pm2_env.status!=="online") process.exit(1);
});'
systemctl is-active --quiet fs-xml-api
[[ "$(curl -sS -o /dev/null -w '%{http_code}' --max-time 5 \
  -X POST -H 'Content-Type: application/json' --data '{}' \
  http://127.0.0.1:3000/api/internal/voicemail-mark-seen)" == "401" ]]
[[ "$(curl -sS --max-time 5 http://127.0.0.1:9000/health)" == "OK" ]]

echo "Central media policy installed and healthy. Backup stamp: ${STAMP}"
