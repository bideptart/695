#!/usr/bin/env bash
# Throwaway nginx:1.24.0 (same version as live) serving a COPY of the patched
# 695-api.conf against in-container stub upstreams that echo the URI they get.
# No network (--network none). Cleaned up by exact container name.
#
# usage: nginx-container-test.sh <patched 695-api.conf copy> <snippet> <cors-map.conf> [raw-replay-file]
set -euo pipefail
CONF="$1"; SNIP="$2"; CORS="$3"; RAW="${4:-}"
IMG=nginx:1.24.0
NAME="mcm-mediafix-nginx-$$"
W="$(mktemp -d)"
cleanup() { docker rm -f "$NAME" >"$W/.rm.log" 2>&1 || true; rm -rf "$W"; }
trap cleanup EXIT

docker image inspect "$IMG" >"$W/.img.log" 2>&1 || docker pull -q "$IMG" >"$W/.pull.log"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=695api.mycountrymobile.com" \
  -keyout "$W/key.pem" -out "$W/cert.pem" >"$W/.ssl.log" 2>&1
# The copy: same text, cert paths and the include path pointed into the container.
sed -e 's#ssl_certificate_key .*#ssl_certificate_key /t/key.pem;#' \
    -e 's#ssl_certificate .*#ssl_certificate /t/cert.pem;#' \
    -e 's#include /etc/nginx/snippets/695-media-path-guard.conf;#include /t/695-media-path-guard.conf;#' \
    "$CONF" > "$W/695-api.conf"
cp "$SNIP" "$W/695-media-path-guard.conf"; cp "$CORS" "$W/cors.conf"
[ -n "$RAW" ] && cp "$RAW" "$W/raw.tsv" && chmod 644 "$W/raw.tsv"
cat > "$W/nginx.conf" <<'NG'
events {}
http {
  access_log off;
  error_log /tmp/ng-error.log warn;
  map $http_upgrade $connection_upgrade { default upgrade; '' close; }
  include /t/cors.conf;
  server { listen 127.0.0.1:3000; location / { return 200 "UP3000 $request_uri\n"; } }
  server { listen 127.0.0.1:3003; location / { return 200 "UP3003 $request_uri\n"; } }
  server { listen 127.0.0.1:4500; location / { return 200 "UP4500 $request_uri\n"; } }
  server { listen 127.0.0.1:9100; location / { return 200 "UP9100 $request_uri\n"; } }
  server { listen 127.0.0.1:9101; location / { return 200 "UP9101 $request_uri\n"; } }
  include /t/695-api.conf;
}
NG
chmod -R a+rX "$W"
docker run -d --name "$NAME" --network none -v "$W:/t:ro" "$IMG" nginx -c /t/nginx.conf -g 'daemon off;' >"$W/.run.log"
sleep 1
docker exec "$NAME" nginx -t -c /t/nginx.conf 2>&1 | sed 's/^/  [container nginx -t] /'

