# Where the build differs from the contract

**22 September 2026.** Every place the real implementation differs from
`/home/ucaas/wt-platform-account/docs/PLATFORM-ACCOUNT-BUILD-PLAN-2026-09-21.md`,
so that document can be corrected.

The contract says: *"If a lane needs to break a contract here, it changes this
file first and says so on the board."* The lanes could not — they ran in
parallel and each had only its own half of the picture — so this is the list,
after the fact, with the reason for each.

**One of these needs the owner's decision** (number 1). The rest are either
corrections to a detail the contract guessed, or a name the contract got wrong.

---

## 1. Contract 3.5 — service state is now the most severe of the reasons held

**NEEDS THE OWNER'S DECISION. This is the only behavioural change to a contract.**

### What the contract says

> New column on `mycountrymobile_db.companies`:
>
> ```
> service_status ENUM('ACTIVE','RESTRICTED','SUSPENDED','CANCELLED') NOT NULL DEFAULT 'ACTIVE'
> service_status_reason VARCHAR(64) NULL, service_status_at DATETIME NULL
> ```

### Why that is not enough

Two things write it: the dunning ladder (contract 3.5 names dunning step 3
itself) and the fraud engine's automatic restriction. One column holds one
value and one reason, and `RESTRICTED` looks the same whoever wrote it.

So a customer restricted for suspected toll fraud, who then paid an overdue
invoice, had the fraud restriction **lifted by the dunning reversal** — because
the reversal only ever asked "is the column still what I set it to". The reverse
also happened: clearing a fraud alert reinstated a customer who was still
suspended for non-payment.

A single column cannot express two simultaneous holds.

### The wording to fold into the contract

Replace section 3.5 with this:

> ### 3.5 Company service state (owned by platform-api; read by the switch)
>
> New column on `mycountrymobile_db.companies`, exactly as before:
>
> ```
> service_status ENUM('ACTIVE','RESTRICTED','SUSPENDED','CANCELLED') NOT NULL DEFAULT 'ACTIVE'
> service_status_reason VARCHAR(64) NULL, service_status_at DATETIME NULL
> ```
>
> `RESTRICTED` = outbound chargeable calls refused (dunning step 3, spend cap).
> `SUSPENDED`/`CANCELLED` = all non-emergency outbound refused. Additive,
> default ACTIVE, so applying it changes nothing until somebody sets it.
> **Deploy order: column first, then the Go service**; the Go query tolerates the
> column's absence by treating it as ACTIVE and logging once.
>
> **The column is derived, not written directly.** More than one thing can want a
> customer cut off at the same time — the dunning ladder, the fraud engine, a
> spend cap, a human, a compliance hold — and each must be able to lift its own
> without lifting anybody else's. So each source holds its own reason in
> `mcm_control.company_service_hold`, one standing row per (company, source), and
> the column is **the most severe hold still standing, or ACTIVE when there are
> none**. Severity is ACTIVE < RESTRICTED < SUSPENDED < CANCELLED.
>
> Placing a hold re-evaluates the column. **Releasing a hold re-evaluates it too;
> it never sets ACTIVE.** A dunning reversal lifts the dunning hold and reports
> `still_held_by` when somebody else's stands.
>
> `service_status_reason` names the source as well as the reason
> (`"fraud: burst_high_cost"`), so "who is holding this customer" is answerable
> from the column alone.
>
> **Nothing changes for the switch.** The column has the same name, the same
> ENUM and the same meaning, and contract 3.6 still puts the emergency test
> first. The holds table is the platform's record of *why*.

### Where it is

`migrations/400_company_service_holds.sql`, `src/modules/company/service.ts`
(`placeHold`, `releaseHold`, `reevaluateServiceStatus`), and
`tests/integration/int-service-holds.test.ts`, which proves it both ways round
with a control each time.

---

## 2. Contract 3.3 — `plan.migrate` is a conditional two-person key

**What the contract says.** Section 3.3 lists the `two_person` keys as
`company.purge`, `plan.publish`, `rate.publish`, `invoice.void`, `credit.issue`
above the L2 bound, `admin.grant` of `platform_owner`, and `charging.enable`.
`plan.migrate` is not among them.

**What was built.** `plan.migrate` is `twoPerson: 'conditional'`: a migration
that **raises a price for at least one customer** needs a second administrator;
one that lowers or holds it does not. An unresolvable target fails closed.

**Why.** Moving a customer onto a more expensive plan version is a price rise
imposed on somebody who did not ask for it, which is exactly what the two-person
rule exists for. Lane PA-6 reached the same conclusion and enforced it in its own
handler because the catalogue was not its to change (its handover, deviation 1);
that code is now deleted and the catalogue does it.

**Correction:** add to 3.3's conditional list — *"`plan.migrate` when the
migration raises the price for at least one customer."*

---

## 3. Contract 3.3 — three keys the pack did not name

| Key | Why |
|---|---|
| `rollup.view`, `rollup.run` | Lane PA-8 borrowed `provisioning.view` and `provisioning.retry` for the nightly collector and asked, in its handover, for keys of its own. A collection run is not a customer provisioning job. Both are top level only: a collection is platform-wide |
| `notification.edit` | Lane PA-2 needs it for two default-api routes. `notification.view` and `notification.send` existed; authoring a template did not have a key |

**Correction:** add all three to 3.3's list of keys the existing routes need.

---

## 4. Contract 3.7 — the new tables live in `mcm_control`, not `mycountrymobile_db`

**What the contract says.** Section 3.7 lists `usage_cost`,
`company_billing_mode`, `wallet_transaction`, `rate_card_version` and
`plan_version` together, under a heading that does not say which schema each is
in.

