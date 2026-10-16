#!/usr/bin/env bash
# MCM_MEDIA_SIGNED_LINKS_V1 - the nginx access log masks a media link's sig.
#  1. nginx -t on a full COPY of /etc/nginx with the conf.d snippet added and
#     695-api.conf patched (all paths pointed into the copy); second run refused.
#  2. A throwaway nginx:1.24.0 (the live version), --network none, serving the
#     patched COPY of 695-api.conf against a stub upstream; signed requests in
#     every form are sent and the access log is read back. Negative control:
#     the unpatched copy logs the signature.
# Nothing outside a temp dir is written. Container removed by exact name.
# usage: nginx-log-test.sh <kit dir>
set -euo pipefail
KIT="$1"
T="$(mktemp -d)"; NAME="mcm-medialinks-nginx-$$"
cleanup() { docker rm -f "$NAME" >"$T/.rm.log" 2>&1 || true; rm -rf "$T"; }
trap cleanup EXIT
LIVE=/etc/nginx/sites-available/695-api.conf
rc=0

# ---- 1. nginx -t on a full copy
cp -a /etc/nginx "$T/nginx"; mkdir -p "$T/log"
for l in "$T"/nginx/sites-enabled/*; do
  if [ -L "$l" ]; then tgt="$(readlink "$l")"; rm "$l"; ln -s "${tgt/#\/etc\/nginx/$T/nginx}" "$l"; fi
done
grep -rlZ -e /etc/nginx -e /var/log/nginx -e /run/nginx.pid "$T/nginx" | xargs -0 -r sed -i \
  -e "s#/etc/nginx/#$T/nginx/#g" -e "s#/var/log/nginx/#$T/log/#g" -e "s#/run/nginx.pid#$T/nginx.pid#g"
cp "$KIT/nginx/695-media-link-log.conf" "$T/nginx/conf.d/695-media-link-log.conf"
python3 "$KIT/nginx/patch_nginx_log.py" "$T/nginx/sites-available/695-api.conf" | sed "s#$T#<copy>#g; s/^/  /"
sed -i "s#/var/log/nginx/#$T/log/#g" "$T/nginx/sites-available/695-api.conf"   # the new line too: nothing opened outside the copy
if python3 "$KIT/nginx/patch_nginx_log.py" "$T/nginx/sites-available/695-api.conf" 2>"$T/second.err"; then echo "  FAIL: second run not refused"; rc=1; else echo "  patcher refuses a second run: ok"; fi
if nginx -t -q -e "$T/log/error.log" -p "$T/" -c "$T/nginx/nginx.conf" 2>"$T/q.err"; then echo "  host nginx -t on the full copy: ok"
else echo "  FAIL: nginx -t on the copy"; sed "s#$T#<copy>#g" "$T/q.err" | head -5; rc=1; fi
diff -u --label 695-api.conf --label 695-api.conf.patched "$LIVE" <(sed "s#$T/nginx/#/etc/nginx/#g; s#$T/log/#/var/log/nginx/#g" "$T/nginx/sites-available/695-api.conf") > "$T/diff" || true
echo "  exact change to $LIVE:"; grep '^[+-][^+-]' "$T/diff" | sed 's/^/    /'

# ---- 2. container: what the log really holds
mkdir -p "$T/box"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=695api.mycountrymobile.com" -keyout "$T/box/key.pem" -out "$T/box/cert.pem" >"$T/.ssl.log" 2>&1
mk_conf() { # source conf -> box conf (certs, includes and the log path pointed into /t)
  sed -e 's#ssl_certificate_key .*#ssl_certificate_key /t/key.pem;#' -e 's#ssl_certificate .*#ssl_certificate /t/cert.pem;#' \
      -e 's#include /etc/nginx/snippets/\([^;]*\);#include /t/\1;#' \
      -e 's#access_log /var/log/nginx/access.log mcm_masked;#access_log /tmp/mcm-access.log mcm_masked;#' "$1" > "$2"
}
sed -e "s#$T/nginx/#/etc/nginx/#g" -e "s#$T/log/#/var/log/nginx/#g" "$T/nginx/sites-available/695-api.conf" > "$T/patched.conf"
mk_conf "$T/patched.conf" "$T/box/patched.conf"; mk_conf "$LIVE" "$T/box/unpatched.conf"
for f in /etc/nginx/snippets/*.conf; do cp "$f" "$T/box/"; done
cp /etc/nginx/conf.d/695-cors-map.conf "$T/box/cors.conf"; cp "$KIT/nginx/695-media-link-log.conf" "$T/box/linklog.conf"
for v in patched unpatched; do
cat > "$T/box/nginx-$v.conf" <<NG
events {}
http {
  access_log /tmp/mcm-access.log;
  error_log /tmp/ng-error.log warn;
  map \$http_upgrade \$connection_upgrade { default upgrade; '' close; }
  include /t/cors.conf;
  include /t/linklog.conf;
  server { listen 127.0.0.1:3000; access_log off; location / { return 200 "UP3000\n"; } }
  server { listen 127.0.0.1:3003; access_log off; location / { return 200 "UP3003\n"; } }
  server { listen 127.0.0.1:4500; access_log off; location / { return 200 "UP4500\n"; } }
  server { listen 127.0.0.1:9100; access_log off; location / { return 200 "UP9100\n"; } }
  server { listen 127.0.0.1:9101; access_log off; location / { return 200 "UP9101\n"; } }
  include /t/$v.conf;
}
NG
done
chmod -R a+rX "$T/box"
SIG="$(python3 -c 'import secrets;print(secrets.token_hex(32))')"; EXP="$(( $(date +%s) + 3600 ))"
U=00000000-0000-4000-8000-000000000000; A=695api.mycountrymobile.com
for v in patched unpatched; do
  docker rm -f "$NAME" >"$T/.rm.log" 2>&1 || true
  docker run -d --name "$NAME" --network none -v "$T/box:/t:ro" nginx:1.24.0 nginx -c "/t/nginx-$v.conf" -g 'daemon off;' >"$T/.run.log"
  sleep 1
  for tgt in "/api/media/direct/$U/fax/mcmprobe.pdf?exp=$EXP&sig=$SIG" \
             "/api/media/direct/$U/video_recording/mcmprobe_1.webm?sig=$SIG&exp=$EXP" \
             "/api/media/direct/$U/fax/mcmprobe.pdf%3Fexp%3D$EXP%26sig%3D$SIG" \
             "/api/user/list"; do
    docker exec "$NAME" curl -sk -o /tmp/b -w '%{http_code}' --resolve "$A:443:127.0.0.1" --request-target "$tgt" \
      -H "Referer: https://$A/api/media/direct/$U/fax/r.pdf?exp=$EXP&sig=$SIG" "https://$A/" > "$T/st.$v" || true
  done
  docker exec "$NAME" cat /tmp/mcm-access.log > "$T/log.$v" 2>"$T/cat.err" || true
  n="$(grep -c "$SIG" "$T/log.$v" || true)"; lines="$(grep -c '' "$T/log.$v" || true)"
  if [ "$v" = patched ]; then
    if [ "$lines" -ge 4 ] && [ "$n" = 0 ] && grep -q "sig=\*\*\*\*\*" "$T/log.$v" && grep -q "exp=$EXP" "$T/log.$v"; then
      echo "  container, patched: $lines lines logged, 0 signatures (request line + referer), exp kept: ok"
    else echo "  FAIL container, patched: $lines lines, $n carry the signature"; rc=1; fi
    # the layout is still "combined" (the log replay scripts read it)
    if grep -Eq '^[0-9.]+ - - \[[^]]+\] "[A-Z]+ [^"]* HTTP/[0-9.]+" [0-9]{3} [0-9]+ "[^"]*" "[^"]*"$' "$T/log.$v"; then echo "  log layout is still combined: ok"; else echo "  FAIL: log layout changed"; rc=1; fi
  else
    if [ "$n" -gt 0 ]; then echo "  negative control, unpatched: $n of $lines lines carry the signature (as expected)"
    else echo "  FAIL negative control: unpatched log shows no signature"; rc=1; fi
  fi
done
exit $rc
