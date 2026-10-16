#!/usr/bin/env bash
# Security + load gate on a COPY INSTANCE of default-api (not part of --check).
#
#   bash test/run-copy-gate.sh <patched dist dir> [duration, default 2m] [vus, default 50]
#
# The copy has no Stripe account: test/copy-fakes.preload.cjs (loaded with
# node -r into the copy only) answers the tax lookup and card save and says any
# PaymentIntent does not exist. Everything after that runs as shipped.
#
# Starts, on a docker --internal network of its own (nothing outside is
# reachable - no Stripe, no carrier, no live database):
#   MySQL 8.0   live table DEFINITIONS (no rows) + payment_intent_uses + one test company
#   MongoDB 7, Redis 7   empty
#   default-api app.js from the patched copy, crons off (NODE_APP_INSTANCE=1),
#               an .env made here: random JWT/crypto secrets, every third-party key empty
# then probes add-member without a session (must be 401), with a forged body
# as a signed-in administrator (must be 402, nobody added), and runs k6
# (grafana/k6) against the refusal path and a read path. All containers and
# the network are removed by exact name afterwards.
set -uo pipefail
DIST="$(cd "${1:?usage: run-copy-gate.sh <patched dist dir> [duration] [vus]}" && pwd)"
DURATION="${2:-2m}"; VUS="${3:-50}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KIT="$(cd "$HERE/.." && pwd)"
LIVE="${DEFAULT_API_DIR:-/var/www/prod/default-api}"
NODE_IMAGE="${SEATS_NODE_IMAGE:-mcr.microsoft.com/playwright:v1.55.0-noble}"
K6_IMAGE="${SEATS_K6_IMAGE:-grafana/k6:0.54.0}"

