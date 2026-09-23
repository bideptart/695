#!/usr/bin/env bash
# S3 - "Authorisation, not just authentication." Every admin route declares a
#      permission key, and the service refuses to boot without one.
# S4 - "Token separation." Platform tokens are signed with a different key from
#      customer tokens, a customer token fails on its SIGNATURE rather than on
#      a table lookup, and a service whose two secrets are equal refuses to
#      start.
#
# Both sections run the lane repos' own proofs rather than reimplementing them,
# and add the boot cases those proofs do not cover.
#
# HOST: 134.119.214.215 throughout. Nothing here touches 104.194.8.181.
#
# Run: bash tests/platform/s3-s4-boot-and-tokens.sh

. "$(dirname "${BASH_SOURCE[0]}")/lib/common.sh"
require_container
pa10_api_env

SEED="${PA10_EVIDENCE}/seed.json"
s() { python3 -c "import json;d=json.load(open('$SEED'));print(d$1)"; }

banner "S3+S4" "the service refuses to boot wrong, and refuses the wrong key"

# ---------------------------------------------------------------- S3
echo "--- S3: platform-api refuses an undeclared route ---------------"
if OUT="$(cd "$PLATFORM_API" && npx tsx scripts/proof-undeclared-route.ts 2>&1)"; then
  check "an undeclared route stops platform-api coming up" "refused" "refused"
else
  check "an undeclared route stops platform-api coming up" "came-up-anyway" "refused"
fi
printf '%s\n' "$OUT" | sed 's/^/      /'

echo
echo "--- S3 CONTROL: the same service, declared properly, does boot -"
echo "  Every other section of this harness starts platform-api from the same"
echo "  tree and reaches it over HTTP. That is the control: the refusal above"
echo "  is about the undeclared route, not about the service being unstartable."
H="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "${PA10_BASE}/health" 2>/dev/null)"
check "platform-api answers /health when the routes are declared" "$H" "200"

echo
echo "--- S3: the default-api admin gate's own boot check -------------"
echo "  Source: ${ADMIN_GATE}/tests/platformGate/bootCheck.test.ts"
if BOOT="$(cd "$ADMIN_GATE" && npx ts-node -r tsconfig-paths/register --transpile-only \
            tests/platformGate/bootCheck.test.ts 2>&1)"; then
  P="$(printf '%s' "$BOOT" | awk '/^# pass /{print $3}' | tail -1)"
  F="$(printf '%s' "$BOOT" | awk '/^# fail /{print $3}' | tail -1)"
  check "the admin gate's boot check: ${P} passed" "${F:-1}" "0" "$PA10_215"
else
  check "the admin gate's boot check ran" "failed-to-run" "ran" "$PA10_215"
  printf '%s\n' "$BOOT" | tail -20 | sed 's/^/      /'
fi

# ---------------------------------------------------------------- S4
echo
echo "--- S4: a customer token fails on its SIGNATURE -----------------"
echo "  The distinction matters. Failing on a table lookup would mean the two"
echo "  token families share a key and are told apart by data. Failing on the"
echo "  signature means they cannot be confused at all."
CUST="$(s "['token_customer_shape']")"
ST="$(code GET "/companies" "$CUST")"
WHY="$(jfield "['error']['code']")"
check "a customer-signed token is refused" "$ST" "401"
check "and refused on the signature, not a lookup" "$WHY" "TOKEN_SIGNATURE_INVALID"

echo
echo "  The same token family, one claim at a time:"
for pair in "token_customer_secret:right-claims-wrong-key" \
            "token_wrong_aud:right-key-wrong-audience" \
            "token_alg_none:alg-none-forgery"; do
  name="${pair%%:*}"; label="${pair#*:}"
  T="$(s "['${name}']")"
  ST="$(code GET "/companies" "$T")"; WHY="$(jfield "['error']['code']")"
  check "${label} is refused on the signature" "${ST}/${WHY}" "401/TOKEN_SIGNATURE_INVALID"
done
T="$(s "['token_expired']")"
ST="$(code GET "/companies" "$T")"; WHY="$(jfield "['error']['code']")"
check "an expired platform token is refused, and says so" "${ST}/${WHY}" "401/TOKEN_EXPIRED"

echo
echo "--- S4 CONTROL: the genuine key is accepted ---------------------"
OWNER="$(s "['all_owner']['token']")"
check "a token signed with ADMIN_JWT_SECRET reaches the route" "$(code GET "/companies" "$OWNER")" "200"

