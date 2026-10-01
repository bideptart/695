#!/usr/bin/env bash
#
# Put a signature check in front of the fax webhooks.
#
# THE HOLE. /api/fax/webhook/inbound and /webhook/failover are mounted with no
# auth middleware - they have to be, Telnyx has no session - and check nothing.
# Anything that can reach the URL can write a fax event into a tenant's history
# with an attacker-chosen media URL. Worse, the inbound handler acts on the
# reply: `billing.action === "refund"` calls rollbackFaxUsage, which credits a
# company's wallet. An unauthenticated endpoint that can move money.
#
# THE FIX. Telnyx signs with Ed25519 over `timestamp|rawBody`. Two things are
# needed and both are installed here:
#
#   1. The RAW bytes. express.json() hands over a parsed object, and
#      re-serialising it does not reproduce what was signed - key order,
#      whitespace and unicode escaping all differ. There is a test for exactly
#      that (dist-files/verifier-test.cjs). So the two fax webhook paths get a
#      parser with a `verify` hook that keeps the buffer, while still handing
#      the handler the parsed object it reads.
#
#   2. The account's public key, from TELNYX_PUBLIC_KEY or from
#      telnyx_details.telnyx_public_key on the website settings row.
#
# THIS INSTALLS IN OBSERVE MODE AND IS NOT FINISHED UNTIL YOU FLIP IT.
# Observe verifies, logs the verdict and lets everything through, so installing
# it changes no behaviour. Watch for "verified" in the log against real inbound
# faxes, then set TELNYX_WEBHOOK_MODE=enforce. Enforce refuses anything that
# does not verify, a missing key included - which is why the observe period is
# not optional.
#
# DIST PATCH. /var/www/prod/default-api ships compiled JS with no src/, so the
# source patches 02 and 03 cannot be applied there as written. A rebuild from
# source would revert this.
#
#   bash apply-webhook-signature.sh            # report only
#   bash apply-webhook-signature.sh --apply    # patch, back up, syntax-check

set -uo pipefail

APP=/var/www/prod/default-api
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC="$HERE/dist-files"
MARKER="MCM_TELNYX_WEBHOOK_SIGNATURE_V1"

APP_JS="$APP/dist/app.js"
FAX_ROUTE="$APP/dist/routers/faxRoute.js"
VERIFIER="$APP/dist/helpers/TelnyxWebhookVerifier.js"
MIDDLEWARE="$APP/dist/middlewares/TelnyxWebhookAuth.js"

APP_JS_MD5=87d16b63b16baca61bd27b9a5cb30a2e
FAX_ROUTE_MD5=fe9b537f75a91448c1db085c1ae2f712

APPLY=""
[ "${1:-}" = "--apply" ] && APPLY=1
STAMP=$(date +%Y%m%d-%H%M%S)

die() { echo; echo "STOPPING: $*"; exit 1; }

for f in "$APP_JS" "$FAX_ROUTE"; do [ -f "$f" ] || die "not found: $f"; done
for f in "$SRC/TelnyxWebhookVerifier.js" "$SRC/TelnyxWebhookAuth.js"; do
  [ -f "$f" ] || die "missing source file: $f"
done

if grep -q "$MARKER" "$APP_JS" && grep -q "$MARKER" "$FAX_ROUTE"; then
  echo "already patched ($MARKER present in both files) - nothing to do."
  exit 0
fi

echo "== files and md5s =="
for pair in "$APP_JS:$APP_JS_MD5" "$FAX_ROUTE:$FAX_ROUTE_MD5"; do
  f="${pair%:*}"; want="${pair##*:}"
  got=$(md5sum "$f" | awk '{print $1}')
  printf '   %-52s %s\n' "$(basename "$f")" "$got"
  [ "$got" = "$want" ] || die "$(basename "$f") md5 does not match the file this patch
  was written against ($want). Somebody has changed it. Re-read the file and
  re-cut the patch rather than forcing it."
done

echo "== anchors =="
ANCHOR_APP_PARSER='const jsonParser = express_1.default.json({ limit: "5mb" });'
ANCHOR_APP_ELSE='    else {
        jsonParser(req, res, next);
    }'
ANCHOR_ROUTE_IN='faxRoute.post("/webhook/inbound", (0, responseHelper_1.catchErrors)(fax.handleInboundFaxWebhook));'
ANCHOR_ROUTE_FAIL='faxRoute.post("/webhook/failover", (0, responseHelper_1.catchErrors)(fax.handleFaxFailoverWebhook));'

count() { python3 -c "import io,sys; print(io.open(sys.argv[1],encoding='utf-8').read().count(sys.argv[2]))" "$1" "$2"; }
for pair in "$APP_JS|$ANCHOR_APP_PARSER" "$APP_JS|$ANCHOR_APP_ELSE" "$FAX_ROUTE|$ANCHOR_ROUTE_IN" "$FAX_ROUTE|$ANCHOR_ROUTE_FAIL"; do
  f="${pair%%|*}"; a="${pair#*|}"
  n=$(count "$f" "$a")
  printf '   %-52s %s occurrence(s)\n' "$(echo "$a" | cut -c1-50)" "$n"
  [ "$n" = "1" ] || die "expected exactly 1 occurrence of that anchor in $(basename "$f"), found $n."
done

if [ -z "$APPLY" ]; then
  echo
  echo "Report only. Re-run with --apply to patch."
  exit 0
fi

echo "== backups =="
for f in "$APP_JS" "$FAX_ROUTE"; do
  cp -a "$f" "$f.bak-telnyx-webhook-$STAMP" || die "could not back up $f"
  echo "   $f.bak-telnyx-webhook-$STAMP"
