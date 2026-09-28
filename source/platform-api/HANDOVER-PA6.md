# Handover — lane PA-6, platform-api money: cost, price book, versions

**21 September 2026.** Builder: fullstack-engineer. Status: **TESTED**.

Not CONFIRMED, not merged, not deployed. Nothing in this lane has written a
single byte to `104.194.8.181`. It was read there, read-only, to learn the real
table shapes and to confirm three facts the owner should know about; every one
of those reads is named below.

---

## 1. In one paragraph, for the owner

Today a rate can be edited and yesterday's call quietly re-prices; a plan can be
edited and every customer on it is re-priced with it; and there is no record
anywhere of what a call, a number or an AI conversation **costs us**, so every
profit figure on every screen is a guess or a zero. This lane builds the other
half of the books: dated, frozen copies of rate cards and plans that can never
change once published, a subscription per customer that says which frozen copy
they are on, a price book so an AI bill can be worked out and corrected, a cost
figure for numbers that admits when it is a placeholder, and margin reporting
that prints how much of it is actually known so nobody quotes a profit built on
three per cent of the calls. It is finished and tested on the test machine, and
it is waiting for an independent check before anybody talks about installing it.

---

## 2. What was built

| Pack item | What | Where |
|---|---|---|
| **B6** | Rate card versions: draft, two-person publish, retire, immutable once published, "the rate in force at 14:32" by longest prefix | `migrations/100`, `src/modules/ratecards/` |
| **B7** | Bulk rate import: streaming parse, staged, dry-run diff (added / removed / changed with old→new, percentage bands, largest rises and falls, invalid lines with reasons, duplicate prefixes), draft only on confirm | `migrations/101`, `src/modules/ratecards/import.ts` |
| **D1, D-3** | Buy-side cards on the same versioned model, an empty Buy card template, a report of every carrier whose rate card does not exist, and a fix path that binds one to a real Buy card | `src/modules/ratecards/buy.ts` |
| **D4, W3.1** | Vendor price book — dated, never edited in place — and AI cost recomputed from it, stored beside the vendor's own figure with the variance | `migrations/102`, `migrations/106`, `src/modules/pricebook/`, `src/modules/cost/ai-cost.ts` |
| **D3** | Dated DID cost per country and type, with an `is_placeholder` flag the API returns on every row, and an importer that marks every inherited value a placeholder | `migrations/103`, `src/modules/pricebook/did.ts` |
| **D5, D-6** | Margin by company, plan, destination country, carrier and day — read-only, main-DB ledgers only, with the coverage percentage beside every figure and `available: false` plus a reason when there is none | `src/modules/cost/margin.ts` |
| **B2, W3.2** | Plan versions, entitlements, rate bindings **to a specific card version**, subscriptions, the change log, grandfathering, and a migration tool with a dry-run preview and a second person on a price rise | `migrations/104`, `migrations/105`, `src/modules/plans/`, `src/modules/subscriptions/` |
| **B8** | A private plan version for one customer, made from a base version | `POST /plans/versions/{uuid}/quote` |
| — | The PA-1 placeholders `/plan/upsert` and `/rate/insert` replaced with real behaviour | `src/modules/plans/index.ts`, `src/modules/ratecards/index.ts` |

**56 routes added, every one behind exactly one permission key.** The service now
registers 99 routes in total, up from 45.

### Migrations used

`100`–`106` in `migrations/` (schema `mcm_control`). The runner copes with the gap
between `006` and `100`; there is a test for that, with a control.

| # | Tables |
|---|---|
| 100 | `rate_card_version`, `rate_card_version_rate`, five immutability triggers |
| 101 | `rate_import_batch`, `rate_import_row` |
| 102 | `vendor_price_book`, two immutability triggers |
| 103 | `did_cost` |
| 104 | `plan_version`, `plan_entitlement`, `plan_rate_binding`, eight immutability triggers |
| 105 | `subscription`, `subscription_change` |
| 106 | `ai_cost_recompute` |

Every one is reversible and has been run up, down and up again on the throwaway
container. **No migration touches `mycountrymobile_db`.** The tables PA-4 owns —
`usage_cost`, `call_carrier_attribution`, `wallet_transaction`,
`company_billing_mode` — are read here and defined only there.

---

## 3. Test counts

