# PA-7 handover — invoices, payments, dunning, credits, revenue

**Status: TESTED.** Unit and integration tests pass, and the W4.2 proof runs
green with its control, against the throwaway container on 215.

It is **not CONFIRMED** — that word belongs to the auditor, not the builder —
**not MERGED** and **not DEPLOYED**. Host `104.194.8.181` was never written to
at any point in this work, and no call was made to any payment provider.

Branch: `lane/pa7-invoicing`. Pack items **E2–E7**, **W4.2**, **L4**, **F1**,
defect **D-4**.

---

## What is built

| Pack item | What | Where |
|---|---|---|
| **E2** | The invoice object: period, lines, tax, status, gapless number | `migrations/200`, `src/modules/invoices` |
| **L4, F1** | The invoice run: builds drafts for every customer, resumes after a kill | `migrations/202`, `src/modules/invoices/run.ts` |
| **W4.2** | Double-entry ledger, and "three paths, one number" with its control | `migrations/201`, `src/modules/invoices/ledger.ts` |
| **E3, D-4** | Payment attempts, an idempotent retry, a read-only reconciler | `migrations/203`, `src/modules/payments` |
| **E4** | The dunning ladder: remind, warn, restrict, suspend, and reversal | `migrations/204`, `src/modules/dunning` |
| **E5** | Credit notes, refund requests, write-offs, with the two-person bound | `migrations/205`, `src/modules/credits` |
| **E6** | The wallet ledger and a reconciliation that reports drift | `src/modules/wallet` |
| **E7** | Revenue metrics with written formulas, and the legacy view | `src/modules/revenue`, `docs/REVENUE-METRICS.md` |
| — | The database guard that makes an issued invoice immutable | `migrations/206` |

**Migrations 200–206**, all in `mcm_control`, all reversible, all tested down
and up again. Nothing in `migrations-main`: this lane adds no column to
`mycountrymobile_db` and reads it only.

---

## Tests

**280, all passing.** 153 unit and 127 integration, run on **215** against a
throwaway `mysql:8.0` container `pa-test-pa7` on `127.0.0.1:33617` — never 181,
never `ucaas-mysql`, never `c12-rehearsal`.

```bash
PW=$(openssl rand -base64 18 | tr -dc 'A-Za-z0-9' | head -c 20)
docker run -d --name pa-test-pa7 -e MYSQL_ROOT_PASSWORD="$PW" -p 127.0.0.1:33617:3306 mysql:8.0
printf '%s' "$PW" > tests/.mysql-password && chmod 600 tests/.mysql-password

PA_TEST_DB_PORT=33617 npm test              # the whole suite
npm run proof:w4.2                          # the W4.2 proof with its control
PA_PROOF_CONTAINER=pa-test-pa7 PA_PROOF_DB_PORT=33617 npm run proof:w2.1

docker rm -f pa-test-pa7
```

`PA_TEST_DB_PORT` matters: the harness defaults to lane PA-1's port, 33611.

| File | Tests | Covers |
|---|---|---|
| `tests/unit/pa7-money-and-provider.test.ts` | 22 | Micros, periods, numbering, the price source, tax, the fake provider, the real adapter's pure arithmetic |
| `tests/integration/pa7-invoices.test.ts` | 13 | Draft building from the real tables, gapless numbering at issue only, immutability in the service and the database, two-person void |
| `tests/integration/pa7-run-resume.test.ts` | 2 | A real `SIGKILL` between companies and inside a transaction, then resume |
| `tests/integration/pa7-ledger-proof.test.ts` | 6 | Three paths one number, the credit-note control, and a control on the control |
| `tests/integration/pa7-dunning.test.ts` | 7 | The whole ladder on a fake clock, shadow mode, payment reversal, human override |
| `tests/integration/pa7-payments-wallet.test.ts` | 10 | D-4 replay, failure categories, the reconciler, wallet drift, write-off |
| `tests/integration/pa7-revenue.test.ts` | 9 | MRR normalisation, churn, ageing, the legacy view, the dashboard explanation |
| `tests/integration/pa7-migrations.test.ts` | 5 | The numbering gap, reversibility, and that a trigger body survives the runner |

Every "nothing happened" assertion has a control that makes it able to fail.

---

## Owner decisions this lane needs signed off

These are built one way and are easy to change. They are decisions, not defaults
somebody stumbled into.

