#!/usr/bin/env bash
# The sign-in flow end to end on a COPY: the newest database backup restored
# into a throwaway MySQL 8.0, and two default-api copies on it -
#   unpatched  <unpatched dist>  (must still show the fault: the negative control)
#   patched    <patched dist>    (must pass every check)
# All on a docker --internal network of their own: no mail, no Stripe, no live
# database, no carrier. Crons off (NODE_APP_INSTANCE=1), an .env made here
# (random JWT / crypto / TURN secrets, every third-party key empty, every other
# service pointed at a closed port). Containers and the network are removed by
# exact name afterwards (never prune).
#
#   bash test/run-copy-e2e.sh <unpatched dist> <patched dist> [backup dir]
#
# Exit 0 passed, 1 failed, 3 could not be run here.
set -uo pipefail
UNPATCHED="$(cd "${1:?usage: run-copy-e2e.sh <unpatched dist> <patched dist> [backup dir]}" && pwd)"
PATCHED="$(cd "${2:?usage: run-copy-e2e.sh <unpatched dist> <patched dist> [backup dir]}" && pwd)"
# Newest backup FOLDER that holds a MySQL dump (skips e.g. the 695-git-*.bundle file).
BACKUP="${3:-$(for d in $(ls -1d /root/backups/695-*/ 2>/dev/null | sort); do [ -f "${d}mysql-all.sql.gz" ] && echo "${d%/}"; done | tail -1)}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LIVE="${DEFAULT_API_DIR:-/var/www/prod/default-api}"
NODE_IMAGE="${LOGINOTP_NODE_IMAGE:-mcr.microsoft.com/playwright:v1.55.0-noble}"

command -v docker > /dev/null || { echo "   docker is not available here: the end-to-end test was NOT run"; exit 3; }
for img in "$NODE_IMAGE" mysql:8.0 mongo:7.0 redis:7-alpine; do
  docker image inspect "$img" > /dev/null 2>&1 || { echo "   the image $img is not here: the end-to-end test was NOT run"; exit 3; }
done
[ -n "$BACKUP" ] && [ -f "$BACKUP/mysql-all.sql.gz" ] || { echo "   no database backup (/root/backups/695-*/mysql-all.sql.gz): the end-to-end test was NOT run"; exit 3; }