TAG="seats-gate-$$"
NET="$TAG-net"; DB="$TAG-db"; MONGO="$TAG-mongo"; REDIS="$TAG-redis"; APP="$TAG-app"; K6="$TAG-k6"; PROBE="$TAG-probe"
WORK="$(mktemp -d)"; chmod 700 "$WORK"
rnd() { head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n'; }
PASS="t$(rnd)"
cleanup() {
  for c in "$K6" "$PROBE" "$APP" "$REDIS" "$MONGO" "$DB"; do docker rm -f -v "$c" > /dev/null 2>&1; done
  docker network rm "$NET" > /dev/null 2>&1
  rm -rf "$WORK"
}
trap cleanup EXIT
die() { echo "STOPPING: $*" >&2; [ -n "${KEEP_LOG:-}" ] || docker logs --tail 30 "$APP" 2>&1 | sed 's/^/   app| /' >&2; exit 1; }

python3 - "$LIVE/.env" > "$WORK/live.cnf" <<'EOF'
import re, sys
env = {}
for line in open(sys.argv[1], encoding="utf-8"):
    m = re.match(r"^([A-Z_0-9]+)=(.*)$", line.strip())
    if m:
        env[m.group(1)] = m.group(2).strip().strip('"').strip("'")
for section in ("client", "mysqldump"):
    print("[%s]\nuser=%s\npassword=%s\nhost=%s\nport=%s" % (section, env["DB_USER"], env["DB_PASSWORD"], env.get("DB_HOST", "127.0.0.1"), env.get("DB_PORT", "3306")))
EOF
LIVE_DB=$(grep -E '^DB_NAME=' "$LIVE/.env" | head -1 | cut -d= -f2- | tr -d '\r"'"'")
SQL_MODE=$(mysql --defaults-extra-file="$WORK/live.cnf" -N -e "SELECT @@GLOBAL.sql_mode")
mysqldump --defaults-extra-file="$WORK/live.cnf" --no-data --skip-triggers --no-tablespaces --set-gtid-purged=OFF \
  --single-transaction --skip-comments "$LIVE_DB" > "$WORK/schema.sql" 2>/dev/null || die "live table definitions could not be read"
rm -f "$WORK/live.cnf"

docker network create --internal "$NET" > /dev/null
docker run -d --name "$DB" --network "$NET" --network-alias seatsdb --tmpfs /var/lib/mysql:rw,size=1g \
  -e MYSQL_ROOT_PASSWORD="$PASS" -e MYSQL_DATABASE=mcmtest mysql:8.0 --sql-mode="$SQL_MODE" --max-connections=500 > /dev/null
docker run -d --name "$MONGO" --network "$NET" --network-alias seatsmongo --ulimit nofile=64000:64000 --tmpfs /data/db mongo:7.0 > /dev/null
docker run -d --name "$REDIS" --network "$NET" --network-alias seatsredis redis:7-alpine > /dev/null
for _ in $(seq 1 120); do docker exec "$DB" mysql -uroot -p"$PASS" -e "SELECT 1" mcmtest > /dev/null 2>&1 && break; sleep 1; done
docker exec -i "$DB" mysql -uroot -p"$PASS" mcmtest < "$WORK/schema.sql" 2>/dev/null || die "schema load failed"

# The test company: one administrator (whose session we mint), licences full.
CO=c0000000-0000-4000-8000-0000000000aa; ADMIN=a0000000-0000-4000-8000-0000000000aa; PLAN=plan-0000-seats-gate
docker exec -i "$DB" mysql -uroot -p"$PASS" mcmtest 2>/dev/null <<SQL || die "seed failed"
INSERT INTO plans (uuid, plan_name, created_at, updated_at) VALUES ('$PLAN', 'Gate plan', NOW(), NOW());
INSERT INTO roles (uuid, name, company_uuid, display, created_at, updated_at) VALUES
  ('25b563ce-57fd-11f0-a62f-9600043a34b1', 'ADMIN', 'PREDEFINED', 0, NOW(), NOW()), ('2ba376a2-57fd-11f0-a62f-9600043a34b1', 'AGENT', 'PREDEFINED', 1, NOW(), NOW()),
  ('31580b16-57fd-11f0-a62f-9600043a34b1', 'MANAGER', 'PREDEFINED', 1, NOW(), NOW()), ('36a0d0d5-57fd-11f0-a62f-9600043a34b1', 'SUB-ADMIN', 'PREDEFINED', 1, NOW(), NOW());
INSERT INTO companies (uuid, name, db_name, licenses, plan_uuid, plan_duration, stripe_token, plan_expiration_date, plan_status, purchase_plan_detail, created_at, updated_at)
  VALUES ('$CO', 'Gate company', 'mcm_gate', 1, '$PLAN', 1, 'cus_gate', '2099-01-01', 'ACTIVE', '{"plan_cost":30}', NOW(), NOW());
INSERT INTO users (uuid, company_uuid, first_name, last_name, email, extension, role, status, password, created_at, updated_at)
  VALUES ('$ADMIN', '$CO', 'Gate', 'Owner', 'owner@example.com', 1000, 'ADMIN', 'ACTIVE', 'x', NOW(), NOW());
SQL

JWT_SECRET="$(rnd)"
mkdir -p "$WORK/app"
cat > "$WORK/app/.env" <<EOF
ENVIRONMENT=production
APP_PORT=3000
DB_HOST=seatsdb
DB_PORT=3306
DB_USER=root
DB_PASSWORD=$PASS
DB_NAME=mcmtest
JWT_SECRET=$JWT_SECRET
JWT_VALIDITY=1h
CRYPTO_SECRET=$(rnd)
PRIVATE_CALL_SECRET=$(rnd)
DB_CONNECTION_STR=mongodb://seatsmongo:27017/mcmtest
DB_NAME_MONGO=mcmtest
REDIS_HOST=seatsredis
REDIS_PORT=6379
MAX_CONCURRENT_LOGINS=3
PERMISSION_ENFORCE=enforce
COMPANY_POLICY_LOCK=enforce
IP_ALLOWLIST_ENFORCEMENT_ENABLED=true
RETENTION_SWEEP_MODE=dry-run
NODE_APP_INSTANCE=1
EOF
cp -a "$DIST" "$WORK/app/dist"
APP_ARGS=(--network "$NET" -w /app -v "$WORK/app/dist:/app/dist" -v "$LIVE/node_modules:/app/node_modules:ro" -v "$LIVE/vendor:/app/vendor:ro"
  -v "$LIVE/package.json:/app/package.json:ro" -v "$LIVE/swagger-output.json:/app/swagger-output.json:ro" -v "$LIVE/public:/app/public:ro"
  -v "$LIVE/config:/app/config:ro" -v "$WORK/app/.env:/app/.env:ro" -v "$KIT:/kit:ro" --tmpfs /app/logs --tmpfs /app/storage -e NODE_APP_INSTANCE=1)
docker run --rm "${APP_ARGS[@]}" "$NODE_IMAGE" node /kit/schema.cjs /app --apply > /dev/null 2>&1 || die "payment_intent_uses could not be added"
docker run -d --name "$APP" --network-alias seatsapp "${APP_ARGS[@]}" "$NODE_IMAGE" node -r /kit/test/copy-fakes.preload.cjs dist/app.js > /dev/null

# The administrator's session, minted with the copy's own secret - plus one
# more administrator and session per virtual user, because the API's own rate
# limit (AppRateLimit, 900 a minute) is counted per session, as for real users.
NSESS=$VUS
docker run --rm "${APP_ARGS[@]}" -e JWT_SECRET="$JWT_SECRET" "$NODE_IMAGE" node -e '
  const jwt = require("/app/node_modules/jsonwebtoken"); const n = Number(process.argv[2]); const base = process.argv[1];
  const out = [];
  for (let i = 0; i <= n; i++) {
    const uuid = i === 0 ? base : `a0000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
    out.push([uuid, jwt.sign({ uuid }, process.env.JWT_SECRET, { expiresIn: "1h" })].join(" "));
  }
  process.stdout.write(out.join("\n") + "\n");' "$ADMIN" "$NSESS" > "$WORK/sessions.txt" || die "sessions could not be minted"
TOKEN=$(head -1 "$WORK/sessions.txt" | cut -d' ' -f2)
{
  tail -n +2 "$WORK/sessions.txt" | while read -r u t; do
    n=${u##*-}; n=$((10#$n))
    echo "INSERT INTO users (uuid, company_uuid, first_name, last_name, email, extension, role, status, password, created_at, updated_at) VALUES ('$u', '$CO', 'Gate', 'Admin$n', 'admin$n@example.com', $((3000 + n)), 'ADMIN', 'ACTIVE', 'x', NOW(), NOW());"
  done
  while read -r u t; do echo "INSERT INTO devices_securities (uuid, company_uuid, user_uuid, token, created_at, updated_at) VALUES (UUID(), '$CO', '$u', '$t', NOW(), NOW());"; done < "$WORK/sessions.txt"
  echo "UPDATE companies SET licenses = (SELECT COUNT(*) FROM (SELECT uuid FROM users WHERE company_uuid = '$CO') x) WHERE uuid = '$CO';"
} | docker exec -i "$DB" mysql -uroot -p"$PASS" mcmtest 2>/dev/null || die "session seed failed"
EXPECT=$((NSESS + 1))
cut -d' ' -f2 "$WORK/sessions.txt" | tail -n +2 | paste -sd, > "$WORK/tokens.csv"

curlp() { docker run --rm --name "$PROBE" --network "$NET" "$NODE_IMAGE" curl -s -m 20 -o /dev/null -w '%{http_code}' "$@"; }
UP=0
for _ in $(seq 1 90); do
  [ "$(curlp -X POST http://seatsapp:3000/api/user/add-member)" = "401" ] && { UP=1; break; }
  sleep 2
done
[ $UP = 1 ] || die "the copy instance did not come up"
echo "== copy instance up (crons off, internal network)"

FORGED='{"users":[{"first_name":"Gate","last_name":"Forged","email":"forged@example.com","extension":2001,"role":"Agent","role_uuid":"2ba376a2-57fd-11f0-a62f-9600043a34b1","password":"Xq7#mL2!vR9p"}],"send_invite":false,"payment":{"status":"confirmed","payment_method_id":"pm_x","tax_calculation_id":"taxcalc_x"}}'
if [ -z "${GATE_SKIP_PROBES:-}" ]; then
echo "== auth probes"
c=$(curlp -X POST -H 'Content-Type: application/json' -d "$FORGED" http://seatsapp:3000/api/user/add-member); echo "   add-member, no token, forged body:        $c (want 401)"; [ "$c" = 401 ] || die "unauthenticated add-member not 401"
c=$(curlp -X POST -H 'Content-Type: application/json' -H 'Authorization: Bearer x.y.z' -d "$FORGED" http://seatsapp:3000/api/user/add-member); echo "   add-member, garbage token:                $c (want 401)"; [ "$c" = 401 ] || die "garbage token not 401"
c=$(curlp -X POST -H 'Content-Type: application/json' -H "Authorization: Bearer $TOKEN" -d "$FORGED" http://seatsapp:3000/api/user/add-member); echo "   add-member, admin session, forged body:   $c (want 402)"; [ "$c" = 402 ] || die "forged add-member not refused with 402"
FORGED_PI=$(echo "$FORGED" | sed 's/"status":"confirmed"/"status":"confirmed","payment_intent_id":"pi_invented000001"/')
c=$(curlp -X POST -H 'Content-Type: application/json' -H "Authorization: Bearer $TOKEN" -d "$FORGED_PI" http://seatsapp:3000/api/user/add-member); echo "   add-member, admin session, invented pi_:   $c (want 402)"; [ "$c" = 402 ] || die "invented PaymentIntent not refused with 402"
BODY=$(docker run --rm --network "$NET" "$NODE_IMAGE" curl -s -m 20 -X POST -H 'Content-Type: application/json' -H "Authorization: Bearer $TOKEN" -d "$FORGED" http://seatsapp:3000/api/user/add-member)
echo "   answer: $(echo "$BODY" | head -c 300)"
N=$(docker exec "$DB" mysql -uroot -p"$PASS" -N -e "SELECT COUNT(*) FROM users WHERE company_uuid='$CO'; SELECT licenses FROM companies WHERE uuid='$CO'" mcmtest 2>/dev/null | tr '\n' ' ')
echo "   company after the forged attempts: users, licences = $N(want $EXPECT $EXPECT)"
[ "$N" = "$EXPECT $EXPECT " ] || die "the forged attempt changed the company"
fi
# GATE_MODE=nopay: the load body carries no payment at all (422 "Payment is required") -
# the same path before and after the patch, for a like-for-like baseline.
LOAD_BODY="$FORGED"; WANT=402
if [ "${GATE_MODE:-forged}" = nopay ]; then LOAD_BODY=$(echo "$FORGED" | sed 's/,"payment":{[^}]*}//'); WANT=422; fi

cat > "$WORK/load.js" <<'EOF'
import http from "k6/http";
import { check } from "k6";
import { Counter } from "k6/metrics";
const TOKENS = __ENV.TOKENS.split(",");
const H = () => ({ "Content-Type": "application/json", Authorization: `Bearer ${TOKENS[(__VU - 1) % TOKENS.length]}` });
const C = {};
for (const k of ["refusal_402", "refusal_422", "refusal_429", "refusal_other", "read_200", "read_429", "read_other"]) C[k] = new Counter(k);
const count = (scenario, status, ok) => C[`${scenario}_${status === ok || status === 429 ? status : "other"}`].add(1);
export const options = {
  scenarios: {
    refusal: { executor: "constant-vus", vus: Number(__ENV.VUS) / 2, duration: __ENV.DURATION, exec: "refusal" },
    read:    { executor: "constant-vus", vus: Number(__ENV.VUS) / 2, duration: __ENV.DURATION, exec: "read" },
  },
  thresholds: { "http_req_failed{scenario:read}": ["rate<0.01"], "http_req_duration{scenario:read}": ["p(95)<5000"], "http_req_duration{scenario:refusal}": ["p(95)<5000"], "checks{scenario:refusal}": ["rate==1"] },
};
export function refusal() {
  const r = http.post("http://seatsapp:3000/api/user/add-member", __ENV.FORGED, { headers: H(), tags: { name: "add-member-forged" } });
  count("refusal", r.status, Number(__ENV.WANT));
  check(r, { "refused as expected": (x) => x.status === Number(__ENV.WANT) });
}
export function read() {
  const r = http.post("http://seatsapp:3000/api/user/list", JSON.stringify({ page: 1, limit: 25 }), { headers: H(), tags: { name: "user-list" } });
  count("read", r.status, 200);
  check(r, { "read 200": (x) => x.status === 200 });
}
EOF
echo "== k6: $VUS VUs for $DURATION ($((VUS/2)) on the forged add-member, $((VUS/2)) on POST /api/user/list)"
docker run --rm --name "$K6" --network "$NET" -v "$WORK/load.js:/load.js:ro" -e TOKENS="$(cat "$WORK/tokens.csv")" -e FORGED="$LOAD_BODY" -e WANT="$WANT" -e VUS="$VUS" -e DURATION="$DURATION" \
  "$K6_IMAGE" run --quiet --summary-trend-stats "avg,p(50),p(95),p(99),max" /load.js > "$WORK/k6.out" 2>&1
grep -E "checks|http_req_duration|http_req_failed|http_reqs|refusal_|read_|✓|✗|scenario|{ " "$WORK/k6.out" | sed 's/^/   /'
N=$(docker exec "$DB" mysql -uroot -p"$PASS" -N -e "SELECT COUNT(*) FROM users WHERE company_uuid='$CO'; SELECT licenses FROM companies WHERE uuid='$CO'; SELECT COUNT(*) FROM payment_intent_uses" mcmtest 2>/dev/null | tr '\n' ' ')
echo "   company after the load: users, licences, payment uses = $N(want $EXPECT $EXPECT 0)"
R=$(docker exec "$DB" mysql -uroot -p"$PASS" -N -e "SELECT COUNT(*) FROM company_audit_logs WHERE action='people.add.payment_refused'" mcmtest 2>/dev/null)
echo "   refusal audit rows written: $R"
docker logs "$APP" 2>&1 | grep -ciE "unhandled|TypeError|ReferenceError" | sed 's/^/   app log lines with unhandled\/TypeError\/ReferenceError: /'
if [ -n "${SEATS_GATE_DEBUG:-}" ]; then docker logs "$APP" 2>&1 | grep -iE "RequireAdminRole|RoleResolver|permission|error" | sort | uniq -c | sort -rn | head -15 | cut -c1-250; fi