| # | Decision | Built as | Change it by |
|---|---|---|---|
| 1 | **Invoice number format** | `INV-A1B2C3D4-2026-000001`: prefix, an eight-character organisation tag, year, then a six-digit counter. Gapless per organisation. The counter does **not** reset in January — a reset is the one thing that reliably puts a gap in the sequence at the year end | `formatNumber` in `src/modules/invoices/numbering.ts`, and the `prefix` column on `invoice_number_sequence` |
| 2 | **Payment terms** | Due 14 days after issue | `INVOICE_DUE_DAYS` |
| 3 | **Dunning day offsets** | remind +3, warn +7, restrict +14, suspend +21 days after the due date | `DEFAULT_STEPS`, or a policy row per organisation or per company |
| 4 | **Dunning mode** | **shadow**, platform-wide. It records what it would do and changes no customer | A `dunning_policy` row. Turning on `enforce` is a deliberate act |
| 5 | **The credit bound** | `CREDIT_TWO_PERSON_BOUND_MICROS` = 50,000,000 micros, i.e. **50.00**. At or below, one approver with `credit.issue`; above, a second administrator | `packages/authz` — **not this lane's to change** |
| 6 | **Tax** | There is no tax logic this lane may run (see below). Invoices reuse the rate the platform itself last recorded for that customer on a `billings` row. With no recorded rate the invoice is marked `not_configured` and carries the words "Tax not configured… It is not a zero-rated invoice" | Register a real calculator through `registerExternalTaxCalculator` |
| 7 | **What an invoice covers** | Recurring subscription, add-ons, number rentals, and usage the meter marked `charged`. One-off charges already recorded in `billings` are **not** re-billed, because that would double count | `planDraft` in `src/modules/invoices/service.ts` |
| 8 | **Report-mode usage** | Excluded from invoices by default, and the amount excluded is recorded in the invoice's `tax_breakdown` so finance can see what it would have been | `include_report_mode_usage` on the run |

---

## Tax: what was found, and what was done about it

The platform's tax logic is a **live call to Stripe Tax**
(`CommonHelper.calculatePlanTax` and `getCalculatedTaxDetail` in default-api),
using a secret key held **per organisation** in `website_settings`. This lane is
forbidden from making a call to any payment provider, so that logic cannot be
reused in this process.

Its **output** can be, and is. Every call the platform ever made was recorded on
the `billings` row as `tax_percentage`, `tax_amount`, `tax_calculation_id` and
`tax_detail`. `RecordedRateTaxCalculator` reads that back, read-only, and the
invoice records where the rate came from.

When there is no recorded rate, **tax is not silently zero**. The invoice carries
`tax_mode = 'not_configured'` and a sentence saying so, which the console is
expected to print.

---

## The payment provider

Behind an interface, and in this build the only implementation that runs is
`FakePaymentProvider`, which is deterministic: the outcome is a pure function of
the idempotency key, so a test never depends on luck and a replay is answered
rather than repeated. Keys containing `decline`, `nofunds`, `expired` or
`authreq` fail in that named way.

`src/modules/payments/provider-stripe.ts` is the **real adapter, written and
never run**. Nothing constructs it, no test exercises it, and
`selectProviderFromEnv()` refuses to return it. Before it is ever enabled it
needs a live test against the provider's test mode, an agreed retry and timeout
policy, and the owner's approval. None of those exist.

---

## Webhook reconciliation

The live payment webhook **stays in default-api**. This service never listens
for anything. `POST /payments/reconcile/dry-run` reads `billings` read-only for a
window, reports which settled charges platform-api has never seen, and writes
nothing. `POST /payments/reconcile/apply` records those as `payment_attempt` rows
with provider `legacy`, keyed `legacy:billing:<uuid>` so a second run applies
nothing. It moves no invoice: legacy charge rows predate invoices and carry no
invoice reference.

`payment_webhooks` is counted, not parsed. Its body shape was not measurable
read-only in this lane, so the reconciler reads `billings`, which is what the
webhook handler writes to anyway.

---

## Emergency calls are unaffected, by construction

The dunning ladder's only effect on a customer is `companies.service_status`,
written through the company-state service lane PA-1 built. Contract 3.6 puts the
emergency test **first** inside the switch's rates decision, before
`service_status` is consulted at all. So no dunning step can block an emergency
call. That is not a policy choice here: this code has no way to reach that
decision.

---

## What is a stub, or not done

Stated plainly, because a reader should not have to find out by trying it.

- **No real notification is ever sent.** `OutboxNotifier` writes a row to
  `notification_outbox` and logs it. Draining that outbox is somebody else's
  deliberate build. In shadow mode the row is written `suppressed`.
- **Refunds are recorded and executed only through the fake provider.** A real
  refund has never left this service, by design.
- **`credit_note` has a `status` of `void`, and nothing voids one yet.** Voiding
  a credit note is a second correction on a correction; it is in the schema so it
  does not need a migration later, and there is no code path to it.
- **`dunning_policy.grace_days` is honoured but has no endpoint of its own.**
  Set it through `PUT /dunning/policies`.
