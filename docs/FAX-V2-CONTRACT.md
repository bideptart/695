# Fax, second round: what the portal, default-api and the SMS service agree on

Written 1 Oct 2026. Four pieces of work are built against this page at the same
time, in separate branches, by people who cannot see each other's code. If
something here turns out to be impossible, say so in your report - do not
quietly pick a different field name.

## Where things are

| Piece | Where it runs | Where its source is |
|---|---|---|
| Portal | nginx serves a build of this repo | `src/`, browser tests in `e2e/` |
| default-api | `/var/www/prod/default-api` (pm2), **compiled `dist/` only, no source** | changed by patch scripts in `server/services-104/` |
| SMS service (`sms-api`) | `/var/www/prod/sms-api` (pm2), one webpack bundle | source `/root/UCAAS/mcm-repos/sms-api`; the fax module is an overlay kept in `server/services-104/sms-api-fax/` and installed by `server/services-104/install-sms-api-fax.sh` |

The request path: portal -> `POST /api/fax/*` on default-api -> default-api adds
what it knows (rate, charge, receiver) and forwards to the SMS service at
`/api/v1/fax/*`. default-api owns the money. The SMS service owns the carrier
call, the history, and the decision that money is owed back or still owed.

**Round 3 - the carrier's credentials travel in a header, not the body.**
default-api hands the SMS service the carrier's credentials with every send
(`telnyx_details`: the API key and the fax application). They used to be in the
body of `fax/send`, and the SMS service's request log writes every body. They now
go in a header, `x-fax-carrier` (a one-line JSON object with the same two
fields), which that log does not write, and are taken out of the body. The SMS
service reads the header and, while the two services differ, still accepts the
old body form. (`docs/FAX-ROUND-3.md` F7; section 7 below is the same rule for
default-api's own log.)

`/api/fax/send`, `/api/fax/list` and `/api/fax/to-number-list` have no validator
in default-api: the body is forwarded as it arrives, so a new field needs no
change there to reach the SMS service.

A fax line belongs to one person (`did_numbers.user_uuid`). Both services refuse
a line that is not assigned to the caller. Nothing below changes that.

## 1. Sending the same fax twice sends it once

**Portal -> `POST /api/fax/send`** gains one field:

    idempotency_key   string, 16-64 characters, [A-Za-z0-9_-]

One key per composed fax. The composer makes it when it opens and keeps it while
from, to and the document stay the same, so pressing Send twice, or retrying
after a network error, carries the same key. It makes a new one after a send
succeeds, and when from, to or the document changes. "Send again" (section 5)
always makes a new one.

**SMS service `sendFax`**, when the key is present, claims it before the carrier
is called. The claim is unique on (company, key).

| Situation | What happens |
|---|---|
| first time | the fax is sent; the claim then records the fax id |
| carrier refuses | the claim is removed, the error is thrown as today (so a retry can work) |
| claim exists and has a fax id | no carrier call; the stored fax is returned with `duplicate: true` beside its fields |
| claim exists, no fax id, under 2 minutes old | HTTP 409, message `This fax is already being sent.` |
| claim exists, no fax id, 2 minutes old or more | treated as abandoned: this request takes it over |

Claims are dropped after 24 hours. A request with no key behaves exactly as
today. A malformed key is a 422.

The SMS service's success envelope is unchanged:
`{ success: true, data: { message, result } }` - `duplicate` is a field of
`result`.

**default-api `sendFax`** charges before it calls the SMS service. So when the
answer has `data.result.duplicate === true` it gives the charge it just took
straight back (`rollbackFaxUsage`) and answers 200 with

    data.fax_details = { duplicate: true, usage_charge_deducted: false,
                         fax_cost: 0, fax_rate, page_count }

A 409 already goes through its existing error path, which refunds and passes the
status and message on.

**Portal**: `fax_details.duplicate` is a success - close the composer and say
"Already sent - not sent again." A 409 shows the server's message and leaves the
composer open.

## 2. The carrier's page count settles the bill

The page count in the send request comes from the browser. It decides what is
charged up front; it is not the last word.

The carrier reports `data.payload.page_count` on `fax.delivered`. The SMS
service's `handleWebhook` settles an outbound, charged fax once, when it reaches
a final status (it already claims the settlement atomically):

| Final status | Carrier pages vs pages charged | `billing` in the answer |
|---|---|---|
| failed | - | `{ action: "refund", credits_deducted, wallet_deducted }` - everything, as today |
| delivered | not reported, or equal | `{ action: "none" }` |
| delivered | fewer | `{ action: "refund", credits_deducted, wallet_deducted, reason: "fewer_pages", billed_pages, carrier_pages }` for `faxRate x (billed - carrier)`, never more than was taken; given back to the wallet first, then to credits (the wallet paid for the last pages) |
| delivered | more | `{ action: "charge", amount, reason: "more_pages", billed_pages, carrier_pages }` for `faxRate x (carrier - billed)` |

Amounts are rounded to 4 decimal places and are never negative.

The fax record gains `settledPages` and `settledCost` (what the customer ended
up paying for), both returned to the portal with the other public fields.
`pageCount` stays what was asked for; `carrierPageCount` stays what the carrier
said.

**Round 3 - a fax also carries `failureDetail` and the attached file's name.**
`failureDetail` is the carrier's own reason for a failure, kept beside
`failureReason` (plain printable text, at most 200 characters, or null); the
portal prints it only in small print under a plain sentence built from
`failureReason`. `fileName` is the name the document had when it was attached
(the composer sends it in `fax/send`, and "Send again" sends the fax's own): it is
stored cleaned (last part of a path, ending `.pdf`, at most 120 characters,
nothing unprintable) and returned with the other public fields, and the portal
titles the fax with it. It is a label and is never used to find a file. A fax
received has the name the stored copy was given. The history rows of
`docs/FAX-ROUND-3.md` C carry `failure_detail` too and never a file name.

**default-api's webhook handler** already acts on `action: "refund"` with the
two amounts, so a part refund needs nothing new. It learns `action: "charge"`:
take `amount` from the company the same way a send does
(`reserveFaxUsage(company, amount, allowCredits)`). If that fails - no balance -
it must not fail the webhook: log one line starting `FAX_SETTLEMENT_SHORTFALL`
with the company, fax id and amount, and answer 200.

**Round 3 - the carrier is answered a bare success.** Every carrier webhook path
(`/api/fax/webhook/inbound`, `/failover`, and the two older addresses under
`/api/v1/webhook/`) answers `{ "success": true }` and nothing else: not the event
back, not whose line it was, and the same for a number that is ours as for one
that is not. An event that could not be settled (the SMS service did not answer, a
refund could not be given back) is answered a bare 503 `{ "success": false }`, so
that the carrier sends it again. An event is kept only once it names one of our
lines, or - with `TELNYX_WEBHOOK_MODE=enforce`, as live since 2 Oct 2026 - once
its signature passed (`docs/FAX-ROUND-3.md` H1 and F5).

## 3. Unread faxes

The SMS service keeps a count on the conversation: `fax_thread.metaData.unread`
(number, 0 when absent).

* an inbound fax reaching `received` for the first time adds 1
* `POST fax/list` for a conversation, page 1, sets it to 0 - unless the body has
  `peek: true`
* `POST fax/to-number-list` already returns `metaData` per row, so `unread`
  comes with it; its result also gains `unreadTotal`, the sum over that fax line

**Portal**: a count on each conversation row that has unread faxes; the total on
the Fax tab; the conversation list refetches every 30 seconds while the Fax tab
is showing and when the window regains focus; when `unreadTotal` goes up while
the page is open, one toast: "New fax from <number>". Opening a conversation
clears its count (the list call does it; refetch the conversation list after).

There is no push in this round. (Round 3 adds one: `docs/FAX-ROUND-3.md` B. The
30-second refresh stays as the fallback.)

## 4. Filtering a conversation

`POST fax/list` `filters` gains two optional fields:

    direction   "outbound" | "inbound"
    status      "delivered" | "received" | "failed" | "pending"

`pending` means any status that is not final (queued, processing, sending,
receiving). Any other value is a 422. Paging and totals apply to the filtered
set.

**Portal**: four choices above a conversation - All, Sent (`direction:
outbound`), Received (`direction: inbound`), Failed (`status: failed`). Changing
the choice goes back to page 1. A filtered view must not clear the unread count:
send `peek: true` whenever a filter is on.

## 5. Send again

Portal only. An outbound fax whose status is `failed` gets a "Send again"
action. It asks first ("Send this fax to <number> again? <n> pages will be
charged."), then calls `POST /api/fax/send` with the fax's own `from`, `to`,
`mediaUrl` (use `storedMediaUrl` when present), `pageCount`, `fileName`, and a
new `idempotency_key`.

## 6. Giving up a fax number

Releasing a fax number in the portal has to give it back to the carrier, or the
company stops paying us and we keep paying the carrier.

As built: Release takes the number off the account at once and keeps it for 30
days, restorable from the Released tab; the nightly job then gives it back to
Telnyx. The number is found at the carrier BY ITS NUMBER and released by the id
that lookup answers with - the id stored on the row at purchase turned out to be
the order line's, not the number's. "The carrier does not list it" is the only
answer that counts as already released; an error or a refusal keeps the row and
is logged (`FAX_NUMBER_RELEASE_REFUSED`). Both release handlers first check the
number is on the caller's own account.

## 7. Nothing secret in the request log

default-api writes every request and response body to
`logs/requests-<date>.log`. The fax purchase answers with Stripe's client secret
(in a field called `payment_intent`), and it is in that file in plain text. The
log line must hide it; the response itself must not change.
