#!/bin/bash
# Fix: inbox-api (254) gets 404 "Cannot POST /api/v1/contact/upsert".
#
# Cause: CONTACT_API_URL points at api2 -> default-api (port 3000), but the real
# contact-api is port 3006 with no public route. Faraday also drops the
# "/api/contact" prefix, so the base URL must be the bare host.
#
# Part 1 (181): open /api/v1/contact/ on api2 -> 127.0.0.1:3006, allowlisted to 254.
# Part 2 (254): point CONTACT_API_URL at the bare host and restart inbox-api.
#
# Usage:
#   ./fix-inbox-contact-api.sh check     # look only, change nothing
#   ./fix-inbox-contact-api.sh nginx     # part 1 only
#   ./fix-inbox-contact-api.sh inbox     # part 2 only (restarts inbox-api)
#   ./fix-inbox-contact-api.sh all       # both
#   ./fix-inbox-contact-api.sh rollback  # undo part 1, restore part 2's env files
#
# Run it from 215, where both ssh aliases exist.
set -u

H181=mcm-api-new          # 104.194.8.181 - nginx + contact-api
H254=mcm-ucaas3           # 151.106.57.254 - inbox-api
NGINX_CONF=/etc/nginx/conf.d/ucaas-lb.conf
INBOX_DIR=/root/ucass/mcm-repos/inbox-api
MARK=CONTACT_API_INBOX_V1
NEW_URL=https://api2.mycountrymobile.com
TS=$(date +%Y%m%d-%H%M%S)
ACTION=${1:-check}

say() { printf '%s\n' "$*"; }
die() { printf 'ABORTED: %s\n' "$*" >&2; exit 1; }

# ---------------------------------------------------------------- checks
check() {
  say "=== 1. contact-api on 181 (port 3006), asked directly ==="
  ssh -o ConnectTimeout=20 $H181 'for p in /api/v1/contact/upsert /api/v1/contact/info /api/v1/contact/list /api/v1/contact/find-or-create /api/v1/contact/zzz-control; do
      printf "  POST %-34s -> " "$p"
      curl -s -o /dev/null -w "%{http_code}\n" --max-time 6 -X POST -H "Host: localhost" -H "Content-Type: application/json" -d "{}" http://127.0.0.1:3006$p
    done
    echo "  (401/422 = the route is there; 404 = it is not. zzz-control must be 404.)"'

  say ""
  say "=== 2. is the api2 door open yet? ==="
  ssh -o ConnectTimeout=20 $H181 "grep -q $MARK $NGINX_CONF && echo '  yes - nginx already patched' || echo '  no - part 1 not applied'"

  say ""
  say "=== 3. what inbox-api is configured to call ==="
  ssh -o ConnectTimeout=20 $H254 "grep -n '^CONTACT_API_URL=' $INBOX_DIR/.env $INBOX_DIR/.env.production 2>/dev/null | sed 's/^/  /'
    echo -n '  live in the container: '
    docker exec inbox-api-inbox-api-1 printenv CONTACT_API_URL 2>/dev/null || echo '(container not running)'"

  say ""
  say "=== 4. end to end, from 254 as inbox-api sees it ==="
  ssh -o ConnectTimeout=20 $H254 "printf '  POST %s/api/v1/contact/info -> ' '$NEW_URL'
    curl -s -o /dev/null -w '%{http_code}\n' --max-time 10 -X POST \
      -H 'Content-Type: application/json' \
      -H 'X-Tenant-company_uuid: probe' -H 'X-User-uuid: probe' -H 'X-db-name: probe' \
      -d '{}' '$NEW_URL/api/v1/contact/info'
    echo '  404 = still broken. 401/422 = it reached contact-api. 403 = door shut to this address.'"

  say ""
  say "=== 5. control: the same door must stay shut to everyone else ==="
  ssh -o ConnectTimeout=20 $H181 "printf '  from 181 (not allowlisted) -> '
    curl -s -o /dev/null -w '%{http_code}\n' --max-time 10 -X POST -d '{}' '$NEW_URL/api/v1/contact/info'
    echo '  403 = correct once part 1 is applied. 404 = not applied yet.'"
}

