#!/usr/bin/env bash
# Send the wholesale service its own key: identities, proofs, supporting
# documents, addresses and number orders.
#
#   bash server/services-104/apply-wholesale-key.sh            # check only, changes nothing
#   bash server/services-104/apply-wholesale-key.sh --apply
#   bash server/services-104/apply-wholesale-key.sh --rollback <stamp>
#
# WHY (found 19-20 Oct 2026)
#   default-api reaches wholesale-api.mycountrymobile.com through
#   helpers/DidwwHelper.js callDidwwRequestWholeSaleApi (20 calls: identity
#   add/update/delete, proof and supporting-document uploads and types, address
#   add/update/delete, did/order/status, did/manageDid, did/assign/identity/address).
#   It sent DID_WW_KEY - 695's DIDWW key - and the wholesale service answers
#   401 "The provided API-KEY is invalid." The same key WORKS at DIDWW itself
#   (api.didww.com proof_types / supporting_document_templates: 200), so the key
#   is fine; it is the wrong one for this service. No wholesale key exists in
#   any env file on the server.
#
# BEFORE RUNNING --apply
#   1. Get an API key for 695 from whoever runs wholesale-api.mycountrymobile.com
#      (ask them to allow 695's server address, 45.58.113.194, if keys are tied
#      to an address - their 401 reply names the caller's IP).
#   2. Put it in /var/www/prod/default-api/.env as   WHOLESALE_API_KEY=<the key>
#      (never commit it; add a row to docs/SHARED-CONFIG-REGISTER.md only if it
#      turns out to be shared with Unified).
#
# WHAT IT CHANGES
#   Only the wholesale call: its Api-Key header becomes WHOLESALE_API_KEY when
#   that is set. Every direct DIDWW call (WW_HEADER2 is used by those too) keeps
#   DID_WW_KEY. Without WHOLESALE_API_KEY the behaviour is exactly as before.
#   --apply first asks the wholesale service, read-only, whether it accepts the
#   new key, and stops if it does not. Then: backup, patch, restart default-api
#   (a few seconds; sessions live in the database, nobody is signed out), health
#   check, and the old file put back by itself if default-api does not come up.
set -euo pipefail

APP=/var/www/prod/default-api
FILE=$APP/dist/helpers/DidwwHelper.js
ENV_FILE=$APP/.env
MARK=MCM_WHOLESALE_KEY_V1
MODE="${1:---check}"
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
PROBE_URL=https://wholesale-api.mycountrymobile.com/api/did/supporting/document/templates

say() { printf '%s\n' "$*"; }
die() { printf 'STOPPED: %s\n' "$*" >&2; exit 1; }

healthy() {
  # A list request with no token must be refused by the running API, quickly.
  local code
  for _ in $(seq 1 30); do
    code=$(curl -s -o /dev/null -w '%{http_code}' -X POST http://127.0.0.1:3000/api/user/list || true)
    if [ "$code" = "401" ]; then return 0; fi
    sleep 1
  done
  return 1
}

env_value() { grep -E "^$1=" "$ENV_FILE" | tail -1 | cut -d= -f2- | sed -E 's/^["'"'"']//; s/["'"'"']$//'; }

probe() { # probe <key> -> prints the HTTP status the wholesale service gives that key
  curl -s -m 15 -o /dev/null -w '%{http_code}' -X POST -d '{}' \
    -H 'Accept: application/json' -H 'Content-Type: application/json' -H "Api-Key: $1" "$PROBE_URL" || echo 000
}

case "$MODE" in
  --rollback)
    want="${2:-}"; [ -n "$want" ] || die "give the stamp: --rollback <stamp>"
    [ -f "$FILE.bak-wholesalekey-$want" ] || die "no backup $FILE.bak-wholesalekey-$want"
    cp -a "$FILE.bak-wholesalekey-$want" "$FILE"
    pm2 restart default-api >/dev/null
    healthy && say "Rolled back $want and healthy." || { say "Rolled back, but not healthy - check: pm2 logs default-api"; exit 1; }
    exit 0 ;;
  --check | --apply) ;;
  *) die "unknown option $MODE (use --check, --apply or --rollback <stamp>)" ;;
esac

[ -f "$FILE" ] || die "$FILE not found"
ANCHOR='headers: Object.assign(Object.assign({}, didHelper_1.WW_HEADER2), extraHeaders),'
already=0
grep -qF "$MARK" "$FILE" && already=1
if [ "$already" = 0 ]; then
  [ "$(grep -cF "$ANCHOR" "$FILE")" = 1 ] || die "the line to change is not in $FILE exactly once - nothing changed"
fi

say "=== 1. the keys (values are never printed) ==="
ww=$(env_value DID_WW_KEY || true)
wk=$(env_value WHOLESALE_API_KEY || true)
say "  DID_WW_KEY:        $([ -n "$ww" ] && echo set || echo MISSING)  -> wholesale says $( [ -n "$ww" ] && probe "$ww" || echo -)"
if [ -n "$wk" ]; then
  code=$(probe "$wk")
  say "  WHOLESALE_API_KEY: set  -> wholesale says $code"
else
  code=""
  say "  WHOLESALE_API_KEY: NOT SET (add it to $ENV_FILE first)"
fi
say "  code: $([ "$already" = 1 ] && echo "already applied ($MARK)" || echo "not applied")"

if [ "$MODE" = "--check" ]; then
  say ""
  say "Check only. Nothing changed."
  exit 0
fi

[ -n "$wk" ] || die "WHOLESALE_API_KEY is not in $ENV_FILE - nothing changed"
[ "$code" = "200" ] || die "the wholesale service refused WHOLESALE_API_KEY (HTTP $code) - nothing changed. Ask them to check the key and to allow 45.58.113.194."

say "=== 2. installing ==="
cp -a "$FILE" "$FILE.bak-wholesalekey-$STAMP"
if [ "$already" = 0 ]; then
  python3 - "$FILE" "$ANCHOR" "$MARK" <<'PY'
import sys
path, anchor, mark = sys.argv[1:4]
text = open(path, encoding="utf-8").read()
new = (f"/* {mark}: the wholesale service has its own key; DID_WW_KEY is 695's DIDWW key "
       "and stays on every direct DIDWW call. */ "
       "headers: Object.assign(Object.assign({}, didHelper_1.WW_HEADER2), "
       "(process.env.WHOLESALE_API_KEY ? { \"Api-Key\": process.env.WHOLESALE_API_KEY } : {}), extraHeaders),")
assert text.count(anchor) == 1
open(path, "w", encoding="utf-8").write(text.replace(anchor, new))
PY
  node --check "$FILE" || { cp -a "$FILE.bak-wholesalekey-$STAMP" "$FILE"; die "patched file does not parse - put back, nothing changed"; }
fi
say "  backup $FILE.bak-wholesalekey-$STAMP"

say "=== 3. restarting default-api (a few seconds) ==="
pm2 restart default-api >/dev/null
if healthy; then
  say "  healthy."
else
  say "  default-api did not come back healthy - restoring and restarting."
  cp -a "$FILE.bak-wholesalekey-$STAMP" "$FILE"
  pm2 restart default-api >/dev/null
  healthy && die "restored $STAMP and healthy; the change is NOT in" || die "STILL NOT HEALTHY - check: pm2 logs default-api"
fi
say ""
say "Done ($STAMP). Test: Numbers > Identities & addresses > Add identity - the Proofs and"
say "Supporting Documents lists load and Add New works. To back out: $0 --rollback $STAMP"
