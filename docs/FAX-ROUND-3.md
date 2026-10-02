# Fax and numbers, third round: what was built

Written 2 Oct 2026 as the contract between the server half and the portal half.
Brought up to date the same day so that it describes the round **as built**, at
the integration commit `65af1b9d` (the default-api patch's cut there is
`ddf3913f18a2`). A lot joined the round after the contract was written - the
safety of a number through its whole life, the fax history, the plans and
add-ons wiring (W), a security pass on default-api (S and SR), four last items
(Z), the included-number rule and what their review added (R) - and all of it is
here now.

Background, already live since 2 Oct 2026 05:12 UTC: `docs/FAX-V2-CONTRACT.md`
(send once, settlement by the carrier's page count, unread, filters, release) and
`docs/FAX-LICENCE-MODEL.md` (fax as a per-line licence, included pages, usage).
How round 3 goes live, and in what order: `docs/FAX-ROLLOUT-RUNBOOK.md`.

How a rule is written here: what the server does; the sentence a person is
shown, copied from the code; the status; the way out, where there is one; and
the test that pins it. Sections and rule numbers are the ones the code's own
comments use (A1, F7, W3, S5, SR1, Z1 ...), so a comment that says "docs/
FAX-ROUND-3.md, A3" lands on A3 below. Section N is new and has no letter in
the code: it tells the life of a number in order, and points at the rules that
make it so.

Where the code is, all under `server/services-104/`:

| What | Where | Installed by |
|---|---|---|
| default-api's changes: 45 compiled files patched, 10 helpers installed, marker `MCM_NUMBERS_ROUND3_V1` | `numbers-round-3/patch_dist.py` | `apply-numbers-round-3.sh` |
| the decisions about numbers and fax, and the reads and calls they need | `numbers-round-3/numbersRound3.js`, `numbersRound3Store.js`, `voiceCarrier.js` | the same |
| the decisions that close data exposure | `numbers-round-3/exposure.js`, `exposureStore.js` | the same |
| the plans and add-ons decisions | `plan-wiring/planWiring.js`, `planWiringStore.js` | the same |
| the fax licence helpers, brought to `MCM_FAX_LICENCE_V2` | `fax-licence/faxLicence.js`, `faxLicenceStore.js` | the same (and `apply-fax-licence.sh`) |
| the log redaction, brought up to date | `fax-settlement/requestLogRedaction.js` | the same |
| the SMS service's fax module | `sms-api-fax/` | `install-sms-api-fax.sh` |
| log rotation, and the scrub of old logs | `log-rotation/` | `install-log-rotation.sh` |
| the one-off that takes off sale the stock rows of numbers a company has already had | `retire-released-stock.sh`, `numbers-round-3/retireStock.js` | run by a person; not installed into default-api |

Test files are named below by these short forms:

    R3/x    numbers-round-3/test/x        PW/x    plan-wiring/test/x
    LIC/x   fax-licence/test/x            SET/x   fax-settlement/test/x
    SMS/x   sms-api-fax/x                 LOG/x   log-rotation/test/x

Standing rules from the product owner:
* plans, add-ons, prices, allowances and limits live in the DATABASE and reach
  the portal from the server; no figure is typed into code, and a missing one is
  shown as "not set", never as 0 or a guess
* a number bought on this deployment must end up properly recorded, assigned
  and - when given up - properly released, here
* a number that has been released, or has expired, never goes back on sale
  (2 Oct 2026; the rule is a test by that name in `R3/patched-cron.test.cjs`,
  and section N11 lists every place that keeps it)
* the Stripe account is shared with another deployment and stays so; do not
  build around that

## A. Safety of numbers

**A1. Every number route acts only on the caller's own company.** These routes
found the number, or its row, by the number or the id alone, so anybody signed
in to any company could act on another company's number by naming it. Each now
looks inside the caller's company, and answers another company's number exactly
as one that is not there. What happens to a company's own number is unchanged.

| Route | What it could do to another company's number | Answer now |
|---|---|---|
| `POST /api/did/assign-did/:uuid` | give its free number to one of the caller's people, or take it from whoever had it | answered as a number that is already assigned - what a number that does not exist has always been answered |
| `POST /api/did/remove-assign-did` | unassign it, and clear it as a caller ID | not found inside the caller's company; nothing of theirs is read or changed |
| `POST /api/did/remove-forward-call-actions` | take its call handling off | "DID number not found." |
| `POST /api/did/call-forwarding` | rewrite its call handling | not found; the write is held to the caller's company as well |
| `GET /api/did/release-forwarding/:did_number` | take it off its account | "DID number not found" |

The two forwarding routes also cleared the number as a caller ID for anybody on
the platform who had it; they clear it for the caller's company's people only.
`release-forwarding`'s helper (`CommonHelper.releaseDidForwarding`) found the
number a second time by the number alone; it is now handed the row - its id and
its company - by each of its three callers: the route, the hourly job for a
company whose plan lapsed long ago, and a lost payment dispute (which could have
taken a number that had been released and sold on from the company that has it
now). `set-default-did`, `assign-to-ivr` and the rename were already the
caller's own. Tests: `R3/patched-numbers.test.cjs`, `R3/patched-purchase.test.cjs`
(the helper, the dispute), `R3/patched-cron.test.cjs` (the lapsed company).

**A2. Releasing a call number ends in one state.** The portal's Release
(`DELETE /api/did/delete-did/:did_number`) terminated the number at the carrier
at once and then marked the row by its bare digits - numbers are stored with a
`+`, so the row stayed live - while its dialog promised 30 days and an Undo. And
the nightly job's release posted to an address the carrier does not have, so it
could only fail. Now every number, on either release route, is out of service at
once, kept 30 days, and restorable from Numbers > Released; no carrier is called
at Release. The whole of it, in order, is section N. Tests:
`R3/patched-numbers.test.cjs`, `R3/patched-cron.test.cjs`, `R3/rules.test.cjs`.

**A3. A call number is charged what the server works out.** The purchase
(`POST /api/didw/create-order`) charged the amount the browser sent, and that
prorated first charge was kept as the number's monthly cost, which renewals then
charged. Now:

* what is charged is the server's own sum: the package's monthly price in
  proportion to the days left in the plan period, for one number, times how many
  are being bought;
* an amount from the browser is only checked. More than a cent away from the
  server's, the purchase is refused, 422, and nothing is authorised: "The amount
  due for this number is $X, not $Y. Nothing was charged - please refresh the
  page and try again." (for several: "for these N numbers"). A request that
  sends no amount is charged the server's;
* a number whose price cannot be worked out is not sold, 422: "This number's
  price is not set, so it cannot be bought here." With no days left in the
  period, 422: "There are no days left in this billing period to charge a number
  for. Renew the plan, then buy the number.";
* the answer gains `amount`, `monthly_price` and `numbers`, so the portal can
  show the server's figure;
* the number's row keeps the package's monthly price - which is what every
  renewal charges - and not the first charge. Three numbers bought together
  each keep one number's monthly price. An included number
  (`POST /api/didw/claim-included`) keeps a monthly cost of 0.

There is no way out switch: the server's sum is the sum. Tests:
`R3/patched-purchase.test.cjs` (with the real payment webhook), `R3/rules.test.cjs`.

**A4. A line needs a licence that is staying.** `spare` for adding a fax line is
`continuing - consumed`: licences that are ACTIVE, less the lines in use. A
licence that has been stopped and is running out its period is still `held`, and
still counts towards the most a company may hold, but no line can be added on
it: 409 "No fax licence is spare." The licence answer's `spare` follows the same
rule. It is in the licence helpers (`MCM_FAX_LICENCE_V2`), which the round-3
script installs. Test: `LIC/licence.test.cjs`.

**A5. Portal.** The Release dialog and the Released tab say what is true for a
call number, show how long each released number has left, and show the server's
own sentence when bringing one back is refused. The purchase shows and sends the
server's amount, takes the right one from a refusal, and says what the server
charged once the order is taken.

**A6. A plan with no fax rate card is not sold a licence.** With no rate card
there is nothing to price a page by, so such a plan is treated as one the
licence is `NOT_AVAILABLE` on: the licence answer says `on_sale: false` with
"Fax is not available on your plan yet."; the add-on card says the same; a
quote, a purchase, an "included" grant and adding a line are refused with it
(422); and a send is refused, 422, before anything is claimed or charged: "Faxes
cannot be sent on your plan yet: it has no fax rates. Faxes you receive are not
affected." A line that exists still receives. Tests: `LIC/licence.test.cjs`,
`R3/patched-fax.test.cjs`. (`docs/FAX-LICENCE-MODEL.md` has the model.)

**A8. Who may spend the company's money, and release its numbers.** Buying or
stopping an add-on asked only for a session; the release routes asked for a
permission key no role tree has, and only logged. They ask now for the keys the
saved role trees carry, under `PERMISSION_ENFORCE`:

| Routes | Permission | Way out (`.env`, then restart) |
|---|---|---|
| `POST /api/company-addon/buy`, `/cancel` | `billing.action.change_plan` ("Change Plan" under Billing in the role editor) | `ADDON_PERMISSION_MODE=report` |
| `DELETE /api/did/delete-did/:did_number`, `POST /api/did/undo-release/:uuid`, `GET /api/did/release-forwarding/:did_number`, `DELETE /api/didw/delete-did/:did_number` | `virtual_numbers.action.release` ("Release" under Virtual Number) | `NUMBER_RELEASE_PERMISSION_MODE=report` |

Somebody whose role does not hold the key is answered 403, with the key in the
answer's `permission`. The account owner always passes. If the role cannot be
checked at all, the answer is 403 too - enforce is never quietly open. Each way
out turns its own guards, and only those, back into a log line (`permissionGuard:
report mode, would have refused`). The catalogue, what is held, a quote, and the
list of numbers waiting to be released still need only a session. Test:
`R3/patched-routes.test.cjs`.

## N. The life of a number

This section is the explanation the owner asked for: one number, from the day
it is bought to the day it is gone. Rules N5 and N6 include what default-api's
jobs did before this round; what round 3 changed is said in each.

**N1. Where a number comes from.** Two places. The **carrier**: a call number is
ordered at the voice carrier when it is bought. The **platform's own stock**
(table `did_inventory`): call numbers bought ahead of demand. A stock row says
one of six things - `free`, `held`, `ordering` (on sale, or being sold this
minute), `sold` (with the buyer's company on it), `failed`, `released`. A number
bought off the stock keeps its row for good, `sold` to its buyer: that is the
ordinary state of a customer's number and says nothing by itself.

**N2. It is bought.** The three ways this round touches (the sign-up's own
purchase routes are as they were):

* **paid for** - `POST /api/didw/create-order`, charged the server's sum (A3);
* **included with a seat** - `POST /api/did/assign-number`, or
  `POST /api/didw/claim-included`: no payment, one number per included number
  the seat has left, counted when it is used (the included-number rule, in Z);
* **a fax line** - `POST /api/fax/assign-line`, on a spare fax licence, at a
  monthly cost of 0 because the licence carries it (`docs/FAX-LICENCE-MODEL.md`).

When a call number is ordered, the platform's own stock is asked first. If the
number is on it, the claim turns that row from `free` or `held` to `sold`, to
the buyer, and no carrier is called for it; an order of stock numbers only is
answered from the stock. If the rest of an order has to go to the carrier, what
the order took from the stock is put back - and only that (Z1). And whichever
way a number is bought, its stock row is taken for the buyer again at the moment
its number row is written (R2).

Three routes that ordered a number some other way - with no sign-in, at the
amount the browser sent, or on the body's word that a payment had succeeded -
are retired (S4, S5).

**N3. It is assigned to one person.** A number's row carries one person
(`user_uuid`). `POST /api/did/assign-did/:uuid` gives a number on the caller's
own account to one of the caller's own people, and can move it from one of them
to another; another company's number is not there (A1). A fax line is one
person's too, and is given to somebody from its own action, not as a call
number.

**N4. The tenant releases it.** Two routes are Release, each behind the release
permission (A8): `DELETE /api/did/delete-did/:did_number` (the portal's
Release) and `DELETE /api/didw/delete-did/:did_number`. They now do the same
thing. The number is found on the caller's own account - asked for with or
without its `+`, stored with or without one - and that one row, by its id, is
marked released (`deleted_at`). At once it is nobody's, has no call handling,
and is nobody's caller ID in that company. **No carrier is called.** The person
is told one of two sentences, true whichever way the nightly job is set:

* a call number: "Number released. It is kept for 30 days in case you need it
  back. After that it cannot be brought back."
* a fax line: "Number released. It is kept for 30 days in case you need it back,
  then given back to the carrier."

A number that is another company's, is not there, or is already released: 404
"That number is not on this account." - the same answer for all three, so the
route cannot be used to find out which numbers are in use. A third route,
`GET /api/did/release-forwarding/:did_number`, also takes a number off its
account, whatever its name says; it stands behind the same permission and acts
only on the caller's own number (A1). Test: `R3/patched-numbers.test.cjs`.

**N5. Or it expires with the plan.** Two jobs mark a number released without
anybody pressing Release, and both write the same mark as N4, so everything
from N6 on is the same for an expired number as for a released one:

* every hour, at minute 8: for a company whose plan is `EXPIRED` and expired
  more than 30 days ago, every number of the company is taken off its account.
  Round 3: each is taken off by its own row's id, on that company - not
  "whichever row holds the number", which could have been another company's;
* every night at 02:30 UTC, before anything else: a live number whose renewal
  date is more than 30 days old is marked released - unless it is an included
  number (never removed for a stale date), unless its company's plan is
  `ACTIVE` (an overdue renewal is a billing problem, not a reason to take the
  number away), and unless its company cannot be read (a number is not removed
  on missing information).

**N6. It is kept for 30 days.** A released number stays in `did_numbers` with
its release date. `GET /api/did/pending-release` lists the company's released
numbers with `released_at`, `release_on` and `days_left` (30 on the first day);
that is Numbers > Released. Through the 30 days the carrier still has the
number, the row has no person and no routing, a fax line's licence is spare
again, and the stock row of a number bought off the stock still says `sold`, to
the company that released it - so nobody else can buy it.

**N7. Undo, and when Undo is refused.** `POST /api/did/undo-release/:uuid`,
behind the release permission. The row must be one of the caller's own
company's, released less than 30 days ago; otherwise 404: "That number is not
waiting to be released, or its 30 days are over and it can no longer be brought
back." Then, in this order:

1. Is the number in use again, or back in stock? Then it is not brought back,
   and the carrier is not asked. 409: **"This number has been given out again,
   or returned to stock, since it was released, so it cannot be brought back."**
   "In use again" is: a live row holds the number, in any company, in either
   stored form; or the number was released a second time since; or its stock
   row says `free`, `held` or `ordering`; or its stock row says `sold` to
   another company (or to nobody). A number the company itself bought off the
   stock is NOT in use again - its stock row says `sold`, to that company, and
   it comes back. An older release of the same number does not hold back the
   Undo of the latest one.
2. The number's carrier is asked, now - a read: Telnyx for a fax line, the
   voice carrier for a call number. If it cannot be asked, nothing is changed.
   503: **"This number could not be checked with the carrier just now, so it
   was not brought back. Nothing was changed. Please try again in a moment."**
   and a `NUMBER_UNDO_UNCHECKED` line in the error log.
3. If the carrier no longer lists the number, or lists it as already told to
   let go, it is not brought back - the row would show a number that does not
   ring, and bill for it. 409: **"The carrier no longer has this number, so it
   cannot be brought back."**
4. A fax line also needs a fax licence that is spare (A4) - the one it had may
   have gone to another line since, or been stopped. 409: "No fax licence is
   spare." It is counted and written under the lock that adding a line takes,
   so two Undos cannot both pass on one licence. A call number needs no licence
   and takes no lock.

When all of that passes the number is back on the account, unassigned and
unrouted: "<number> is back on the account. It is unassigned and has no
forwarding; set those up again from Numbers." There is no way out switch for
the three refusals. Test: `R3/patched-numbers.test.cjs`.

**N8. After 30 days: what the nightly job does first, for every number.** The
job runs at 02:30 UTC and takes each row released 30 days ago or more. Before
any carrier is thought of, it asks whether the number is **in use again** (the
same four things as N7.1). If it is, the old row is archived, **no carrier is
told anything**, the number's routing and its stock row are not touched, and one
line says why: `NUMBER_RELEASE_SUPERSEDED number=... reason=...`. If it cannot
be found out, nothing is released and the row is kept for the next night. This
holds for a fax number and a call number alike. A row whose company's database
name cannot be found is no longer skipped before anything asks which carrier
holds it (`NUMBER_RELEASE_NO_COMPANY_DATABASE`). Test: `R3/patched-cron.test.cjs`.

**N9. The nightly job and a fax number.** Telnyx is asked for the number, by
its number:

* it lists it: the number is given back, by the id Telnyx has just answered
  with, and the row is archived;
* it does not list it: there is nothing to give back; the row is archived;
* it cannot be asked, or refuses: the row is kept, `FAX_NUMBER_RELEASE_REFUSED`
  is logged, and it is tried again the next night.

`FAX_NUMBER_RELEASE_MODE=report` in `.env` keeps fax numbers, and only those,
and writes `FAX_NUMBER_RELEASE_REPORT` instead (from round 2; unchanged).

**N10. The nightly job and a call number.** The voice carrier is asked for the
number, by its number (a read). What it says decides:

| The carrier says | What the job does | Line |
|---|---|---|
| it does not list the number | nothing to give back; the row is archived. This is the only thing that means "already gone" | `VOICE_NUMBER_ALREADY_RELEASED` |
| listed, and already down as terminated | not asked a second time; the row is archived | `VOICE_NUMBER_ALREADY_RELEASED` |
| listed and live, and `VOICE_NUMBER_RELEASE_MODE=release` | the routing is cleared, the carrier is told to terminate it by the id it has just given, the row is archived | `VOICE_NUMBER_RELEASED` |
| listed and live, and the mode is anything else (the default) | **the carrier is told nothing**; the row is kept and counted as waiting | `VOICE_NUMBER_RELEASE_REPORT` |
| listed and live, but the company's database cannot be found | the row is kept: a number is not given up on missing information | `VOICE_NUMBER_RELEASE_REFUSED` |
| it cannot be asked, or its answer cannot be read, or it refuses the termination | the row is kept and tried again the next night; never read as "not listed" | `VOICE_NUMBER_RELEASE_REFUSED` |

Every release the job makes or finds is recorded in `wholesale_api_logs`
(action `releaseNumber`). A row that is archived is gone from `did_numbers`, so
the next night asks nothing about it: a number is given back once. Each run
that had at least one number to look at ends with `VOICE_NUMBER_RELEASE_PENDING
count=<n>` - the call numbers past their 30 days that the carrier still holds
and that are still being paid for - in the error log when n is above 0, and
then `completed. Processed=<n>, Failed=<n>, HeldNotReleased=<n>.` A number that
is waiting is not a failure. Why the release is off by default, and what to do
before switching it on, is in the runbook. Tests: `R3/patched-cron.test.cjs`,
`R3/rules.test.cjs`.

**N11. The stock row, and the rule that a released or expired number never
goes back on sale.** "On sale" is a stock row that says `free` (or `held`, which
becomes free again, or `ordering`). The rule is kept in these places, and
nowhere is it left to chance:

1. **Release writes nothing to the stock.** The row stays `sold`, to the
   company that released the number, through its 30 days (N6).
2. **When the carrier has given the number up** - terminated by the job, found
   already terminated, or no longer on the carrier's account - the stock row
   sold to that company is marked **`released`**, with a note saying which and
   when ("given back to the carrier <date>, after its 30 days released",
   "already terminated at the carrier ...", "no longer on the carrier's account
   ..."). Never `free`: a number the carrier no longer has cannot be sold. It is
   written in the same transaction as the archive - both, or neither and the row
   is kept for the next night - and logged as `NUMBER_SHELF_ROW_RELEASED`. Only
   the row sold to the releasing company is written; a row in stock, or sold to
   somebody else, is never touched by a release. `released` is where a stock row
   ends: a second night changes nothing.
3. **While the call-number release is switched off** and the carrier still
   holds the number, the stock row stays `sold` to the company that released it:
   not on sale, and to nobody else.
4. **Undo does not bring back a number that is stock again** or was sold to
   another company (N7.1), so a number cannot be on an account and on sale.
5. **The nightly job does not give back a number that is stock again** (N8), so
   a number on sale is not terminated under a buyer.
6. **A stock number is put back on sale only by the order that took it** (Z1):
   never one whose row merely reads `sold`, never for another company, and never
   while any number row - live, or released and waiting out its 30 days - holds
   the number. A number left where it is, is logged `NUMBER_SHELF_NOT_PUT_BACK`.
7. **No number row is written for a number that is on sale, or somebody
   else's** (R2): before any number row is written, the number's stock row is
   taken for that company again and read back, so two orders of one company can
   no longer leave a number on an account and on sale.
8. **The stock rows that were put back on sale before this round** are taken off
   sale by a one-off script, `retire-released-stock.sh` (R4).
9. **The test** "a number that has been released, or has expired, never goes
   back on sale" (`R3/patched-cron.test.cjs`) runs every way the nightly job can
   end such a number and checks the stock row is never on sale afterwards; then
   it reads every file of the patched tree for a statement that updates a stock
   row to `free`, `held` or `ordering`. There are four, and none is reached by a
   release or an expiry: one places a hold on a free number, two let go of a
   hold that was never a sale, and one is the put-back of point 6. A fifth such
   statement fails the test. The test reads statements that update a stock row;
   how a new stock row is first added - an insert by the stock purchase script
   - is outside it.

## B. Knowing a fax has arrived

**B1. Server.** When an inbound fax first reaches `received`, the SMS service's
answer to the webhook says `first_received: true` - for one event in a fax's
life, and never again: a replayed event, a second "received", an event that came
together with the one that won, and a fax we sent all say false
(`SMS/src/repositories/FaxRepository.ts`). On that word, default-api tells the
person the line belongs to, twice over:

* in the browser: a notification of type `fax_received`, through the path every
  notification takes, whose payload is

      { type: "fax_received", did_number, from, fax_id, pages }

  (`from` and `pages` may be null). It is always sent when the person has an
  extension for it to be addressed to;
* by e-mail, subject "New fax from <number> on <line>": who it is from, which
  line, how many pages, and a link to the Inbox's Fax tab (`/inbox?tab=fax`) -
  or, when the portal's address cannot be found, "Sign in and open Inbox, then
  Fax, to read it." **No document is attached and none is linked**; the message
  says so: "The fax itself is not attached to this message and is not linked
  from it: a fax can carry private information, so it is only shown once you
  have signed in." The e-mail follows the person's own choice for message
  e-mails (My Account > Notifications); somebody who never chose gets one.

The notice is started and not waited for: it cannot fail the webhook or delay
the answer to the carrier, and money is settled as before whatever happens to
it. The person is looked up inside the line's company; a line that belongs to
nobody tells nobody. One line per fax: `FAX_RECEIVED_NOTIFIED`,
`FAX_RECEIVED_NOBODY_TO_TELL` or `FAX_RECEIVED_NOTIFY_FAILED` - ids and the line
only. Tests: `R3/patched-fax.test.cjs`, `R3/rules.test.cjs`.

**B2. Portal.** On that notification the fax conversations are asked for again
at once, and "New fax from <number>" is said once for one fax - known by its id,
whichever of the push and the 30-second refresh sees it first. The 30-second
refresh stays as the fallback. The notice shows in the bell as a fax, and
`/inbox?tab=fax` opens the Inbox on its Fax tab.

## C. A company's fax history (ledger)

    SMS service   POST /api/v1/fax/ledger   { from?, to?, lines?, direction?, status?, page?, limit? }
    default-api   POST /api/fax/ledger      { from?, to?, line?, direction?, status?, page?, limit? }

**C1. What may be asked.** `from` / `to` are days (`YYYY-MM-DD`, UTC, both
included); absent means the current month. A fax belongs to the day it was
created. `direction` is `outbound` or `inbound`; `status` is `delivered`,
`received`, `failed` or `pending`. `page` starts at 1; `limit` is 50 when absent
and at most 200 - more is refused, not quietly cut down. Newest first.
default-api refuses what is wrong, 422, with one sentence: "From must be a date
written as YYYY-MM-DD.", "To must be a date written as YYYY-MM-DD.", "From must
not be after To.", "Line must be a fax number.", "Direction must be outbound or
inbound", "Status must be delivered, received, failed or pending", "Page must be
a whole number of at least 1.", "Limit must be a whole number from 1 to 200."
(The SMS service holds the same rules, in sentences of its own.)

**C2. Whose faxes.** The route asks for a session and nothing more; the
controller decides. Somebody who may buy numbers (`virtual_numbers.action.buy`)
is shown the company's whole history, or the one line they name. Anybody else is
shown the lines assigned to them, or the one of those they name; a line that is
not theirs is answered as a line with no faxes, and somebody with no fax line is
answered empty without the SMS service being asked. The permission is asked
strictly: a permission switch set to `report` does not widen what is seen, and a
check that fails shows less, not more. The company is the session's; a company
named in the body is not listened to. The SMS service answers for the caller's
company only, whatever line is named, and reads a `lines` list that is left out
as "every line" and an empty one as "none".

**C3. What comes back.**

    result = { from, to, total, page, limit, rows: [{
        fax_id, created_at, finished_at, did_number, user_uuid, user_name,
        direction, remote_number, status, failure_reason, failure_detail,
        pages, settled_pages, allowance_pages, charged_pages,
        rate, cost, refunded }] }

`failure_detail` (the carrier's own words for a failure; plain text, at most 200
characters) joined the row after the contract was written. Money is a number of
dollars; `cost` is what was finally paid for that fax, and 0 when the whole
charge went back. `refunded` is true only when money really went back.
default-api adds the line's person (`user_uuid`, `user_name`).

**C4. It is metadata only.** No file name, no document address, no preview. The
SMS service takes a named list of fields out of its database, and each service
builds each row field by named field, so nothing of the document can reach the
answer even if a record carried it. If the SMS service's answer cannot be read:
502 "The fax history could not be read. Please try again." - never an empty
history. Tests: `R3/patched-fax.test.cjs`, `R3/rules.test.cjs`,
`R3/patched-routes.test.cjs`, `SMS/src/helpers/fax.test.ts`,
`SMS/test/fax-flow.integration.test.ts`.

**Portal**: on Billing -> Licences & resources -> Fax, a "History" section: the
table, the date range, line / direction / status filters, paging, and "Download
CSV" (built in the browser from the rows the server sent, all pages of the
chosen range; a cell a spreadsheet would run is written as text). A figure the
server did not send is said in words, never as 0.

## D. Cover page (portal only)

In the composer, "Add a cover page": To, From (the line and the sender's name),
date, subject, a short note, and the page count including itself. Built in the
browser as the first page of the PDF that is uploaded, so the server and the
carrier see one document; it is counted in the page count sent, in the allowance
sentence, and against the most pages one fax may carry. Off unless the person
turned it on in that browser; only that one choice is remembered, per person -
nothing typed on a cover page is kept.

## E. No figure in the portal (portal only)

The pricing page, the plan comparison and the example statement no longer take
add-on prices from files in the portal; the two typed price lists are deleted,
with a test that fails if an add-on price is typed in again. A signed-in
company's add-ons come from `GET /api/company-addon/catalogue`. What each plan
sells as an add-on - included, its price, sold separately, not available - comes
from the plan list's own rows (W4), on the pricing page and in Billing's plan
comparison, with a sentence where the server sends none. The next bill is
printed from the server's answer (W2).

## F. Small things

**F1. A person's numbers say which are fax lines.** `POST /api/did/user-assigned`
and the numbers a person record carries (the person's own, and the people list)
include `is_fax_enabled`. **Portal**: a fax line is left out of the caller-ID
choice for another person. Test: `R3/patched-numbers.test.cjs`.

**F2. A plan-renewal session may sign out - itself.** `POST /api/logout` was not
on the list of routes that session may call, so the portal could not end it;
and once the plan had been paid for it was refused everything. It is let through
whatever the plan's state. A body that names anybody but the session's own
person is refused, 403: "A plan renewal session can only sign itself out." The
session gains no other route. Test: `R3/patched-session.test.cjs`.

**F3. The other logs go through the redaction.** `logs/api.log` (the access
log) and `logs/errors-<date>.log` and `logs/combined-<date>.log` - written by
`app.js`, `helpers/responseHelper.js` and the thirteen `services/*ApiService.js`
loggers - pass each finished line through the same redaction as
`logs/requests-<date>.log`. Only the text written changes. Test:
`R3/patched-logs.test.cjs`.

**F4. Log rotation.** `install-log-rotation.sh` - report-only unless `--apply` -
changes no application file and restarts nothing. It writes two files and sets
owners and modes:

* `/etc/logrotate.d/mcm-pm2-logs`: pm2's own logs are renamed and the pm2 daemon
  is told to reopen them (never copied and truncated), weekly or once a log
  passes 100M, 30 rotated files kept per log;
* `/etc/cron.daily/mcm-service-logs`: the two services' own `logs/` files are
  compressed once their last line is 7 days old and deleted once it is 90 days
  old - never a file a process has open, and never by truncating; `api.log` is
  renamed, not truncated, once it passes 50 MB;
* the two services' `logs/` directories become mode 700 and the files in them
  600, owned by the user the service runs as. What they were is recorded beside
  the backups in `/var/backups/mcm-log-rotation`.

The figures are the script's defaults and are set in its environment (the table
at the end). Test: `LOG/install-log-rotation.test.sh`.

**F5. A carrier event is kept only once it is known to be ours.** The fax
webhooks kept a copy of every event before anything was checked. Now: with
`TELNYX_WEBHOOK_MODE=enforce` the event is kept at once, as before - the
signature check has already refused everything else. Otherwise it is kept only
once it names a number on this platform. The failover webhook and the two older
addresses follow the same rule. Test: `R3/patched-fax.test.cjs`.

**F7. The carrier's key leaves the request body.** default-api sent the Telnyx
credentials to the SMS service in the body of every fax send, and that service's
request log wrote every body. They go in a header, `x-fax-carrier`, and are left
out of the body. The SMS service reads the header - a header that cannot be read
is refused, 422, with "Fax is not configured for this account.", never passed
over in favour of the body - and still accepts the old body form while the two
services differ. The SMS service's install also puts its own request log through the
redaction (S8), and `install-log-rotation.sh --scrub-old` masks what is already
written. Tests: `R3/patched-logs.test.cjs`, `R3/rules.test.cjs`,
`SMS/src/helpers/fax.test.ts`.

## G. A failed fax, an open conversation, the file's name, the preview

These four were added by message while the round was being built; the runbook
called them G1 to G4.

**G1. A failed fax says why.** The SMS service keeps the carrier's own account
of a failure beside the short reason (`failureDetail`: plain printable text, at
most 200 characters), and says the charge went back only when money really did.
**Portal**: a plain sentence, with the carrier's code kept in small print.

**G2. An open conversation keeps itself current (portal only)** while a fax in
it is still on its way, and is left alone once every fax is finished.

**G3. A fax is called by the name it was attached under.** The composer sends
`fileName`; it is kept cleaned - the last part of a path, nothing unseen, ending
`.pdf`, at most 120 characters. It is a label: nothing is ever found, fetched or
stored by it.

**G4. No preview is asked of the carrier.** The composer no longer asks for one,
and a preview link on a carrier event is kept on a fax we sent only if the send
asked for one. A received fax is as it was.

Test for the server half of G1, G3 and G4: `SMS/src/helpers/fax.test.ts`.

## H. What the carrier is answered

**H1. That the event was taken, and nothing else.** The fax webhooks answered
with the whole event back and whose line it was (the person's id, their
company's id, their name), and with a different status for a number that is ours
than for one that is not. Every path answers 200 `{ "success": true }` now - an
event we will never be able to use is answered exactly like one that was taken,
so the answer does not say which numbers are ours. An event that could not be
settled (the SMS service did not answer, the database was away, a refund could
not be given back) is answered a bare 503 `{ "success": false }`, so that the
carrier sends it again; one line says why (`FAX_WEBHOOK_NOT_SETTLED`, or
`FAX_WEBHOOK_NOT_USED` for an event that will not come again) and never carries
the event. The four addresses are `/api/fax/webhook/inbound`,
`/api/fax/webhook/failover`, `/api/v1/webhook/fax` and
`/api/v1/webhook/fax-failover`. Tests: `R3/patched-fax.test.cjs`,
`R3/patched-routes.test.cjs`, `R3/rules.test.cjs`.

## W. Plans and add-ons, wired through

**W1. A plan is changed by paying for it.** `POST /api/plan/change/request` with
`type: "IMMEDIATE"` wrote the company's plan there and then - no payment, no
check of who asked or of what plan. Nothing sends it. It is refused whatever
else the body says, 422, and nothing is written: "A plan is changed by paying
for it." Every other `type` is a request for the next billing date, and is held
to what the renewal can act on:

| What is asked | Answer (422) |
|---|---|
| neither an upgrade, a downgrade nor a cancellation | "Say whether this is an upgrade, a downgrade or a cancellation." |
| a plan that is not for sale (hidden, switched off, deleted, not there) - unless it is the company's own plan, for a change of cycle | "That plan cannot be chosen." |
| a cycle the plan has no price for | "That plan has no price for the billing cycle chosen." |
| a cycle the renewal cannot run - only 1 month and 12 months move a plan's end date forward | "That billing cycle cannot be chosen." |

A cancellation names no plan to check. That route, and
`GET /api/plan/cancel/request/:uuid` which withdraws a request, now ask for
`billing.action.change_plan`: 403 without it; the account owner passes. Way out:
`PLAN_CHANGE_PERMISSION_MODE=report`. The plan list and a plan's details still
need no session. Tests: `PW/rules.test.cjs`, `PW/patched-plans.test.cjs`,
`R3/patched-routes.test.cjs`.

**W2. The next bill a company is shown is what the renewal will charge.**
`POST /api/user/current-plan-detail` showed the plan's price today times the
seats. The renewal job's own rule for which price a plan renews at was moved
into `helpers/planWiring`; the job calls it, and so does this answer:

* a trial renews at the price it was bought at;
* a paid company renews at the price it bought at while it is on that plan and
  that cycle, and at the plan's price today once it has changed either or has no
  purchase on record;
* seats waiting to be given up are not charged for;
* when a plan change has been asked for at the next billing date, the new plan
  and its cycle are priced; a pending cancellation is nothing to pay.

`original_price` and `next_billing_amount` are now worked out that way, and the
answer gains

    next_bill = { plan_amount, addons: [{ addon_id, name, qty, unit_price,
                  amount, included }], addons_amount, total }

in dollars, before tax: the plan's part, each add-on the renewal would charge
for (one the plan includes at 0 with `included: true`; one that has been stopped
is not there), and the total. A part that cannot be worked out is `null`, and
then so is the total - never 0 - with a `NEXT_BILL_UNKNOWN` line. Test:
`PW/patched-plans.test.cjs` (the renewal job itself is run and compared).

**W3. What a company holds survives a change of plan.** Every write that
replaces a company's feature tree with a plan's own - a renewal, an upgrade, a
trial's upgrade, the back office's plan move - is followed by putting back the
switches of the add-ons the company holds: the key stored on each held row,
whether or not the row was charged for. It never fails the payment; what could
not be put back is one line, `ADDON_SWITCHES_NOT_KEPT`. And at a renewal that
also changes the plan, "included" is asked of the plan being renewed ONTO, not
the one being left. Test: `PW/patched-plans.test.cjs`.

**W4. The plan list says how each plan sells each add-on.** Every row of
`GET /api/plan/list` - what the signed-out pricing page and Billing both read -
gains `addons`: every add-on on sale, in the catalogue's order, as

    { id, name, per, state, price, setup_fee, purchasable, reason }

It is made from the card the tenant catalogue answers a company on that plan
with, so the two cannot disagree. `price` is the plan's own price when it has
one, else the catalogue's; 0 when `INCLUDED`; `null` when it is not set - a 0
that is not "included" is no price, not a free add-on. Nothing internal is in
it (no switch name, no grants, no catalogue row's id): the list is answered to
people who are not signed in. If the add-ons cannot be read the list is still answered, with
`addons: null` and a `PLAN_LIST_ADDONS_UNREAD` line.

What the three states do, for every add-on:

| `state` | The card, and the plan list | At buy time (`/api/company-addon/quote`, `/buy`) | At renewal |
|---|---|---|---|
| `NOT_AVAILABLE` | not purchasable: "Not available on your plan." | refused, 422, before any card is touched: "This add-on is not available on your plan." | a row already held is not re-priced or removed: it renews at the price on the row |
| `ADD_ON` (also when the plan says nothing) | the plan's own price when it has one, else the catalogue's. An own price that is not a price: not purchasable, "This add-on has no usable price on your plan." | charged the server's sum - the price for the rest of the period, plus the one-off fee - and recorded at the price the payment carried | renews at the price on the row: quantity x unit price x the months of the period |
| `INCLUDED` | price 0, no one-off fee, `included: true` | no payment at all; recorded there and then - the row, its switch, a ledger entry for no charge: "This add-on is included in your plan. It has been added at no charge." The limits still apply | charged nothing for the period, and its switch is put back. The row keeps its price for the day the plan stops including it |

For `fax`, a plan with no fax rate card is `NOT_AVAILABLE` whatever the plan's
override says, with "Fax is not available on your plan yet." (A6). Tests:
`PW/rules.test.cjs`, `PW/patched-plans.test.cjs`, `LIC/patched-addons.test.cjs`,
`LIC/licence.test.cjs`.

**W5. Fax is a licence, not a plan switch.** The plan-entitlement guard no
longer ties `/api/fax` to the plan's `messages.access.FAX` switch: the day
`PLAN_ENFORCE` is set, it would have refused a company that had bought fax on a
plan whose tree says FAX false. Who may use fax is decided where the licence is
counted. Test: `PW/patched-plans.test.cjs`.

**W6. A paid add-on is recorded from its own row.** An add-on was looked up in
a copy of the catalogue that is up to a minute old: one bought within a minute
of the back office creating it, or switching it back on, was charged and not
recorded. It is recorded from its catalogue row, read when the payment succeeds
- by the request that paid, and by the payment webhook. An add-on switched off
between its quote and its payment is still recorded: it has been paid for.
Tests: `LIC/patched-fulfil.test.cjs`, `PW/patched-plans.test.cjs`.

## S. Closing data exposure

The security pass that joined the round (S2 to S8), and what an independent
review of the same day added (SR1, SR4, SR5; its SR2 is S8 and its SR3 is S3).
One rule per route or helper: who may call it now, what it answered before,
what it answers now.

**S2. The internal code is not taken from an address.** The internal routes
accepted the internal secret as `?securityCode=`; an address is what access
logs, proxies and browser histories keep. It is read from the `x-secure-code`
header (or the body) only: the same code in the address is answered 403. The
private network passes as before. The SMS service's own barrier is changed the
same way by its install. Test: `R3/patched-exposure.test.cjs`.

**S3. Signing out ends the caller's own sessions.** `POST /api/logout` took the
person from the body, in all three of its kinds (`single`, `all`,
`except_himself`): anybody signed in could end every session of anybody, in any
company. A body that names the caller, or nobody, is the caller. A body that
names somebody else is refused, 403, and nothing is ended: "You can only sign
out your own sessions." Nobody signed in: 401. An administrator signing somebody
else out is `POST /api/person/sign-out/:uuid`, which is not changed. Tests:
`R3/patched-exposure.test.cjs`, `R3/exposure-rules.test.cjs`.

**S4. Routes with no sign-in.**

| Route | Before | Now |
|---|---|---|
| `POST /api/didw/callback` (the carrier's order callback; it cannot have a sign-in) | kept a copy of whatever anybody posted, and rewrote number rows by the order id in the body - a body with no order id matched every row that has none | acts only on an order this platform placed; fills in a number only on a row still waiting for one, never rewrites a row that holds a number; keeps a copy only of a callback about an order of ours. The answer is the same 200 whatever was done; what was ignored is logged `NUMBER_CALLBACK_IGNORED` |
| `POST /api/did/inventory/hold`, `/inventory/release` | no sign-in: anybody could mark the whole stock held | a session, or the token the sign-up handed back; otherwise 401 |
| `POST /api/did/inventory/claim` | no sign-in: anybody could mark stock sold to a company of their choosing | the same, and the claim is for the caller's own company whatever the body says; another company named: 403 "That company is not yours." |
| `POST /api/didw/reservation/general`, `/reservation/quantity` (reserving a number at the carrier) | no sign-in | a session or the sign-up's token; otherwise 401 |
| `POST /api/plan/calculate-tax` | answered any company's billing address and plan price to anybody who named the company | a request that names no company goes through as before (the sign-up's price). One that names a company needs a session or the sign-up's token (401 without), and the company must be the caller's own (403 "That company is not yours.") |
| `POST /api/plan/customize-plan` (the contact form) | open, unlimited | open by design; rate-limited |

Reading what is in stock, and the lists somebody choosing a number reads before
they have an account, stay open. Tests: `R3/patched-exposure.test.cjs`,
`R3/patched-routes.test.cjs`.

**The eight retired routes.** Each answers 410 `{ success: false, message }`,
reads nothing from the request and calls nothing. Nothing in the portal calls
any of them.

| Route | What it did | Its sentence |
|---|---|---|
| `GET /api/did/list` | answered the carrier account's whole number list - every company's - to anybody at all | "This route has been retired." |
| `GET /api/did/owned-list` | the same | "This route has been retired." |
| `POST /api/didw/list` | the same | "This route has been retired." |
| `GET /api/didw/owned-list` | the same | "This route has been retired." |
| `POST /api/didw/order` | a test route that placed a carrier order, with no sign-in | "This route has been retired. Numbers are bought with POST /api/didw/create-order." |
| `POST /api/did/create-order` | the legacy order route; it charged the amount the browser sent | the same sentence (asked only of somebody signed in: 401 without a session) |
| `POST /api/did/complete-did-process` | ordered a number when the body said the payment had succeeded | "This route has been retired. A number is ordered when its payment is confirmed; nothing more needs to be sent." (401 without a session) |
| `GET /api/numbers/release/:uuid` | emptied the call handling of the number with that id - any company's - for anybody signed in (SR1) | "This route has been retired. Call handling is taken off a number with POST /api/did/remove-forward-call-actions." (401 without a session) |

There is no switch that brings one back; the back-out of the whole patch does.

**S5. A number is not ordered without its payment.** `POST /api/did/assign-number`
ordered at the carrier and took no payment, and never looked whether the seat
had an included number left. It is the included-number rule, in Z.

**S6. An upload goes into the caller's own company's storage.**
`POST /api/media/upload/url` took the company from the body: a signed-in person
could be handed an upload address inside another company's storage. With a
session the company is the session's; a body that names another is refused, 403,
and the media service is not asked: "You can only upload to your own company's
storage." `POST /api/media/get-bucket-size` is answered for the caller's own
company; another named: 403 "You can only ask about your own company's
storage." What the media service is then asked with is the session's own
company, not the body's text for it (R1). The internal upload route, which
proves itself with the internal secret and has no session, is as it was. Test:
`R3/patched-exposure.test.cjs`.

**S7 and SR4. Nothing from a request is pasted into a statement.** The number
type in the price lookup (`packages_type`) was written into the statement as
text. It is refused unless it has the shape of a type - letters, digits, `_` and
`-`, at most 40 - 422 "That number type is not known."; and what is left is
handed to the statement as a value. The back office's plan features go into the
role trees as a value too. Test: `R3/patched-exposure.test.cjs`.

**S8 (SR2). A fax document's address is not written to a log whole.** A fax is
fetched by its carrier with no sign-in, so its address is the only thing between
the document and whoever reads a log. In default-api's request log, access log
and error logs, and in the SMS service's request log:

* the file part of `/api/media/direct/<company>/fax/<file>` is masked; the
  company's part stays readable. A meeting recording's address
  (`.../video_recording/<file>`) is masked the same way;
* the fields that carry a document's address - `mediaUrl`, `storedMediaUrl`,
  `originalMediaUrl`, `previewUrl`, `media_url`, `original_media_url`,
  `preview_url` - are masked whole, by name;
* a signed address keeps its address and loses what makes it work
  (`X-Amz-Signature`, `X-Amz-Credential`, `X-Amz-Security-Token`, `Signature`,
  `sig`);
* the carrier's API key is masked by its name (`telnyx_details`, `api_key`), by
  its shape, and inside text that was escaped; and the code the log viewer is
  opened with (`securityCode`) is masked in an address.

The SMS service's install puts its own request log through the same rules, and
stops sending, in an error answer, where in its code the error happened.

**What the log scrub rewrites.** `install-log-rotation.sh --scrub-old` passes
every log a service's own logger has already written - `requests-<date>.log`,
`combined-<date>.log`, `errors-<date>.log` and the rotated copies of `api.log`,
plain, `.1` and `.gz`, in both services - through the same redaction the live
logger uses, one line at a time. It prints counts and never a value. A file that
needs masking is written anew beside the original and renamed over it; a file
that needs none is not touched. **There is no way back from it, on purpose** - a
copy of the old file would be a copy of the secrets. The file a service is
appending to today (and `api.log` itself) is read and counted, never rewritten:
run the scrub again after 00:00 UTC. A file a process has open is skipped.
Tests: `R3/patched-logs.test.cjs`, `SET/redaction.test.cjs`,
`SMS/src/helpers/requestLogRedaction.test.ts`, `LOG/install-log-rotation.test.sh`.

**SR1. A row is found by its id and the caller's company - never by its id
alone.** The same shape, wherever it was found:

| Route | Before | Now |
|---|---|---|
| `GET /api/numbers/release/:uuid` | see the retired routes | retired; its handler is kept to the caller's company as well |
| `POST /api/ai/receptionist/add-did`, `/remove-did` | the body's call handling was written onto any company's number | the number must be the caller's company's; another is answered as one that is not there, 422 "Number not found.", and is not touched. The agent is told the id of the row that was found (R1) |
| `POST /api/numbers/list` | a filter pair naming the company column replaced the caller's company with "anything": every company's numbers | a filter may name only a column the list shows; any other pair is dropped |
| `POST /api/billing/list` | the same: every company's payments | a filter may name only a column of the bill that is searched by (the portal sends `bill_no`) |
| `POST /api/user/list`, `POST /api/user/device-securities` | the same: every company's people, and signed-in devices | a pair naming a column companies are kept apart by, or a secret column, is dropped |
| a saved card (a wallet top-up, the end of a trial, a renewal, a seat purchase) | found by its id alone | the caller's company's, or it is not there; an id that is not plain text finds nothing (R1) |
| `POST /api/payment/charge`, `POST /api/payment/upgrade-trial-plan` | took the company from the body: anybody signed in could pay to change another company's plan and seats, or end its trial | the company is the caller's own; another named: 403 "That company is not yours." `charge` also asks for `billing.action.change_plan` (403 without; way out `PLAN_CHANGE_PERMISSION_MODE=report`) |
| `POST /api/identity/did/assign` | found the number by the number alone | the caller's company's number, or "Didnumber not found" (Z4 has the rest) |

Tests: `R3/patched-exposure.test.cjs`, `R3/patched-routes.test.cjs`,
`R3/exposure-rules.test.cjs`.

**SR5. The interactive API documents are served only when asked for by name.**
`/api-docs` was served whenever `ENVIRONMENT` was anything but `production` - an
empty or mistyped setting put every route on the public internet. It is served
only when `SWAGGER_PUBLIC=true`; without it the path does not exist (404). Test:
`R3/patched-exposure.test.cjs`.

## Z. The last four items, and the included-number rule

**Z1. A number a company has is never put back on sale.** An order for several
numbers takes each one that is on the platform's own stock; when the rest must
go to the carrier, what was taken is put back. "Taken" meant "its stock row says
sold" - which is what the row of a number the company bought long ago says too -
so an order naming a stock number the company already had, beside a carrier
number, put the customer's live number back on sale. Now a stock row is put back
only when THIS order took it (the claim's own count of rows changed), only for
the company whose order it was, and never when a number row holds the number -
on an account, or released and waiting out its 30 days. A row left where it is,
is logged `NUMBER_SHELF_NOT_PUT_BACK`. If it cannot be found out, nothing is put
on sale and the order goes on. What the review added to it is R2. Tests:
`R3/patched-stock.test.cjs`, `R3/rules.test.cjs`.

**Z2. The six back-office mounts were audited; nothing was changed.** Six
back-office routers are mounted with no guard at the mount (`/api/admin/company`,
`/campaign`, `/organisation`, `/ai`, `/alerts`, `/otp`). Every route under them
carries the administrator's guard itself. The one that does not -
`POST /api/admin/organisation/get-meta-data` - is a domain's public branding,
read by the sign-in page, and answers no key but the payments provider's
publishable one. `R3/patched-routes.test.cjs` holds the full table, so a route
added without the guard fails the tests.

**Z3. The billing list answers what the billing screens read.** A row of
`POST /api/billing/list` carried every column of the payment - the provider's
charge id and payment-method id, the address and browser it was paid from, the
provider's response text, who paid - to any member of the company. It carries
21 columns now: `uuid`, `bill_no`, `plan_uuid`, `type`, `mode`, `desc`,
`amount`, `total_amount`, `total_license`, `promo_applied`, `promo_discount`,
`refund_amount`, `refund_date`, `last_four_digit`, `brand`, `status`,
`purchase_detail`, `tax_amount`, `tax_percentage`, `tax_detail`, `created_at`.
A column added to the table later is not in the answer until it is added to that
list. Test: `R3/patched-exposure.test.cjs`.

**Z4. An identity, an address and a proof are their owner's company's.** The
regulatory-identity routes found a row by its id alone: anybody signed in could
change or delete any company's identity, at the carrier too, or put another
company's verified identity on their own number. Now the person who made the row
must be in the caller's company (somebody since removed still counts for the
company they were in); another company's row is answered exactly as one that
does not exist, nothing is changed and the carrier is not asked. Putting an
identity on a number needs the number, the identity and the address all to be
the caller's company's ("The provided identity ID does not exist.", "The
provided address ID does not exist."). And the carrier's answer about a
verification (`POST /api/identity/did/assign/callback` - no sign-in, and nothing
in a request proves it is the carrier's) is acted on and kept only when it names
a verification this platform started; one that does not is answered as ever,
changes nothing, is not kept, and is logged `IDENTITY_CALLBACK_IGNORED` with
its status (R3). An id that is not plain text finds nothing, and the carrier is
handed the ids of the rows that were found (R1). Test:
`R3/patched-exposure.test.cjs`.

**The included-number rule (S5, and its way out).** `POST /api/did/assign-number`
(People > Add users, "give them a number") orders a number at the carrier and
takes no payment. That is right for one thing: the number a seat includes. So
the seat is read under a lock and must have an included number left
(`users.did_entitlement_total` less `did_entitlement_used`); the number is then
counted as used, in the same transaction as the row. Why a seat can have none:
the migration that added the two columns
(`migrations/20260907140000-add-did-entitlement-to-users.js` in default-api) set
every seat that had never had a number to 0, by the owner's ruling of 7 Sep 2026
- no giveaway; such a seat can still buy a number - and gave new seats 1. A seat with none left is
refused before anything is ordered, 422, and the answer's message - which is
what the portal shows - is: **"This seat has no included number left. Buy a
number for it instead."** When several people were refused for different
reasons the message stays "Unable to assign number(s)." and the reasons are in
the answer's list. The way out is `INCLUDED_NUMBER_MODE=report` in `.env`, and a
restart: the refusal becomes a log line (`INCLUDED_NUMBER_REPORT`), the number
is ordered with no payment as it was before, and nothing is counted - until it
is decided what such a seat should be offered. Any other value is not the
switch. Tests: `R3/patched-exposure.test.cjs`, `R3/exposure-rules.test.cjs`.

## R. After the review

What the review of the last four items asked for. It is in the cut at
`65af1b9d`. **This last change set is under independent review and may change
slightly.**

**R1. What is checked is what is sent.** An id is plain text or a finite number.
A LIST sent where an id belongs found any one of its members - the caller's own
row - passed the ownership check, and was then handed on whole, somebody else's
id in it; and a field of the body could stand in for the id that had been
checked. Now:

* a lookup of an identity, an address or a proof (Z4) answers a list, an object
  or an operator written as an object exactly as a row that does not exist -
  "The provided identity ID does not exist.", "The provided address ID does not
  exist.", "Didnumber not found" - and the carrier is handed nothing and no row
  is changed;
* the carrier is handed the id of the row that was found, not the body's value a
  second time: when an identity is changed, when an address is added to one or
  changed, on the three uploads (a proof for an identity, a proof for an
  address, a supporting document), and when an identity is put on a number -
  the number, the identity and the address are the three rows that were found;
* an AI agent is told the id of the number row that was found, when it is given
  a number and when it gives one back; a list finds nothing (422);
* a saved card's id is plain text or it finds nothing ("Invalid card!") - in a
  wallet top-up, the end of a trial, a renewal and a seat purchase;
* an upload address is asked of the media service for the session's own company
  as the session has it; a company sent as a list or an object is refused, 403.

Tests: `R3/patched-exposure.test.cjs`, `R3/exposure-rules.test.cjs`.

**R2. A number row is written only for a number whose stock row is the
company's.** Two orders of one company could both believe they held a stock
number - the second is told "it is already yours", as a payment tried again must
be - so the first, failing, put it back on sale and the second then wrote its
number row: a number on an account and on sale. Two hooks on the number model
(`beforeCreate` and `beforeBulkCreate`, in `models/DIDNumber.js` - the 45th
patched file) now run before any number row is written, by any purchase path,
one row or several. The number's stock row, if it has one, is taken for the
row's company again (`free` or `held` becomes `sold`), in the transaction the
number row is written in, and read back, locked:

| The stock says | The number row |
|---|---|
| nothing: the number was bought at the carrier and was never in the stock | written, as before |
| `sold`, to this company | written |
| `sold`, to another company or to nobody | **not written**: "That number has just been taken. Please choose another." When several rows are written at once, none is |
| `released`, `failed`, `ordering` | the stock has nothing to say: written |
| it cannot be read or written at all | written as it always was, and said in the error log: `NUMBER_STOCK_NOT_CHECKED number=... reason=...` - a broken stock table must not stop every number on the platform from being bought |

There is no way out switch. Tests: `R3/patched-model.test.cjs` (the real model
file), `R3/patched-stock.test.cjs` (the two orders, step by step),
`R3/rules.test.cjs`.

**R3. An ignored identity callback says its status.** The line is now

    IDENTITY_CALLBACK_IGNORED verification=<id> status=<status> reason=... - nothing was changed and nothing was kept.

The status is the one thing of an ignored callback that is written down - as
plain text, at most 40 characters, `none` when there is none, and nothing else
of the body - so that a genuine answer which arrived before this platform had
recorded the verification it is about can be put in by hand. Tests:
`R3/exposure-rules.test.cjs`, `R3/patched-exposure.test.cjs`.

**R4. The stock that is already there.** Everything above keeps the rule for
what happens from now on. `retire-released-stock.sh` is for the stock rows that
were put back on sale before it: a one-off, run by a person, report-only unless
`--apply`. It does not need the round-3 patch to be installed, is not installed
into default-api, and restarts nothing.

* **What it changes**: a stock row that says `free` - on sale - for a number a
  company has had. If the number is on an account now, the row becomes `sold`,
  to that company; if it was on an account and has been released (its number row
  is kept for its 30 days, or it is in the archive of released numbers), the row
  becomes `released`. The note the row had is kept inside the new note ("not for
  sale since <date>: ...").
* **What it only reports**: a stock row that says `sold` for a number that has no
  number row at all. It is not on sale, so the rule is not broken; what it should
  say is for a person to decide. It is listed, and never changed.
* **What it leaves alone**: a `free` row for a number no company has had - that
  is stock, on sale - and every `held`, `released`, `failed` and `ordering` row.
* **How `--apply` writes**: first it keeps what every row it is about to change
  says now, and the statements that put each one back, in
  `/var/backups/mcm-retire-released-stock/before-<stamp>.json` and
  `put-back-<stamp>.sql` (owner-only). Then one transaction: the rows are read
  again, locked, and if anything about them has changed since they were shown it
  stops and changes nothing; each row is changed only while it still says
  `free`, and every statement must change exactly one row. It refuses, and
  changes nothing, if the stock's status column cannot hold the words. A second
  run finds nothing to do.

On 2 Oct 2026 its report found 10 stock rows it would take off sale and 2 `sold`
rows with no number row. Tests: `R3/retire-stock.test.cjs` (the decisions),
`R3/retire-released-stock.test.sh` (the script, against a stand-in database).

## Not in this round, on purpose

Carried from the contract:

* Shared fax lines (a line used by a team). Every check in three places assumes
  one person per line; it needs its own design.
* Anything about which Stripe account or webhook this deployment uses.

Seen while building, and deliberately left - each is named in a code comment or
a test:

* **Telling the voice carrier to let a number go has never been tried against
  the real carrier.** Reading its list was; a termination cannot be tried
  without giving a real number up. So it is off unless switched on
  (`voiceCarrier.js`; N10; the runbook).
* **The six-month cycle.** The renewal job compares the price a company bought
  at under its own name for six months, which is not the pricing helper's, so a
  six-month company is never found "on the same cycle" and is charged the plan's
  price today. That is how the job has behaved; it is kept, and it is reported
  (`planWiring.js`).
* **A plan change at the next billing date can be asked only for 1 month or 12
  months**: those are the cycles the payment webhook moves a plan's end date
  forward by (W1).
* **`createOrder2`**, which no route reaches, still carries the old purchase
  lines (`patch_dist.py`).
* **The back office's billing list** is another route, and is not changed (Z3).
* **The six back-office mounts** have no guard at the mount; their routes carry
  it (Z2).
* **Reading what is in stock stays open**: the sign-up has no token yet (S4).
* **The internal code is still accepted in a request body**; only the address
  form is gone (S2).
* **The two older fax webhook addresses** are kept, under the same rules;
  nothing is configured to call them (H1).
* **The two carrier callbacks have no sign-in** - they cannot have one. They
  are held to orders and verifications this platform started (S4, Z4).
* **The SMS service still accepts the carrier's credentials in the body**, for
  as long as a default-api that has not changed is sending them that way (F7).
* **A portal built before G4** still asks for a preview, and is still given it.
* **pm2's own logs keep their modes** (they are under a directory only its owner
  can enter); **the scrub never rewrites today's files**; and the scrub does not
  read `did-<date>.log`, which the daily job only compresses and ages out (F4,
  S8).
* **Three older tests of "a call number is terminated at Release" are skipped
  as superseded** on a tree that carries this round (`SET/patched-release.test.cjs`).
* **The never-back-on-sale test** reads statements that update a stock row. It
  does not cover a stock row being added - an insert by the stock purchase
  script - for a number the stock has already let go of (N11).
* **The note on a fax number's stock row** always reads "given back to the
  carrier", also when Telnyx no longer listed the number when its 30 days were
  up. It only shows if a fax number has a stock row; it is noted, not changed.
* **`sold` stock rows whose number has no number row** are reported by
  `retire-released-stock.sh` and left as they are (R4).

## The switches

All are lines in `/var/www/prod/default-api/.env`, read when default-api starts:
set or remove the line, then restart default-api. None is required. Every one is
off when the line is absent, and any value but the one named is not the switch.

| Switch | Default (line absent) | The other value | Log line it writes |
|---|---|---|---|
| `VOICE_NUMBER_RELEASE_MODE` | the nightly job tells the voice carrier nothing: a call number past its 30 days that the carrier still holds is kept | `release`: the job terminates it at the carrier and archives the row | default: `VOICE_NUMBER_RELEASE_REPORT number=... carrier_id=...` per number, and `VOICE_NUMBER_RELEASE_PENDING count=<n>` per run. `release`: `VOICE_NUMBER_RELEASED number=... carrier_id=...` |
| `FAX_NUMBER_RELEASE_MODE` (round 2) | a fax number past its 30 days is given back to Telnyx | `report`: fax numbers, and only those, are kept | `FAX_NUMBER_RELEASE_REPORT number=... carrier_id=... reason=FAX_NUMBER_RELEASE_MODE=report, so the number was NOT released at Telnyx and the row is kept.` (counted in `Failed`) |
| `NUMBER_RELEASE_PERMISSION_MODE` | release, Undo and release-forwarding need `virtual_numbers.action.release`: 403 without | `report`: let through, and logged | `permissionGuard: report mode, would have refused {...}` with the key and the route |
| `ADDON_PERMISSION_MODE` | buying or stopping an add-on needs `billing.action.change_plan`: 403 without | `report`: let through, and logged | the same line |
| `PLAN_CHANGE_PERMISSION_MODE` | asking for a plan change at the next billing date, withdrawing one, and `POST /api/payment/charge` need `billing.action.change_plan`: 403 without | `report`: let through, and logged | the same line |
| `INCLUDED_NUMBER_MODE` | a seat with no included number left is refused, 422 | `report`: the number is ordered with no payment, as before; nothing is counted | `INCLUDED_NUMBER_REPORT user=... total=... used=... - this seat has no included number left and would have been refused; INCLUDED_NUMBER_MODE=report, so the number is ordered with no payment, as before.` |
| `SWAGGER_PUBLIC` | `/api-docs` does not exist (404) | `true`: the interactive API documents are served. Only on a host that is not reachable from the internet; take it out afterwards | none |

Switches that were there before, and that this round's behaviour follows:

| Switch | What follows it |
|---|---|
| `PERMISSION_ENFORCE` | `enforce` is what makes the three permission guards above answer 403; unset or `report`, they only log |
| `TELNYX_WEBHOOK_MODE` | `enforce`: a carrier event is kept at once (F5), and an unsigned event is refused 401 before the handler. Otherwise an event is kept only once it names one of our numbers |
| `FAX_PERMISSION_MODE` (round 2) | `report` loosens the fax permission checks of round 2; it does not widen what the fax history shows (C2) |
| `PLAN_ENFORCE` | the plan-entitlement guard; `/api/fax` is no longer tied to a plan switch under it (W5) |

Settings of `install-log-rotation.sh` - not `.env`; set in the script's own
environment when it is run, and printed by its report:

| Setting | Default | Meaning |
|---|---|---|
| `PM2_ROTATE_EVERY` | `weekly` | `daily`, `weekly` or `monthly` |
| `PM2_ROTATE_MAXSIZE` | `100M` | or at the next nightly run once a log is bigger |
| `PM2_KEEP_ROTATIONS` | `30` | rotated files kept per log |
| `SERVICE_LOG_COMPRESS_AFTER_DAYS` | `7` | counted from the file's last line |
| `SERVICE_LOG_DELETE_AFTER_DAYS` | `90` | counted from the file's last line |
| `API_LOG_RENAME_MB` | `50` | `0` leaves `api.log` alone |
| `SCRUB_MAX_LINE_MB` | `64` | the longest line the scrub will read |