Measured on **134.119.214.215 ("215")**, against the throwaway container
`pa-test-pa6` on `127.0.0.1:33616`, on 21 September 2026. The container was
removed afterwards.

| Suite | Tests | Passed | Failed |
|---|---|---|---|
| Unit — whole repository | 182 | 182 | 0 |
| Integration — whole repository | 163 | 163 | 0 |
| **Total** | **345** | **345** | **0** |
| of which this lane's (`tests/**/pa6-*`) | **141** | **141** | 0 |
| `scripts/proof-w2.1.sh` (PA-1's, re-run) | 24 checks | 24 | 0 |

`eslint`: clean across the repository. `tsc --strict --noEmit`: clean.
**No `@ts-nocheck`, no `@ts-ignore`, no `@ts-expect-error` anywhere.**
`npm audit --omit=dev`: 0 vulnerabilities.

```bash
docker run -d --name pa-test-pa6 -e MYSQL_ROOT_PASSWORD="$PW" -p 127.0.0.1:33616:3306 mysql:8.0
printf '%s' "$PW" > tests/.mysql-password && chmod 600 tests/.mysql-password
npm run test:unit
PA_TEST_DB_PORT=33616 npm run test:integration
PA_PROOF_CONTAINER=pa-test-pa6 PA_PROOF_DB_PORT=33616 npm run proof:w2.1
docker rm -f pa-test-pa6
```

**`PA_TEST_DB_PORT=33616` is needed**, because PA-1's harness defaults to its own
port 33611.

---

## 4. The two proofs the pack asks for, and their controls

### W3.1 — cost

**Proof.** For one named company on one named day, the stated cost of one AI
session equals a hand calculation from `total_tokens` × the price book.

```
49,084 tokens ÷ 1,000 = 49.084 blocks
49.084 × 0.0025 USD   = 0.12271 USD  = 122,710 micros
```

The service returns **122,710 micros**, which is `0.1227` to four decimal places
and `0.12271` exactly. The vendor's own `total_cost_usd` of `0.12` is kept
untouched beside it and the variance, `0.0027`, is recorded. Run as a unit test
against the fixture double (`tests/unit/pa6-ai-cost.test.ts`) **and** end to end
through the API against the container (`tests/integration/pa6-pricebook-ai.test.ts`).

**Control.** A price of 0.0050 dated 1 September is added. September's figure
moves to 60,000 micros, exactly double. July, recomputed **after** the change,
is still 122,710 micros, and the stored row is still 122,710. A price dated later
does not move a historical figure. Both directions pass.

The margin half of W3.1 — one call's margin equals sell minus cost from the two
ledgers — is `tests/integration/pa6-margin.test.ts`: six calls, two with cost
rows, revenue 3.4020, cost 0.6000, margin 2.8020, **coverage 33.33% printed
beside it**.

### W3.2 — plan and rate versions

**Proof.** A company is put on "Test Growth v1" at 18.00. Version 2 is published
at 25.00. The company's subscription still names v1 and its price is still
`18.00`. The publish response says so in a number:
`grandfathering.subscriptions_left_where_they_were = 2`.

**Control.** The migration tool is run. The first call answers **202**: it raises
a price, so a second administrator must agree, and nothing moves while it waits.
A different administrator approves. The second call moves the company, it now
bills at `25.00`, and the change log row names `changed_by`, `approved_by`, the
reason, and the price it moved from and to. A second company that nobody selected
is still on v1 at `18.00`.

### The immutability rule, proved in the database and not only in the service

A raw `UPDATE`, `INSERT` and `DELETE` against a published rate card version and
its rates are each refused by a trigger, as is deleting the version. The same
four statements **succeed against a draft of the same card**, which is the
control: the refusals are the rule working, not the table being read-only. The
same pair of tests exists for `plan_version`, `plan_entitlement`,
`plan_rate_binding` and `vendor_price_book`.

### D-3 — the dangling carrier references

The report lists every carrier, the card it names, and whether that card exists.
It carries **its own control**: a card uuid that does exist resolves through the
same lookup, so the nulls are real and not a broken query. After the fix path is
used, the report shows `dangling: 0` and **still** shows `cost_available: 0`,
because binding a carrier to an empty Buy card does not create cost.

---

## 5. Three facts measured on 181, read-only, 21 September 2026

Named because the pack requires evidence to name its host. Every one is a
`SELECT` or a `SHOW`; nothing was written and no customer data was copied.

1. **All three live carriers still point at a rate card that does not exist.**
   `providers` holds three undeleted rows; a `LEFT JOIN ratecards` returns NULL
   for all three. Control: the same join against
   `de4e5055-2611-43e4-8f31-ad3480d1bc18` returns 92,622 `call_rates` rows, so
   the join works. Pack defect **D-3**, confirmed.
2. **All four rate cards are `Sell`.** There is no buy-side card anywhere, so no
   cost, and therefore no margin, can be worked out for a call today. This is why
   `/margin/summary` answers `available: false` rather than a zero.
3. **The AI token count is one number.** `livekit_agent_daily_analytics` carries
   `total_tokens` with no input/output split. Every recomputed row therefore
   carries `token_split_known: 0` and names the single sku it used. It is not
   possible to price input and output separately until the source separates them.

`usage_meter.company_uuid` is `utf8mb4_0900_ai_ci` and `companies.uuid` is
`utf8mb4_unicode_ci`. Every join in `src/modules/cost/margin.ts` names a
collation, and the test fixture reproduces the mismatch on purpose — including a
control that the join **without** a collation is refused by MySQL.

---

## 6. The importers, and what a dry run prints

All four are **dry run by default** and idempotent: a second run with `apply`
writes nothing and says so.

| Importer | Endpoint | Dry run prints |
|---|---|---|
| Rate card snapshot | `POST /rates/cards/{uuid}/snapshot` | source table, rows found, active rows, inactive rows skipped, duplicate prefixes, invalid rows with reasons, how many would be copied |
| Plan snapshot | `POST /plans/snapshot` | per plan: the monthly price it would freeze, how many entitlements, how many rate bindings, and how many of those bindings have **no card version to bind to** |
| Subscription snapshot | `POST /subscriptions/snapshot` | per company: the legacy `plan_uuid`, the version it would be put on, or why it would be skipped |
| DID placeholder cost | `POST /pricebook/did/import` | countries read, rows that would be written, a sample, and that **every one** would be marked a placeholder |

They are also callable in code — `snapshotCardToVersionOne`, `snapshotPlans`,
`snapshotSubscriptions`, `importPlaceholderDidCosts` — all with `apply` defaulting
to false.

**Order matters:** rate cards first, then plans (so a plan can bind to a card
*version* rather than just a card), then subscriptions (so a company can be put on
a published plan version).

---

## 7. The legacy row — read this before anything is deployed

`companies.plan_uuid` and the `plans` row it names are **what the running system
actually reads**. Entitlements, rate cards, allowances: all of it. Nothing in
production knows that `subscription` exists.

So a company migrated to plan version 2 would still be **served version 1's plan
row**, because that is the row the API and the meter read. The subscription would
say one thing and the customer would get another, and the first anybody would
know about it is a billing dispute.

The single, well-tested function that closes that gap is
`syncLegacyPlanRow()` in `src/modules/subscriptions/legacy-sync.ts`. It writes
**only** `companies.plan_uuid`, never the dates, the credits or the plan features.
It is **off** unless `PA6_LEGACY_PLAN_SYNC=on`, because writing that column changes
what a live customer gets, immediately, with no deploy — and that is not a switch
a builder throws.

Every response that could have been affected says what it did:
`legacy_sync: { enabled, applied, note }`. `GET /subscriptions/legacy-drift` lists
every subscription that disagrees with the column.

**What breaks if it never runs:** plan migrations become a paper exercise.
Everything else in this lane — rate versions, the price book, DID cost, margin,
the change log — is unaffected, because none of it feeds the running system.

---

## 8. What is stubbed, and what is not done

Stated plainly, because a reader should not have to find out by trying it.

| Thing | Truth |
|---|---|
| **Buy rates** | The Buy card, its versions and its importer are built. **There are no buy rates in them**, because nobody has given us any. Until real ones are loaded, `/margin/summary` answers `available: false` with the reason, and no margin figure is invented |
| **The MongoDB adapter has never been run against MongoDB** | `MongoAiUsageSource` is written and typed, and loads the `mongodb` driver at run time. Every test uses the fixture double. **Point it at a real MongoDB read-only before trusting it.** platform-api does not depend on the driver: `npm install mongodb` on the host first |
| **AI token pricing is blended** | One `total_tokens` with no split, so input and output are priced the same. `token_split_known` is 0 on every row and the sku used is recorded on every row |
| **DID cost is entirely placeholder** | The importer copies the 1 / 0 / 1 values that are there and marks every row `is_placeholder: 1`. `GET /pricebook/did/coverage` says out loud that none of it is real |
| **Storage and infrastructure cost** | Not built. Pack section 7 says these are allocated, not measured. `usage_cost.cost_type` has room for them; nothing writes them |
| **Vendor invoice reconciliation (D6)** | Not built. `usage_cost.source` and `reconciled_at` exist, from PA-4 |
| **Invoices** | Lane PA-7. `/invoice/void` is still PA-7's 501 stub and says so |
| **Rate card retirement does not move anybody** | Retiring a plan version stops new sign-ups and **deliberately moves no existing subscription**. The note on the retired version records how many were left on it |
| **Billing periods** | `current_period_start` / `current_period_end` are set to a calendar month from the change. Nothing advances them: that is a job PA-7 needs |
| **Screens** | None. Lane PA-9 builds those from `docs/openapi.yaml` |

---

## 9. Deviations, and things outside this lane's directories

### 9.1 Changes outside `src/modules/{cost,pricebook,ratecards,plans,subscriptions}`

Minimal, and every one listed. `packages/authz` was **not touched**.

| File | Change | Why |
|---|---|---|
| `src/db/migrator.ts` | Added an optional `-- migrate:delimiter $$` directive, six lines | A trigger body contains semicolons, and the splitter cut them in half. Without a separator the immutability rules could not be in the database at all. Files with no directive behave exactly as before, and there is a test for that |
| `src/modules/index.ts` | Registered the seven new modules | The one shared file the README says a lane edits |
| `src/modules/_placeholders/index.ts` | Removed `/plan/upsert` and `/rate/insert`, left `/invoice/void` | This lane replaced them, as the brief instructed |
| `tests/integration/gate.test.ts` | The owner control now expects **400 from PA-6's handler** instead of 501 from a stub, and asserts the gate still allowed | Unavoidable: the stubs it asserted on no longer exist. What W2.1 tests — the gate — is unchanged and still asserted |
| `tests/integration/migrations.test.ts` | The reversal test counts the migrations instead of hard-coding six | It reversed 6 of 13 and then asserted the schema was empty. Counted, it works for PA-7 and PA-8 too |
| `scripts/proof-w2.1.sh` | Same 501→400 change, plus `PA_PROOF_CONTAINER` and `PA_PROOF_DB_PORT` env overrides (defaults unchanged) | So a later lane can run PA-1's proof against its own throwaway container. PA-1's handover anticipated this change |
| `README.md` | A "What lane PA-6 added" section | Asked for by the brief |
| `docs/openapi.yaml` | Regenerated with `npm run openapi` | Generated file |

### 9.2 Decisions I made, with the reason

| # | Decision | Why |
|---|---|---|
| 1 | **`plan.migrate` two-person is enforced in the service, not the catalogue** | A price rise needs a second person. `plan.migrate` is not a `twoPerson` key and `packages/authz` is lane PA-1's. The check uses the same `approval_request` table and the same approve endpoint, and answers the same 202. **Whoever owns `packages/authz` should move it to `twoPerson: 'conditional'`**, and then this code can be deleted |
| 2 | **New tables live in `mcm_control`, not `mycountrymobile_db`** | Contract 3.7 gives the platform side to platform-api, and it keeps the existing database untouched. Reads across the two schemas work because they are the same server |
| 3 | **`formatMicros` never rounds** | 122,710 micros prints as `0.12271`, not `0.1227`. A figure that quietly loses a digit is how two systems stop agreeing. `formatMicrosFixed` exists for display and for the pack's four-decimal-place comparison |
| 4 | **Only one draft per rate card and per plan at a time** | Two people editing the same draft past each other is a silent data loss. The second is refused by name |
| 5 | **A plan version binds to a rate card *version*, and a draft card version is refused** | Binding to a card whose rates can still move would make the price a plan promises meaningless |
| 6 | **The snapshot importers skip deactivated rates (`status = 'D'`) and report the count** | Copying a switched-off rate into a published version would make it live again |
| 7 | **`plan_version.price_terms`** holds the whole `MONTHLY`/`QUARTERLY`/`SIX_MONTH`/`YEARLY` table | `plans.cost` is a JSON term table, not a single price. `price_micros` is the monthly figure a customer actually pays, after any discount that is switched on |
| 8 | **The percentage bands in the import diff are half-open at the lower edge** | A fall of exactly 50% lands in "down 10 to 50", not "down over 50". Stated in the tests so nobody has to guess |

### 9.3 A note for whoever writes a migration next

The splitter strips `--` comment lines and then splits on `;` — so **a semicolon
inside a SQL string literal will cut a statement in half.** It cost me three
failed runs. Either avoid them, or name a separator with `-- migrate:delimiter $$`.
There is a test that fails if a PA-6 migration ever gains one.

---

## 10. Deploy order — when, and only when, the owner approves

**Nothing below has been done. This is a plan, not a record.**

1. An auditor who did not build this reproduces the test runs on 215 and says
   CONFIRMED, or does not.
2. Lane PA-1 goes first. `mcm_control` must exist, because every table here is
   in it.
3. `npm run migrate -- up` applies `100`–`106`. Additive; nothing existing is
   touched, and no table in `mycountrymobile_db` is altered.
4. Snapshot the rate cards, **dry run first**, and read the output. Then `apply`.
5. Snapshot the plans, dry run first. Then `apply`.
6. Snapshot the subscriptions, dry run first. Then `apply`. After this every live
   company has a subscription that agrees with `companies.plan_uuid`.
7. Load the vendor price book with real AI prices, and recompute a period.
   Compare the variance against the vendor's own invoice before trusting either.
8. Import the DID placeholder costs if the console wants them, and label them.
9. **Leave `PA6_LEGACY_PLAN_SYNC` off** until the owner has agreed what it does
   (section 7).
10. Buy cards and real carrier rates last, and only when somebody has the numbers.
    Margin stays "not available" until then, which is the honest answer.

Rollback: `npm run migrate -- down --steps 7` reverses all seven. It has been run
up, down and up again on the throwaway container **and nowhere else**.

---

## 11. Open decisions for the owner

1. **The rounding rule default.** Every new card version defaults to
   `60 / 60 / round up`, which bills a 62-second call as two minutes. That is what
   the reference platform publishes for its toll-free inbound. It is a column on
   the version and it is printed on the invoice, so the choice is visible — but
   nobody has chosen it. **Is 60/60/up right for our Sell cards?**
2. **Is metered voice revenue?** (Pack section 14, decision 2.) Section 7 of the
   pack measures seven weeks producing **$27.16** of international charge against
   thousands of absorbed domestic minutes. Cost now exists to answer it with
   numbers, but the answer changes what the plans should include and nobody but
   the owner can give it.
3. **Who supplies the buy rates, and when?** Until somebody does, there is no
   margin figure on this platform, and this lane will not invent one.
4. **`PA6_LEGACY_PLAN_SYNC`: on or off in production?** Section 7. Off means a
   migration changes the record and not the service. On means it changes a live
   customer's entitlements the moment it runs.
5. **The AI price book's opening figures.** The recomputation is only as good as
   the prices in it, and the book is empty.
6. **Do we count an internal call as one call or two?** (Pack section 6.) It is a
   counting decision, not a code one, and until it is settled the call counts and
   the minute counts will not reconcile.

---

## 12. Where things are

| What | Path |
|---|---|
| This lane's worktree | `/home/ucaas/wt-platform-api-pa6-cost-versions`, branch `lane/pa6-cost-versions` |
| Migrations | `migrations/100_*.sql` … `migrations/106_*.sql` |
| Modules | `src/modules/{ratecards,pricebook,cost,plans,subscriptions}/` |
| Tests | `tests/unit/pa6-*.test.ts`, `tests/integration/pa6-*.test.ts` |
| Fixtures — the real table shapes from 181 | `tests/fixtures/pa6-main-schema.ts` |
| Fixtures — PA-4's tables, read from PA-4's repo | `tests/fixtures/pa6-pa4-schema.ts` |
| API document for lane PA-9 | `docs/openapi.yaml`, 99 operations |

**The branch has not been pushed anywhere.** Under the working agreement backup
comes before testing, and this exists on one disk. Somebody with credentials needs
to add a remote and push `lane/pa6-cost-versions`.