**What was built.** The split is by **owner**, and it matters:

| Table | Schema | Owner |
|---|---|---|
| `usage_cost`, `company_billing_mode`, `wallet_transaction`, `call_carrier_attribution` | `mycountrymobile_db` | lane PA-4 (metering). platform-api **reads** them and never defines them |
| `rate_card_version`, `rate_card_version_rate`, `vendor_price_book`, `did_cost`, `plan_version`, `plan_entitlement`, `plan_rate_binding`, `subscription`, `subscription_change`, `ai_cost_recompute` | `mcm_control` | lane PA-6 |
| `invoice`, `invoice_line`, `ledger_entry`, `payment_attempt`, `dunning_*`, `credit_note`, `refund_request`, `invoice_write_off` | `mcm_control` | lane PA-7 |
| `fact_daily_*`, `rollup_*`, `report_*`, `fraud_*`, `retention_*`, `legal_hold`, `dsr_request`, `provisioning_*` | `mcm_control` | lane PA-8 |
| `company_service_hold` | `mcm_control` | the integration |

Reads across the two work because they are the same server. **This bit a real
piece of code**: PA-8's support console looked for `dunning_state` in
`mycountrymobile_db` and therefore always reported billing information as
absent.

**Correction:** state the schema for every table 3.7 names.

---

## 5. Contract 3.7 — `wallet_transaction` has no `uuid`

**What the contract says.**

> `wallet_transaction` — append-only ledger: `company_uuid`, `kind`, …

**What PA-4 built** (`/home/ucaas/UCAAS/mcm-repos/metering/schema/004-charging.up.sql`):
an `id BIGINT AUTO_INCREMENT` primary key and **no `uuid` column**. Every other
new table on this platform has one, so the assumption is easy to make — a test
in this repository made it and failed loudly, which is why the fixture loads
PA-4's own `.up.sql` files rather than a copy.

**Correction:** the contract should say `id`, not imply a uuid.

---

## 6. Section 5 — one test container, not one per lane

**What the contract says.**

> Integration tests run against a throwaway `mysql:8.0` container on 215 named
> `pa-test-<lane>` on a non-default port.

**What was built.** That was right while four lanes ran in parallel. Merged,
four names and four ports is a trap: the kill-and-resume test spawns a child
process that inherited PA-7's port, which no longer had a container behind it.
Everything now defaults to **`pa-test-int` on `127.0.0.1:33620`**, and
`PA_TEST_DB_PORT`, `PA_PROOF_CONTAINER` and `PA_PROOF_DB_PORT` still override.

**Correction:** one container for the merged service; per-lane names only while
lanes run in parallel.

---

## 7. Section 4 — the `_placeholders` module is gone, not deferred

The contract's lane table implies the PA-1 stubs live until each lane replaces
them. All three are now real routes, the module is deleted, and **nothing in
this service answers 501**. The W2.1 proof accordingly expects genuine 200s on
`/plan/upsert`, `/rate/insert` and the invoice void, which is what the pack's own
wording asks for.

---

## 8. Section 3.8 — three response shapes the contract does not mention

| Shape | Where |
|---|---|
| `409 { error: { code: 'JOB_ALREADY_RUNNING' } }` | The five scheduled jobs, when another runner holds the lock. **Refused, not queued** |
| `413 BODY_TOO_LARGE` / `400 BODY_NOT_JSON` | The body parser's own failures, which previously produced a 500 |
| `429 RATE_LIMITED` with `Retry-After` | Sign-in, the passcode step, and every export, import and report |

The 202 body also gained a `message` alongside the machine-readable `reason`, so
a console can say *why* a second administrator is being asked for.

**Correction:** add these to 3.8.

---

## 9. Contract 3.4 — `outcome` follows the response, and the audit table needs one invoice rule

**What the contract says.** Section 3.4 lists `admin_action_audit`'s columns
including `outcome (allowed|refused|pending|error)`, without saying what decides
it.

**What was built, after audit defect D-PA8-1.** The **final response status**
decides it: 2xx allowed, 202 pending, 4xx refused, 5xx error, anything else
fails closed. It used to be the gate's decision, so a request the gate allowed
and the handler refused was recorded `allowed` with `status_code=403`.

**Correction:** add to 3.4 — *"`outcome` is derived from the response status and
is written after the response is finalised. `allowed` means, and only means,
that the request did what it asked. Where the gate allowed a request and the
handler refused it, `grant_uuid` is set and `outcome` is `refused`."*

## 10. Contract 3.7 — one invoice per customer per period

**What the contract says.** Section 3.7 describes invoices and the ledger but
sets no uniqueness rule on the invoice itself.

**What was built, after audit defect D-PA7-1.** A UNIQUE on (`company_uuid`,
`period_start`, `period_end`) for **non-void** invoices, carried by a generated
column so a voided invoice frees the period. Without it the month-end run billed
a customer twice for one month and reported `complete`.

**Correction:** add to 3.7 — *"A customer has at most one non-void invoice for
any one period. Voiding an invoice frees that period to be billed again; it is
the only way to."*

## 11. Naming the contract got right, recorded so nobody re-checks

These were verified against the real tables and need **no** correction:
`companies.service_status`, `companies.plan_uuid`, `plans.cost` as a JSON term
table, `usage_meter.would_charge` and `usage_meter.klass`, `ratecards.type` as
`Buy`/`Sell`, integer micros everywhere new, and the `utf8mb4_0900_ai_ci` versus
`utf8mb4_unicode_ci` collation mismatch between `usage_meter.company_uuid` and
`companies.uuid` — which is real, is handled by naming a collation on every
join, and is reproduced on purpose in the fixtures.