- **The dunning tick is not scheduled.** There is no timer. Something must call
  `POST /dunning/tick`, deliberately, once a day. That is the same discipline the
  metering lane applied to `charge-ledger.py`: nothing that moves a customer's
  state runs on its own until somebody decides it should.
- **`PriceSource` reads the legacy plan tables.** Lane PA-6 is building
  `plan_version` and `subscription` in parallel. When they land, write a
  `PriceSource` against them and call `registerPriceSource`. The invoice builder
  needs no change: it only ever asks the interface. The adapter slot is marked in
  `src/modules/invoices/price-source.ts`.
- **Multi-currency is modelled but untested.** Every table carries `currency` and
  the code never mixes two in one journal, but every test runs in USD, and no
  exchange rate exists anywhere on the platform.

---

## Deploy order

**Not approved. This is the order for when it is.**

1. **Back up the database.** `migrations/205` and `206` hold financial records
   and their guards.
2. `npm run migrate -- status` on the target. Confirm 001–006 are applied and
   200–206 are not.
3. `npm run migrate -- up`. Nothing in `migrations-main`; this lane adds no
   column to the existing database.
4. Start the service. Nothing happens on its own: no run, no tick, no charge.
5. Build one period's drafts for **one** organisation first, with
   `POST /invoices/runs`, and read them. Drafts have no numbers, so a run that is
   thrown away costs nothing.
6. Issue a single invoice and check `GET /revenue/three-paths` for that month
   before issuing in bulk.
7. Leave dunning in **shadow** for at least one full ladder length — 21 days —
   and read `GET /dunning/events` to see what enforce mode would have done to
   real customers, before anybody turns it on.
8. Rollback at any point: `npm run migrate -- down --steps 7`. Read the header of
   `205` first; it drops financial records.

---

## What an auditor should attack first

Honest list of where this is weakest.

1. **No invoice has ever been issued against real customer data.** Every test
   runs on seeded rows in a throwaway container. The first run against the real
   83 companies is the first run.
2. **The legacy price source has never been read against the real `plans.cost`
   JSON.** It mirrors `getPlanLabel` and `getPlanCost` from the default-api
   source, read on 21 September, but the real column holds 25 rows this lane has
   never seen. A plan whose `cost` array has no entry matching its duration
   produces **no subscription line at all**, and the company is skipped as
   "nothing billable". That is a silence worth checking for before a real run.
3. **The kill test kills one process.** Pack L4 is a month-end run for every
   company at once. Concurrency is bounded and the test uses eight companies on
   one worker. It says nothing about 83 companies at concurrency four.
4. **`usage_meter.company_uuid` and `companies.uuid` have different collations.**
   The usage aggregate avoids the problem by filtering on a parameter instead of
   joining. Anything added later that joins them will hit it.
5. **The dunning tick has no lock.** Two ticks at once are safe against
   double-stepping — the UNIQUE on `(state, step, action)` sees to that — but
   they would both do the work. A single-instance lock, like the metering lane's,
   is wanted before it is scheduled.
6. **Nothing proves the ledger against a real accountant.** The chart of accounts
   and the postings are in `docs/REVENUE-METRICS.md`. Somebody who does this for
   a living should read that page before the first real invoice is issued.

---

## Changes outside this lane's directories

Four, all forced, all reported rather than quietly made.

1. **`src/db/migrator.ts`** — the statement splitter now honours a
   `DELIMITER $$` line, so `migrations/206`'s trigger bodies survive intact. A
   file without that line splits on `;` exactly as it always did, existing
   migration checksums are unchanged, and there is a test for both halves. A
   sibling lane may make the same change. *(The runner already coped with the
   gap from 006 to 200 and needed no fix for that.)*
2. **`src/modules/_placeholders/index.ts`** — the `POST /invoice/void` stub is
   gone, replaced by the real `POST /invoices/{uuid}/void`. The two PA-6 stubs
   are untouched.
3. **`tests/unit/registry-boot.test.ts`, `tests/integration/gate.test.ts`,
   `tests/integration/migrations.test.ts`** — these asserted the stub existed and
   that there were exactly six control migrations. They now point at the real
   void route and count the migrations rather than hard-coding six. The gate
   behaviour they prove is unchanged.
4. **`scripts/proof-w2.1.sh`** — takes `PA_PROOF_CONTAINER` and
   `PA_PROOF_DB_PORT`, defaulting to PA-1's `pa-test-pa1` on 33611, and uses the
   real void route for its two-person check. It passes: 24 checks, 0 failed,
   against `pa-test-pa7` on 127.0.0.1:33617 on 215.

Nothing in `packages/authz` was touched. No other lane's module directory was
touched. No file on 104.194.8.181 was written.