echo
echo "--- S4: the service refuses to start on a shared secret ---------"
echo "  Contract 3.1: ADMIN_JWT_SECRET unset, under 32 characters, or equal to"
echo "  JWT_SECRET must stop the process rather than guess."
# `env -i` is deliberate. An earlier version used a plain `env`, which ADDS to
# the current environment - so the "ADMIN_JWT_SECRET is unset" case still had
# the harness's own ADMIN_JWT_SECRET and the service started. The control
# caught it: a case that is supposed to refuse must be given nothing to
# succeed with.
boot_attempt() { # boot_attempt <label> <env assignments...>
  local label="$1"; shift
  local log="${PA10_EVIDENCE}/.s4-boot-$(echo "$label" | tr -c 'a-z0-9' '-').log"
  ( cd "$PLATFORM_API" && env -i PATH="$PATH" HOME="$HOME" "$@" PORT=$((PA10_API_PORT + 50)) \
      timeout 30 npx tsx src/server.ts ) > "$log" 2>&1
  local rc=$?
  if [ "$rc" -eq 0 ] || [ "$rc" -eq 124 ]; then
    check "${label}" "started" "refused"
  else
    check "${label}" "refused" "refused"
  fi
  head -4 "$log" | sed 's/^/      /'
}

SHARED="the-very-same-secret-on-both-sides-AAAAAAAAAAAA"
boot_attempt "ADMIN_JWT_SECRET equal to JWT_SECRET refuses to start" \
  DB_HOST="$DB_HOST" DB_PORT="$DB_PORT" DB_USER="$DB_USER" DB_PASSWORD="$DB_PASSWORD" \
  DB_CONTROL_NAME="$DB_CONTROL_NAME" DB_MAIN_NAME="$DB_MAIN_NAME" \
  MFA_ENC_KEY="$MFA_ENC_KEY" CAPTCHA_PROVIDER=test NODE_ENV=test \
  ADMIN_JWT_SECRET="$SHARED" JWT_SECRET="$SHARED"

boot_attempt "an ADMIN_JWT_SECRET of 8 characters refuses to start" \
  DB_HOST="$DB_HOST" DB_PORT="$DB_PORT" DB_USER="$DB_USER" DB_PASSWORD="$DB_PASSWORD" \
  DB_CONTROL_NAME="$DB_CONTROL_NAME" DB_MAIN_NAME="$DB_MAIN_NAME" \
  MFA_ENC_KEY="$MFA_ENC_KEY" CAPTCHA_PROVIDER=test NODE_ENV=test \
  ADMIN_JWT_SECRET="tooshort" JWT_SECRET="$JWT_SECRET"

boot_attempt "no ADMIN_JWT_SECRET at all refuses to start" \
  DB_HOST="$DB_HOST" DB_PORT="$DB_PORT" DB_USER="$DB_USER" DB_PASSWORD="$DB_PASSWORD" \
  DB_CONTROL_NAME="$DB_CONTROL_NAME" DB_MAIN_NAME="$DB_MAIN_NAME" \
  MFA_ENC_KEY="$MFA_ENC_KEY" CAPTCHA_PROVIDER=test NODE_ENV=test \
  JWT_SECRET="$JWT_SECRET"

echo "  CONTROL: the same command with two different, long secrets is what"
echo "  every other section of this harness starts, and it answers /health."

echo
echo "--- S2/S4: the default-api admin gate's own suite ---------------"
echo "  Source: ${ADMIN_GATE}/tests/platformGate/gate.test.ts"
echo "  Run unmodified. It is lane PA-2's proof, not this lane's."
if GATE="$(cd "$ADMIN_GATE" && npx ts-node -r tsconfig-paths/register --transpile-only \
            tests/platformGate/gate.test.ts 2>&1)"; then
  P="$(printf '%s' "$GATE" | awk '/^# pass /{print $3}' | tail -1)"
  F="$(printf '%s' "$GATE" | awk '/^# fail /{print $3}' | tail -1)"
  check "the admin gate suite: ${P} passed" "${F:-1}" "0" "$PA10_215"
else
  check "the admin gate suite ran" "failed-to-run" "ran" "$PA10_215"
  printf '%s\n' "$GATE" | tail -20 | sed 's/^/      /'
fi
echo "  NOTE: that suite proves the gate against a synthetic router and a"
echo "  FakeDb. It does NOT prove anything about the default-api running on"
echo "  104.194.8.181, which has never had this patch applied."

verdict "S3+S4"