TAG="loginotp-e2e-$$"
NET="$TAG-net"; DB="$TAG-db"; MONGO="$TAG-mongo"; REDIS="$TAG-redis"; A="$TAG-unpatched"; B="$TAG-patched"; RUNNER="$TAG-run"; STUB="$TAG-stub"
WORK="$(mktemp -d)"; chmod 700 "$WORK"
rnd() { head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n'; }
PASS="t$(rnd)"
cleanup() {
  for c in "$RUNNER" "$A" "$B" "$STUB" "$REDIS" "$MONGO" "$DB"; do docker rm -f -v "$c" > /dev/null 2>&1; done
  docker network rm "$NET" > /dev/null 2>&1
  rm -rf "$WORK"
}
trap cleanup EXIT
fail() { echo "   $*"; [ -n "${LOGINOTP_E2E_DEBUG:-}" ] && for c in "$A" "$B"; do docker logs --tail 40 "$c" 2>&1 | sed "s/^/   $c| /" | cut -c1-240; done; exit 1; }

docker network create --internal "$NET" > /dev/null || { echo "   the test network could not be made"; exit 3; }
docker run -d --name "$DB" --network "$NET" --network-alias loginotpdb --tmpfs /var/lib/mysql:rw,size=3g \
  -e MYSQL_ROOT_PASSWORD="$PASS" mysql:8.0 --max-allowed-packet=512M --max-connections=300 > /dev/null || { echo "   MySQL could not be started"; exit 3; }
docker run -d --name "$MONGO" --network "$NET" --network-alias loginotpmongo --ulimit nofile=64000:64000 --tmpfs /data/db mongo:7.0 > /dev/null || exit 3
docker run -d --name "$REDIS" --network "$NET" --network-alias loginotpredis redis:7-alpine > /dev/null || exit 3
# security-api stand-in: every check answers "not blocked, nothing triggered".
docker run -d --name "$STUB" --network "$NET" --network-alias loginotpstub "$NODE_IMAGE" node -e '
  require("http").createServer((q, s) => { q.resume(); q.on("end", () => { s.writeHead(200, { "Content-Type": "application/json" });
    s.end(JSON.stringify({ success: true, data: { result: { isBlocked: false, actionTriggered: false, shouldNotify: false, allowed: true, valid: true } } })); }); }).listen(3022);' > /dev/null || exit 3
for _ in $(seq 1 120); do docker exec "$DB" mysql -uroot -p"$PASS" -e "SELECT 1" > /dev/null 2>&1 && break; sleep 1; done
docker exec "$DB" mysql -uroot -p"$PASS" -e "SELECT 1" > /dev/null 2>&1 || { echo "   MySQL did not come up"; exit 3; }
T0=$(date +%s)
zcat "$BACKUP/mysql-all.sql.gz" | docker exec -i "$DB" mysql -uroot -p"$PASS" 2> "$WORK/load.err" || { grep -v Warning "$WORK/load.err" | head -3; echo "   the backup could not be loaded"; exit 3; }
echo "   copy database: $(basename "$BACKUP") restored in $(( $(date +%s) - T0 ))s ($(docker exec "$DB" mysql -uroot -p"$PASS" -N -e "SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name LIKE 'mcm\\_%' OR schema_name='mycountrymobile_db'" 2>/dev/null) databases)"

# The copy's .env: names only the scratch services; secrets are made here.
CRYPTO="$(rnd)"
live() { { grep -E "^$1=" "$LIVE/.env" || true; } | tail -1 | cut -d= -f2- | tr -d '\r"'"'"; }
cat > "$WORK/env" <<EOF
ENVIRONMENT=$(live ENVIRONMENT)
APP_PORT=3000
DB_HOST=loginotpdb
DB_PORT=3306
DB_USER=root
DB_PASSWORD=$PASS
DB_NAME=mycountrymobile_db
JWT_SECRET=$(rnd)
JWT_VALIDITY=1h
CRYPTO_SECRET=$CRYPTO
PRIVATE_CALL_SECRET=$(rnd)
TURN_PASSWORD=$(rnd)
TURN_VALIDITY=86400
TURN_URL=turn:turn.copy.invalid:3478
STUN_URL=stun:turn.copy.invalid:3478
WSS_URL=wss://sip.copy.invalid:7443
DOMAIN_SUFFIX=$(live DOMAIN_SUFFIX)
DEFAULT_EXTENSION=$(live DEFAULT_EXTENSION)
MAX_CONCURRENT_LOGINS=$(live MAX_CONCURRENT_LOGINS)
PERMISSION_ENFORCE=$(live PERMISSION_ENFORCE)
COMPANY_POLICY_LOCK=$(live COMPANY_POLICY_LOCK)
IP_ALLOWLIST_ENFORCEMENT_ENABLED=false
DB_CONNECTION_STR=mongodb://loginotpmongo:27017/mycountrymobile_db
DB_NAME_MONGO=mycountrymobile_db
REDIS_HOST=loginotpredis
REDIS_PORT=6379
REDIS_PASSWORD=
MASTER_OTP=
MASTER_OTP_ALLOWED_IPS=
CAPTCHA_BYPASS=true
TENANT_API_TIMEOUT_MS=1500
TENANT_PORT=9
MEDIA_PORT=9
NOTIFICATION_PORT=9
CONTACT_PORT=9
SMS_PORT=9
VIDEO_PORT=9
CAMPAIGN_PORT=9
CRM_INTEGRATION_PORT=9
CALENDAR_PORT=9
ESPOCRM_CONNECTOR_PORT=9
ODOO_CONNECTOR_PORT=9
MAIN_API_URL=http://127.0.0.1:9
API_URL=http://127.0.0.1:9
SOCKET_API_URL=http://127.0.0.1:9
SECURITY_ALERT_API_URL=http://loginotpstub:3022/api/v1
AI_API_URL=http://127.0.0.1:9
INBOX_API_URL=http://127.0.0.1:9
FS_ESL_HOST=127.0.0.1
FS_ESL_PORT=9
RETENTION_SWEEP_MODE=dry-run
NODE_APP_INSTANCE=1
EOF
start_app() { # name alias dist
  docker run -d --name "$1" --network "$NET" --network-alias "$2" -w /app \
    -v "$3:/app/dist:ro" -v "$LIVE/node_modules:/app/node_modules:ro" -v "$LIVE/vendor:/app/vendor:ro" \
    -v "$LIVE/package.json:/app/package.json:ro" -v "$LIVE/swagger-output.json:/app/swagger-output.json:ro" \
    -v "$LIVE/public:/app/public:ro" -v "$LIVE/config:/app/config:ro" -v "$WORK/env:/app/.env:ro" \
    --tmpfs /app/logs --tmpfs /app/storage -e NODE_APP_INSTANCE=1 "$NODE_IMAGE" node dist/app.js > /dev/null
}
start_app "$A" unpatchedapp "$UNPATCHED" || exit 3
start_app "$B" patchedapp "$PATCHED" || exit 3
probe() { docker exec "$1" curl -s -m 5 -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/api/user/info; }
for c in "$A" "$B"; do
  UP=0; for _ in $(seq 1 90); do [ "$(probe "$c")" = "401" ] && { UP=1; break; }; sleep 2; done
  [ $UP = 1 ] || fail "the copy $c did not come up"
done
echo "   two default-api copies up (unpatched + patched), crons off, internal network"

docker run --rm --name "$RUNNER" --network "$NET" -v "$LIVE/node_modules:/app/node_modules:ro" -v "$HERE:/t:ro" \
  -e DB_HOST=loginotpdb -e DB_PASSWORD="$PASS" -e DB_NAME=mycountrymobile_db -e CRYPTO_SECRET="$CRYPTO" \
  -e APPS="unpatched=http://unpatchedapp:3000,patched=http://patchedapp:3000" \
  "$NODE_IMAGE" node /t/e2e.cjs > "$WORK/results.json" 2> "$WORK/e2e.err" || { cat "$WORK/e2e.err" | head -5; fail "the end-to-end run stopped"; }
[ -n "${LOGINOTP_E2E_JSON:-}" ] && cp "$WORK/results.json" "$LOGINOTP_E2E_JSON"

python3 - "$WORK/results.json" <<'EOF'
import json, sys
r = json.load(open(sys.argv[1]))
P, U = r["patched"], r["unpatched"]
checks = [
  # patched: what must hold
  ("step 1 (password only): 200", P["step1_status"] == 200),
  ("step 1: no session issued", not P["step1_has_token"]),
  ("step 1: no sip_credentials", not P["step1_has_sip"]),
  ("step 1: no password key / hash anywhere in the JSON", P["step1_secret_paths"] == 0 and not P["step1_bcrypt_in_text"]),
  ("step 1: auth still there (the portal reads auth.email)", P["step1_auth_kept"]),
  ("send-otp: 200", P["send_otp_status"] == 200),
  ("wrong code: 422", P["wrong_otp_status"] == 422),
  ("wrong code: no sip_credentials, no token, no hash", not P["wrong_otp_has_sip"] and not P["wrong_otp_has_token"] and P["wrong_otp_secret_paths"] == 0),
  ("right code: 200 with a session", P["verify_status"] == 200 and P["verify_has_token"]),
  ("right code: sip_credentials present", P["verify_has_sip"]),
  ("right code: extension correct", P["verify_sip_extension_ok"]),
  ("right code: SIP secret = the directory's secret", P["verify_sip_secret_ok"]),
  ("right code: domain correct", P["verify_sip_domain_ok"]),
  ("right code: wss/turn fields present", P["verify_sip_has_wss_turn"]),
  ("right code: no hash outside sip_credentials (auth.password gone)", P["verify_secret_paths_outside_sip"] == 0),
  ("right code: auth shape kept", P["verify_auth_shape"]),
  ("user/info with the session: 200 + sip_credentials", P["info_status"] == 200 and P["info_has_sip"]),
  ("user/info: SIP secret correct", P["info_sip_secret_ok"]),
  ("user/info: no hash outside sip_credentials", P["info_secret_paths_outside_sip"] == 0),
  ("device that passed the code, step 1 again: sip only with a session", P["trusted_status"] == 200 and P["trusted_has_sip"] == P["trusted_has_token"]),
  ("device that passed the code: no hash outside sip_credentials", P["trusted_secret_paths_outside_sip"] == 0),
  ("/login/crm: 410, no session, no sip", P["crm_status"] == 410 and not P["crm_has_token"] and not P["crm_has_sip"]),
  ("/registeration: 410, nothing leaked", P["reg_status"] == 410 and not P["reg_has_sip"] and P["reg_secret_paths"] == 0 and not P["reg_has_token"]),
  ("expired company admin: restricted session issued as before, no sip", P["renew_has_token"] and not P["renew_login_has_sip"]),
  ("restricted session user/info: 200, account kept, no sip_credentials", P["renew_info_status"] == 200 and P["renew_info_has_account"] and not P["renew_info_has_sip"]),
  ("restricted session user/info: no password key / hash", P["renew_info_secret_paths"] == 0),
  ("wrong password: refused, no sip", P["wrong_pw_status"] != 200 and not P["wrong_pw_has_sip"]),
]
negative = [
  # unpatched: the fault must still show, or the checks above prove nothing
  ("unpatched step 1 hands out sip_credentials", U["step1_has_sip"]),
  ("unpatched step 1 hands out the hash", U["step1_secret_paths"] > 0 and U["step1_bcrypt_in_text"]),
  ("unpatched verify-otp hands out auth.password", U["verify_secret_paths_outside_sip"] > 0),
  ("unpatched /login/crm gives a session + sip on a password alone", U["crm_status"] == 200 and U["crm_has_token"] and U["crm_has_sip"]),
  ("unpatched /registeration answers a phone number with sip + hash", U["reg_status"] == 200 and U["reg_has_sip"] and U["reg_secret_paths"] > 0),
  ("unpatched restricted session reads sip_credentials", U["renew_info_status"] == 200 and U["renew_info_has_sip"]),
  ("unpatched right code still works (same harness)", U["verify_status"] == 200 and U["verify_has_sip"] and U["info_has_sip"]),
]
bad = 0
for name, ok in checks:
    print("   %s patched:   %s" % ("ok    " if ok else "NOT OK", name)); bad += 0 if ok else 1
for name, ok in negative:
    print("   %s control:   %s" % ("ok    " if ok else "NOT OK", name)); bad += 0 if ok else 1
print("   trusted-device path taken on step 1 again: %s" % ("session issued (sip included)" if P["trusted_has_token"] else "no session (code asked again; no sip)"))
print("   # pass %d" % (len(checks) + len(negative) - bad))
print("   # fail %d" % bad)
sys.exit(1 if bad else 0)
EOF