# ---------------------------------------------------------------- part 1
part_nginx() {
  say "=== part 1: open /api/v1/contact/ on api2 (181) ==="
  ssh -o ConnectTimeout=25 $H181 "MARK=$MARK NGINX_CONF=$NGINX_CONF TS=$TS bash -s" <<'REMOTE'
set -e
if grep -q "$MARK" "$NGINX_CONF"; then
  echo "  already patched - nothing to do"
  exit 0
fi

BAK="$NGINX_CONF.bak-$MARK-$TS"
cp -a "$NGINX_CONF" "$BAK"
echo "  backup: $BAK"

python3 - "$NGINX_CONF" "$MARK" <<'PY'
import sys
path, mark = sys.argv[1], sys.argv[2]
src = open(path).read()
anchor = "    location ~* ^/api/(purchase-did|didw/order)/?$ {"
assert src.count(anchor) == 1, "anchor found %d times, expected 1" % src.count(anchor)
block = """    # %s: inbox-api on 254 is the only caller. contact-api's own guard
    # trusts Host: localhost, so the proxy sets it; the allow list is 254 itself.
    location ^~ /api/v1/contact/ {
        allow 151.106.57.254;
        allow 2a01:7a7:2:2a11::/64;
        deny all;
        proxy_pass http://127.0.0.1:3006;
        proxy_set_header Host localhost;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 60s;
    }

""" % mark
open(path, "w").write(src.replace(anchor, block + anchor, 1))
print("  location added above the purchase-did rule")
PY

if nginx -t 2>&1 | sed 's/^/    /'; then
  systemctl reload nginx
  echo "  nginx reloaded"
else
  cp -a "$BAK" "$NGINX_CONF"
  echo "  config test FAILED - original restored, nginx NOT reloaded"
  exit 1
fi
REMOTE
  [ $? -eq 0 ] || die "part 1 failed; nginx was left as it was"

  say ""
  say "  proof:"
  ssh -o ConnectTimeout=20 $H254 "printf '    from 254 (allowed)      -> '
    curl -s -o /dev/null -w '%{http_code}\n' --max-time 10 -X POST -H 'Content-Type: application/json' \
      -H 'X-Tenant-company_uuid: probe' -H 'X-User-uuid: probe' -H 'X-db-name: probe' \
      -d '{}' '$NEW_URL/api/v1/contact/info'"
  ssh -o ConnectTimeout=20 $H181 "printf '    from 181 (not allowed)  -> '
    curl -s -o /dev/null -w '%{http_code}\n' --max-time 10 -X POST -d '{}' '$NEW_URL/api/v1/contact/info'"
  say "    want: 401 or 422 from 254, and 403 from 181."
}

# ---------------------------------------------------------------- part 2
part_inbox() {
  say "=== part 2: point inbox-api at the right host and restart it (254) ==="
  say ""
  say "  This restarts inbox-api. Someone else may be working on it."
  say "  Check before you answer: another session edited .env.production today."
  read -r -p "  Type yes to restart inbox-api: " ok
  [ "$ok" = "yes" ] || die "not confirmed"

  ssh -o ConnectTimeout=25 $H254 "INBOX_DIR=$INBOX_DIR NEW_URL=$NEW_URL MARK=$MARK TS=$TS bash -s" <<'REMOTE'
set -e
cd "$INBOX_DIR"
for f in .env .env.production; do
  [ -f "$f" ] || continue
  cp -a "$f" "$f.bak-$MARK-$TS"
  sed -i -E "s#^CONTACT_API_URL=.*#CONTACT_API_URL=$NEW_URL#" "$f"
  echo "  $f -> $(grep '^CONTACT_API_URL=' "$f")   (backup: $f.bak-$MARK-$TS)"
done

echo "  restarting inbox-api..."
docker compose -f docker-compose.prod.yml up -d 2>&1 | sed 's/^/    /'
sleep 8
echo -n "  live value in the container: "
docker exec inbox-api-inbox-api-1 printenv CONTACT_API_URL
REMOTE
  [ $? -eq 0 ] || die "part 2 failed"

  say ""
  say "  proof, from inside 254:"
  ssh -o ConnectTimeout=20 $H254 "printf '    POST %s/api/v1/contact/info -> ' '$NEW_URL'
    curl -s -o /dev/null -w '%{http_code}\n' --max-time 10 -X POST -H 'Content-Type: application/json' \
      -H 'X-Tenant-company_uuid: probe' -H 'X-User-uuid: probe' -H 'X-db-name: probe' \
      -d '{}' '$NEW_URL/api/v1/contact/info'
    echo '    401 or 422 means it now reaches contact-api. 404 means it does not.'"
  say ""
  say "  Still expected to fail afterwards: /api/v1/contact/find-or-create does not"
  say "  exist on unified's contact-api, so the email/identifier path stays broken."
  say "  The phone path (info + upsert) is what this fixes."
}

# ---------------------------------------------------------------- rollback
rollback() {
  say "=== rollback ==="
  ssh -o ConnectTimeout=25 $H181 "NGINX_CONF=$NGINX_CONF MARK=$MARK bash -s" <<'REMOTE'
set -e
BAK=$(ls -t "$NGINX_CONF.bak-$MARK-"* 2>/dev/null | head -1)
if [ -z "$BAK" ]; then
  echo "  181: no backup from this patch - nothing to undo"
else
  cp -a "$BAK" "$NGINX_CONF"
  nginx -t >/dev/null 2>&1 && systemctl reload nginx && echo "  181: restored $BAK and reloaded"
fi
REMOTE

  ssh -o ConnectTimeout=25 $H254 "INBOX_DIR=$INBOX_DIR MARK=$MARK bash -s" <<'REMOTE'
set -e
cd "$INBOX_DIR"
done_any=0
for f in .env .env.production; do
  BAK=$(ls -t "$f.bak-$MARK-"* 2>/dev/null | head -1)
  [ -n "$BAK" ] || continue
  cp -a "$BAK" "$f"; echo "  254: restored $f from $BAK"; done_any=1
done
[ "$done_any" = 1 ] && echo "  254: run 'docker compose -f docker-compose.prod.yml up -d' in $INBOX_DIR to put it back" || echo "  254: no backup from this patch"
REMOTE
}

case "$ACTION" in
  check)    check ;;
  nginx)    part_nginx; say ""; check ;;
  inbox)    part_inbox ;;
  all)      part_nginx; say ""; part_inbox ;;
  rollback) rollback ;;
  *)        die "unknown action '$ACTION' - use check, nginx, inbox, all or rollback" ;;
esac
