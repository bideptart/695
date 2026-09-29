#!/usr/bin/env bash
#
# Give a failed number purchase an EMAIL, not just a socket event.
#
# THE BUG. A customer bought a fax number, was told "Order Created
# Successfully", and no number ever arrived. `buy-did-numbers` only authorizes
# the card; the number is ordered afterwards by the Stripe webhook. When that
# fails the server does the careful thing - rolls back, cancels the
# authorization so nobody is charged - and then calls
# sendDidPurchaseFailureSocketNotification, which sends:
#
#     email_notification: null,
#     socket_notification: { ... status: "failed" ... }
#
# Socket only. It reaches somebody who still has the tab open, and the checkout
# closes the modal on "success", so they usually do not. The last thing the
# customer ever hears is that it worked.
#
# THE FIX. One field. `template: false` with a raw HTML body is supported and is
# already how inbound-SMS, missed-call and voicemail mail is sent
# (helpers/personNotify.js line 248), so this needs no new mail template.
#
# This is a DIST patch. /var/www/prod/default-api ships compiled JS with no
# src/, so a source patch cannot be applied there. A rebuild from source would
# revert this - see the signup-lead-gate note in ../signup-v2/README.md.
#
#   bash apply-failure-email.sh            # report only
#   bash apply-failure-email.sh --apply    # patch, back up, syntax-check

set -uo pipefail
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"

APP=/var/www/prod/default-api
F="$APP/dist/controllers/Stripe/PaymentController.js"
EXPECTED_MD5=8f63cacd500ad295f2f006185317b3a1
MARKER="did-purchase-failure-email"
APPLY=""
[ "${1:-}" = "--apply" ] && APPLY=1

die() { echo; echo "STOPPING: $*"; exit 1; }

[ -f "$F" ] || die "not found: $F"

if grep -q "$MARKER" "$F"; then
  echo "already patched ($MARKER present) - nothing to do."
  exit 0
fi

ACTUAL_MD5=$(md5sum "$F" | awk '{print $1}')
echo "file:     $F"
echo "md5:      $ACTUAL_MD5"
if [ "$ACTUAL_MD5" != "$EXPECTED_MD5" ]; then
  die "md5 does not match the file this patch was written against
  ($EXPECTED_MD5). Somebody has changed it. Re-cut the patch rather than
  forcing it - read the file first."
fi

# The anchor is the three lines that open the FAILURE notification. The file has
# a second 'email_notification: null' elsewhere; this sequence occurs once.
ANCHOR='            yield SmsController_1.SmsController.sendNotification({
                type: "did_purchase",
                email_notification: null,'
COUNT=$(python3 - "$F" <<'PY'
import io,sys
a='            yield SmsController_1.SmsController.sendNotification({\n                type: "did_purchase",\n                email_notification: null,'
print(io.open(sys.argv[1],encoding='utf-8').read().count(a))
PY
)
echo "anchor:   $COUNT occurrence(s)"
[ "$COUNT" = "1" ] || die "expected exactly 1 anchor, found $COUNT."

if [ -z "$APPLY" ]; then
  echo
  echo "Report only. Re-run with --apply to patch."
  exit 0
fi

BAK="$F.bak-${MARKER}-$(date +%Y%m%d-%H%M%S)"
cp -a "$F" "$BAK" || die "could not back up"
echo "backup:   $BAK"

python3 - "$F" <<'PY' || exit 1
import io, sys
p = sys.argv[1]
src = io.open(p, encoding='utf-8').read()
anchor = ('            yield SmsController_1.SmsController.sendNotification({\n'
          '                type: "did_purchase",\n'
          '                email_notification: null,')
# did-purchase-failure-email: the customer is emailed, not only socketed.
replacement = (
'            const failureEmailNumber = String(didNumberText || "").replace(/[<>&"]/g, "");\n'
'            const failureEmailHtml = [\n'
'                \'<div style="font-family:system-ui,Segoe UI,Arial,sans-serif;color:#1F2933;line-height:1.5">\',\n'
'                "<p>Hello" + (String((user && user.first_name) || "").trim() ? " " + String(user.first_name).replace(/[<>&"]/g, "") : "") + ",</p>",\n'
'                "<p>We could not finish setting up " + (failureEmailNumber ? "<b>" + failureEmailNumber + "</b>" : "the number you ordered") + ", so the order was cancelled.</p>",\n'
'                \'<p style="border-left:3px solid #1F3A5F;padding:8px 12px;margin:12px 0"><b>Your card has not been charged.</b> The payment was only authorised, and that authorisation has been released. Depending on your bank it can take a few days to disappear from your statement.</p>\',\n'
'                "<p>Nothing is reserved, so you can try again whenever you like. If this keeps happening, reply to this email and quote the number above.</p>",\n'
'                \'<p style="color:#5A6572;font-size:13px">My Country Mobile</p>\',\n'
'                "</div>",\n'
'            ].join("");\n'
'            yield SmsController_1.SmsController.sendNotification({\n'
'                type: "did_purchase",\n'
'                /* did-purchase-failure-email: this was `null`, so a failed\n'
'                   purchase reached only an open tab. template:false with a raw\n'
'                   html body is how personNotify already sends mail. */\n'
'                email_notification: {\n'
'                    subject: failureEmailNumber\n'
'                        ? "We could not complete your number purchase (" + failureEmailNumber + ")"\n'
'                        : "We could not complete your number purchase",\n'
'                    body: failureEmailHtml,\n'
'                    template: false,\n'
'                },')
if src.count(anchor) != 1:
    sys.stderr.write("anchor count changed under us\n"); sys.exit(1)
io.open(p, 'w', encoding='utf-8').write(src.replace(anchor, replacement))
print("patched")
PY

if ! node --check "$F" >/dev/null 2>&1; then
  cp -a "$BAK" "$F"
  die "patched file failed node --check. Restored from backup; nothing changed."
fi
echo "syntax:   node --check OK"
echo
echo "DONE. Restart to pick it up:   pm2 restart default-api"
echo "Rollback:                      cp -a $BAK $F && pm2 restart default-api"