done

echo "== new files =="
install -m 0644 "$SRC/TelnyxWebhookVerifier.js" "$VERIFIER" || die "could not install the verifier"
install -m 0644 "$SRC/TelnyxWebhookAuth.js" "$MIDDLEWARE" || die "could not install the middleware"
echo "   $VERIFIER"
echo "   $MIDDLEWARE"

python3 - "$APP_JS" "$FAX_ROUTE" "$MARKER" <<'PY' || die "patching failed"
import io, sys
app_js, fax_route, marker = sys.argv[1], sys.argv[2], sys.argv[3]

src = io.open(app_js, encoding='utf-8').read()
anchor = 'const jsonParser = express_1.default.json({ limit: "5mb" });'
add = anchor + '''
/*''' + marker + '''*/
/* Signed webhooks that still need a PARSED body.

   The Stripe path above is handed the raw Buffer as `req.body` and parses it
   itself inside `constructEvent`. The fax handlers do not work that way - they
   read `request.body.data.payload` - so they need the parsed object AND the
   exact bytes Telnyx signed. `verify` gives both; adding these paths to
   webhookEndpoints instead would hand the handler a Buffer and break it.

   Re-serialising the parsed object is not an option: key order, whitespace and
   unicode escaping all differ from what was signed, so the signature would
   never match. dist-files/verifier-test.cjs tests exactly that case. */
const signedJsonEndpoints = new Set([
    "/api/fax/webhook/inbound",
    "/api/fax/webhook/failover",
]);
const signedJsonParser = express_1.default.json({
    limit: "5mb",
    verify: (req, _res, buf) => {
        req.rawBody = Buffer.from(buf);
    },
});'''
if src.count(anchor) != 1:
    sys.stderr.write('app.js parser anchor moved\n'); sys.exit(1)
src = src.replace(anchor, add)

els = '''    else {
        jsonParser(req, res, next);
    }'''
new_els = '''    else if (signedJsonEndpoints.has(normalizedPath)) {
        signedJsonParser(req, res, next);
    }
    else {
        jsonParser(req, res, next);
    }'''
if src.count(els) != 1:
    sys.stderr.write('app.js else-branch anchor moved\n'); sys.exit(1)
src = src.replace(els, new_els)
io.open(app_js, 'w', encoding='utf-8').write(src)

r = io.open(fax_route, encoding='utf-8').read()
inbound = 'faxRoute.post("/webhook/inbound", (0, responseHelper_1.catchErrors)(fax.handleInboundFaxWebhook));'
failover = 'faxRoute.post("/webhook/failover", (0, responseHelper_1.catchErrors)(fax.handleFaxFailoverWebhook));'
if r.count(inbound) != 1 or r.count(failover) != 1:
    sys.stderr.write('faxRoute anchors moved\n'); sys.exit(1)

r = r.replace(inbound, '''/*''' + marker + '''*/
const TelnyxWebhookAuth_1 = require("../middlewares/TelnyxWebhookAuth");
/* Telnyx has no session, so these cannot sit behind `auth` - they sit behind a
   signature check instead. Until this existed they checked nothing: anything
   that could reach the URL could write a fax event into a tenant's history,
   forge a delivery receipt, or fail a delivered fax, which refunds it.

   Installed in OBSERVE mode: it logs the verdict and lets the request through.
   Not finished until TELNYX_WEBHOOK_MODE is set to enforce. */
faxRoute.post("/webhook/inbound", TelnyxWebhookAuth_1.default, (0, responseHelper_1.catchErrors)(fax.handleInboundFaxWebhook));''')
r = r.replace(failover, 'faxRoute.post("/webhook/failover", TelnyxWebhookAuth_1.default, (0, responseHelper_1.catchErrors)(fax.handleFaxFailoverWebhook));')
io.open(fax_route, 'w', encoding='utf-8').write(r)
print("   patched app.js and faxRoute.js")
PY

echo "== syntax =="
FAILED=""
for f in "$APP_JS" "$FAX_ROUTE" "$VERIFIER" "$MIDDLEWARE"; do
  if node --check "$f" >/dev/null 2>&1; then
    printf '   %-52s OK\n' "$(basename "$f")"
  else
    printf '   %-52s FAILED\n' "$(basename "$f")"; FAILED=1
  fi
done
if [ -n "$FAILED" ]; then
  cp -a "$APP_JS.bak-telnyx-webhook-$STAMP" "$APP_JS"
  cp -a "$FAX_ROUTE.bak-telnyx-webhook-$STAMP" "$FAX_ROUTE"
  rm -f "$VERIFIER" "$MIDDLEWARE"
  die "a patched file failed node --check. Everything restored; nothing changed."
fi

echo
echo "DONE - installed in OBSERVE mode. Restart to pick it up:"
echo "    pm2 restart default-api"
echo
echo "Then watch:   pm2 logs default-api --lines 200 | grep telnyx-webhook"
echo "Flip on once you see 'verified':"
echo "    echo 'TELNYX_WEBHOOK_MODE=enforce' >> $APP/.env && pm2 restart default-api"
echo
echo "Rollback:"
echo "    cp -a $APP_JS.bak-telnyx-webhook-$STAMP $APP_JS"
echo "    cp -a $FAX_ROUTE.bak-telnyx-webhook-$STAMP $FAX_ROUTE"
echo "    rm -f $VERIFIER $MIDDLEWARE && pm2 restart default-api"
