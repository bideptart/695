# Fax and numbers, third round: what is being built and what the two halves agree on

Written 2 Oct 2026. Two people build this at the same time in separate branches:
the server half (default-api patches and the SMS service's fax module) and the
portal half. Where one half needs something from the other, it is written here.
If something here cannot be done as written, say so in your report - do not
quietly pick a different name.

Background, already live since 2 Oct 2026 05:12 UTC: `docs/FAX-V2-CONTRACT.md`
(send once, settlement by the carrier's page count, unread, filters, release) and
`docs/FAX-LICENCE-MODEL.md` (fax as a per-line licence, included pages, usage).
How it went live, and in what order: `docs/FAX-ROLLOUT-RUNBOOK.md`.

Standing rules from the product owner:
* plans, add-ons, prices, allowances and limits live in the DATABASE and reach
  the portal from the server; no figure is typed into code, and a missing one is
  shown as "not set", never as 0 or a guess
* a number bought on this deployment must end up properly recorded, assigned
  and - when given up - properly released, here
* the Stripe account is shared with another deployment and stays so; do not
  build around that

## A. Safety of numbers (server; the portal follows in A5)

**A1. Every number handler acts only on the caller's own company.** Under
`/api/did` and `/api/didw`, any handler that takes a number or a row id from the
request (assign, unassign, forwarding set/remove/release, set default, edit,
release, undo) must find the row scoped to `req.auth.company_uuid` and answer a
missing number and another company's number identically. Two release handlers
were done last round; the rest were found unscoped.

**A2. Releasing a voice number ends in one consistent state.** Today the
portal's Release calls `DELETE /api/did/delete-did/:did_number`, which
terminates the number at the carrier at once and then updates rows by bare
digits - but numbers are stored with a `+`, so the row stays live; and the
portal's dialog promises 30 days and an Undo, which belongs to the other handler
(`DELETE /api/didw/delete-did`, soft delete, nightly release 30 days later). The
server half investigates both handlers, the Released/Undo endpoints, the nightly
job and what the carrier call really is, then makes the smallest change that
gives: (a) the row always marked, in either stored form; (b) Undo never
restoring a number the carrier no longer has; (c) the carrier release actually
happening, once. It reports what the portal must call and what its dialog may
truthfully say. Fax numbers keep last round's behaviour (30 days, then Telnyx).

**A3. A voice number is charged what the server works out.** The purchase
(`POST /api/didw/create-order`) charges the amount the browser sends and stores
that prorated first charge as the number's monthly cost, which renewals then
charge. The server must compute the charge itself (it already computes it and
discards it), ignore or refuse a different amount from the browser, and store
the package's monthly price as the monthly cost.

**A4. A line needs a licence that is staying.** `spare` for adding a fax line
counts licences that continue (ACTIVE), not ones already stopped and merely
running out the period: otherwise a line can outlive its licence. The licence
answer's `spare` follows the same rule; `held` is unchanged.

**A5. Portal.** Whatever A2 reports: the Release dialog and the Released tab say
what is true for a voice number. The voice purchase shows the server's amount
and does not depend on sending one.

## B. Knowing a fax has arrived

**B1. Server.** When an inbound fax first reaches `received`, default-api's
webhook handler (it already learns this from the SMS service's answer) tells the
person the line belongs to, twice over:
* a socket notification, through the same path the number-purchase failure
  notice uses (`sendDidPurchaseFailureSocketNotification` in
  `controllers/Stripe/PaymentController.js` and whatever it calls), with

      { type: "fax_received", did_number, from, fax_id, pages }

* an email to that person: who it is from, which line, how many pages, and a
  link to the Inbox's Fax tab. **No document is attached and none is linked** -
  a fax can carry medical or legal content, and email is not where it belongs.
  If the platform already has a per-person setting for message notifications by
  email, it is honoured; if not, the email is sent and that is reported.

Neither may fail or delay the webhook's answer to the carrier. Once per fax: a
replayed event tells nobody again.

**B2. Portal.** On that notification: refresh the fax conversations at once and
show the same "New fax from <number>" toast the 30-second refresh shows (never
both for one fax). The 30-second refresh stays as the fallback.

## C. A company's fax history (ledger)

    SMS service   POST /api/v1/fax/ledger   { from?, to?, lines?, direction?, status?, page?, limit? }
    default-api   POST /api/fax/ledger      { from?, to?, line?, direction?, status?, page?, limit? }

`from` / `to` are dates (`YYYY-MM-DD`, UTC, inclusive); absent means the current
month. `direction` and `status` as in the conversation filter. `limit` at most
200. Newest first.

default-api shows a company's whole ledger only to somebody who may buy numbers
(the same rule as seeing every line's usage); anybody else gets their own lines.
It adds the person's name per line.

    result = { from, to, total, page, limit, rows: [{
        fax_id, created_at, finished_at, did_number, user_uuid, user_name,
        direction, remote_number, status, failure_reason,
        pages, settled_pages, allowance_pages, charged_pages,
        rate, cost, refunded }] }

It is metadata only: no file name, no document address, no preview. Money as
numbers in dollars; `cost` is what was finally paid for that fax.

**Portal**: on Billing -> Licences & resources -> Fax, a "History" section: the
table, the date range, line / direction / status filters, paging, and "Download
CSV" (built in the browser from the rows the server sent, all pages of the
chosen range).

## D. Cover page (portal only)

In the composer, "Add a cover page": To, From (the line and the sender's name),
date, subject, a short note, and the page count including itself. Built in the
browser as the first page of the PDF that is uploaded, so the server and the
carrier see one document; the page count sent, and the allowance sentence, count
it. Off by default; the choice is remembered per person in the browser.

## E. No figure in the portal (portal only)

The pricing page, the plan comparison and the example statement still take
add-on prices from files in the portal (`src/lib/product-plans.ts`
`CATALOGUE_ADD_ONS`, `src/lib/plan-catalogue.ts` `PLAN_ADD_ONS`). They take them
from the server where a signed-in company can be asked
(`GET /api/company-addon/catalogue`), and say it in words without a figure where
nobody is signed in or the server sends none.

## F. Small things

* **F1 (server)**: `POST /api/did/user-assigned` and the `assigned_did` a person
  record carries include `is_fax_enabled`, so a picker can leave a fax line out
  when an admin edits somebody else. **Portal**: uses it where present.
* **F2 (server)**: a plan-renewal session may call `POST /api/logout`.
* **F3 (server)**: the other request logs (`logs/api.log`, `errors-` and
  `combined-<date>.log`) hide secrets in the address line as `requests-` does.
* **F4 (server)**: `server/services-104/install-log-rotation.sh` - report-only
  unless `--apply` - sets up rotation for pm2's logs and default-api's `logs/`,
  so they stop growing without limit. It changes no application file.

## Not in this round, on purpose

* Shared fax lines (a line used by a team). Every check in three places assumes
  one person per line; it needs its own design.
* Anything about which Stripe account or webhook this deployment uses.