req() { # method host target -> "status body"
  docker exec "$NAME" curl -sk -o /tmp/b -w '%{http_code}' -X "$1" --resolve "$2:443:127.0.0.1" \
    --request-target "$3" "https://$2/" ; printf ' '; docker exec "$NAME" sh -c 'head -c 300 /tmp/b' | tr '\n' ' '
}
PASS=0; FAIL=0
expect() { # name method host target want_status [want_body_prefix]
  local out st body; out="$(req "$2" "$3" "$4")"; st="${out%% *}"; body="${out#* }"
  if [ "$st" = "$5" ] && { [ -z "${6:-}" ] || [ "${body%% }" = "$6" ] || [[ "$body" == "$6"* ]]; }; then
    PASS=$((PASS+1)); printf '  ok   %-58s -> %s\n' "$1" "$st"
  else
    FAIL=$((FAIL+1)); printf '  FAIL %-58s -> %s (want %s %s)\n' "$1" "$st" "$5" "${6:-}"
  fi
}
A=695api.mycountrymobile.com; U=00000000-0000-4000-8000-000000000000; T=11111111-1111-4111-8111-111111111111
echo "traversal forms (must be 400):"
expect "A ..%2F"                  GET $A "/api/media/direct/$U/fax/..%2F..%2F$T%2Frecording%2Fx.wav" 400
expect "A %2e%2e%2f"              GET $A "/api/media/direct/$U/fax/%2e%2e%2f%2e%2e%2f$T%2frecording%2fx.wav" 400
expect "A %2E%2E%2F upper"        GET $A "/api/media/direct/$U/fax/%2E%2E%2F%2E%2E%2F$T%2Frecording%2Fx.wav" 400
expect "A double %252e%252e%252f" GET $A "/api/media/direct/$U/fax/%252e%252e%252f$T%252frecording%252fx.wav" 400
expect "A mixed %252e%252e%2f"    GET $A "/api/media/direct/$U/fax/%252e%252e%2f$T%2frecording%2fx.wav" 400
expect "A ..%5c"                  GET $A "/api/media/direct/$U/fax/..%5c..%5c$T%5crecording%5cx.wav" 400
expect "A raw backslash"          GET $A "/api/media/direct/$U/fax/..\\..\\$T\\recording\\x.wav" 400
expect "A raw ../"                GET $A "/api/media/direct/$U/fax/../../$T/recording/x.wav" 400
expect "A absolute %2fetc"        GET $A "/api/media/direct/$U/fax/%2fetc%2fpasswd" 400
expect "A video_recording ..%2F"  GET $A "/api/media/direct/$U/video_recording/..%2F..%2F$T%2Frecording%2Fx.wav" 400
expect "B default ..%2F"          GET $A "/api/media/default/recording/..%2F..%2F$T%2Frecording%2Fx.wav" 400
expect "B default type ..%2F"     GET $A "/api/media/default/..%2F$T/x.wav" 400
expect "C own-uuid ..%2F"         GET $A "/api/media/$U/greeting/..%2F..%2F$T%2Fgreeting%2Fx.mp3" 400
expect "C type %2e%2e"            GET $A "/api/media/$U/%2e%2e/x.wav" 400
expect "case /API/MEDIA"          GET $A "/API/MEDIA/direct/$U/fax/..%2Fx.wav" 400
expect "slash run //api//media"   GET $A "//api//media/direct/$U/fax/..%2fx.wav" 400
expect "OPTIONS traversal"        OPTIONS $A "/api/media/direct/$U/fax/..%2Fx.wav" 400
expect "POST upload ..%2f"        POST $A "/api/media/upload/url/..%2f" 400
echo "legitimate shapes (must reach default-api unchanged):"
expect "recording uuid.wav"       GET $A "/api/media/$U/recording/$T.wav" 200 "UP3000 /api/media/$U/recording/$T.wav"
expect "recording ts json"        GET $A "/api/media/$U/recording/1697450000123_$T.json" 200 "UP3000 /api/media/$U/recording/1697450000123_$T.json"
expect "stock default mp3"        GET $A "/api/media/default/recording/mcm-default-vm-default.mp3" 200 "UP3000 /api/media/default/recording/mcm-default-vm-default.mp3"
expect "profile png"              GET $A "/api/media/$U/profile/1697450000123-avatar.png" 200 "UP3000 /api/media/$U/profile/1697450000123-avatar.png"
expect "greeting mp3"             GET $A "/api/media/$U/greeting/$T.mp3" 200 "UP3000 /api/media/$U/greeting/$T.mp3"
expect "direct fax pdf"           GET $A "/api/media/direct/$U/fax/fax_1697450000.pdf" 200 "UP3000 /api/media/direct/$U/fax/fax_1697450000.pdf"
expect "direct video mp4"         GET $A "/api/media/direct/$U/video_recording/room-1_2026-10-16T10-00-00.mp4" 200 "UP3000 /api/media/direct/$U/video_recording/room-1_2026-10-16T10-00-00.mp4"
expect "single dot names"         GET $A "/api/media/$U/recording/a.b.c.wav" 200 "UP3000 /api/media/$U/recording/a.b.c.wav"
expect "query keeps %2F"          GET $A "/api/media/$U/recording/x.wav?r=a%2Fb" 200 "UP3000 /api/media/$U/recording/x.wav?r=a%2Fb"
expect "POST upload url"          POST $A "/api/media/upload/url" 200 "UP3000 /api/media/upload/url"
expect "DELETE delete"            DELETE $A "/api/media/delete" 200 "UP3000 /api/media/delete"
expect "OPTIONS preflight"        OPTIONS $A "/api/media/$U/recording/$T.wav" 204
echo "other locations / server blocks (must be untouched):"
expect "non-media %2F still passes" GET $A "/api/user/x%2Fy" 200 "UP3000 /api/user/x%2Fy"
expect "/api/mediax not matched"  GET $A "/api/mediax/..%2f" 200 "UP3000 /api/mediax/..%2f"
expect "park location"            GET $A "/api/park/lots" 200 "UP9101 /api/park/lots"
expect "recording-control loc"    GET $A "/api/internal/recording-control/x" 200 "UP9100 /api/internal/recording-control/x"
expect "695socket block untouched" GET 695socket.mycountrymobile.com "/api/media/direct/$U/fax/..%2Fx" 200 "UP3003 /api/media/direct/$U/fax/..%2Fx"
expect "695ai block untouched"    GET 695ai.mycountrymobile.com "/api/media/..%2Fx" 200 "UP4500 /api/media/..%2Fx"

if [ -n "$RAW" ]; then
  echo "replay of logged /api/media requests through this nginx (names not printed):"
  docker exec "$NAME" sh -c '
    n=0; agree=0; dis=0
    while IFS="	" read -r m p pred; do
      n=$((n+1))
      st=$(curl -sk -o /tmp/rb -w "%{http_code}" -X "$m" --resolve 695api.mycountrymobile.com:443:127.0.0.1 --request-target "$p" https://695api.mycountrymobile.com/)
      if [ "$st" = "400" ]; then got=1; else got=0; fi
      if [ "$got" = "$pred" ]; then agree=$((agree+1)); else dis=$((dis+1)); fi
      [ "$got" = 1 ] && b=$((${b:-0}+1))
    done < /t/raw.tsv
    echo "  replayed=$n  nginx_400=${b:-0}  agree_with_python_port=$agree  disagree=$dis"
    [ "$dis" = 0 ]' && PASS=$((PASS+1)) || { FAIL=$((FAIL+1)); echo "  FAIL replay disagreement"; }
fi
echo "container result: pass=$PASS fail=$FAIL"
[ "$FAIL" = 0 ]
