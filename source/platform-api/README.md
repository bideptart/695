# platform-api

The platform account service for MyCountryMobile: **who our own staff are, what
they may do, and a record of everything they did.**

Build plan lanes **PA-1, PA-6, PA-7 and PA-8**, merged. Contracts it implements
are in
`/home/ucaas/wt-platform-account/docs/PLATFORM-ACCOUNT-BUILD-PLAN-2026-09-21.md`;
`docs/CONTRACT-CORRECTIONS.md` lists every place this build differs from it.

**Nothing here is deployed.** It touches no running service. Host
`104.194.8.181` is not involved at any point, including in the tests.

---

## What it does

| Area | What it holds |
|---|---|
| **Identity** | Platform administrators, sessions, roles (eight built-in plus custom ones), and grants of a role over a scope |
| **The decision** | One pure function, `packages/authz`, that answers "may this member of staff do this?" — used here and vendored by default-api |
| **Audit** | An append-only log with a SHA-256 hash chain, written for **every** request, refusals included |
| **Two-person rule** | Sensitive actions answer 202 and wait for a different administrator who holds the same capability |
| **Impersonation** | A recorded session with a required reason, a 30-minute ceiling, and a one-time ticket default-api exchanges for a customer token |
| **Company service state** | Restrict, suspend, cancel, reactivate — as the **most severe of the reasons held** against a company, so the dunning ladder and the fraud engine cannot undo each other. Purge is a **dry run only** |
| **Money in** (lane PA-7) | Invoices, the month-end run, a double-entry ledger, payments, the dunning ladder, credits and refunds, the wallet view, and revenue metrics with written formulas |
| **Cost and versions** (lane PA-6) | Frozen rate card and plan versions, subscriptions, the vendor price book, DID cost, and margin that prints how much of it is actually known |
| **Reporting and operations** (lane PA-8) | The nightly collector with a hard connection ceiling, fact tables, the dashboard and exports, the support console, fraud detection, compliance and the provisioning observer |

---

## Running it

### 1. A database

MySQL 8. The service owns a new schema, `mcm_control`, and reads the existing
`mycountrymobile_db`. It never creates or drops a tenant database.

### 2. Configuration

```bash
cp env.example .env
```

Then fill in `.env`. Two values stop the service starting if they are wrong:

- **`ADMIN_JWT_SECRET`** must be set, at least 32 characters, and **must not
  equal `JWT_SECRET`** (contract 3.1). Generate one with
  `openssl rand -base64 48`.
- **`MFA_ENC_KEY`** must decode to exactly 32 bytes. `openssl rand -hex 32`.

### 3. Migrations

```bash
npm run migrate -- up                 # mcm_control
npm run migrate -- up --set main      # the companies.service_status columns
npm run migrate -- status             # what is applied
npm run migrate -- down --steps 1     # reverse the newest one
```

Every migration is a numbered `.sql` file with a `-- migrate:up` section and a
`-- migrate:down` section. The runner records each one in `schema_migrations`
with a checksum and **refuses to run if a file changed after it was applied** —
write a new migration instead of editing an old one.

`migrations/` targets `mcm_control`. `migrations-main/` is separate **because it
targets `mycountrymobile_db`**, the existing database, and must never be run by
accident. Deploy order for that one is stated in contract 3.5: the column first,
then the Go service that reads it.

A migration that needs a stored routine or a trigger writes `DELIMITER $$`
before it and `DELIMITER ;` after, exactly as it would in a MySQL client. That
is how `100`, `102`, `104` and `206` keep their trigger bodies whole. **It is
the only directive the runner supports**: lanes PA-6 and PA-7 each added one
with different syntax, and the merge kept this one and converted the other
lane's files to it.

Numbers are reserved per lane: **001–099** skeleton and identity (PA-1),
**100–199** PA-6, **200–299** PA-7, **300–399** PA-8, **400–499** the
integration. The runner records versions, not positions, so a gap is not a
problem.

### 4. The first administrator

```bash
BOOTSTRAP_PASSWORD='...' npm run bootstrap -- --email owner@example.com
# or, without putting a password in the environment:
npm run bootstrap -- --email owner@example.com --invite-out /root/invite.txt
```

It seeds the permission catalogue and the eight built-in roles, creates the
account, links it to the one existing `admins` row (or takes
`--legacy-admin-uuid`), and grants `platform_owner` over everything.

**It prints no password, token or secret.** With `--invite-out` it writes a
one-time invitation to that file at mode 0600 and prints only the path.

### 5. Start it

```bash
npm run build && npm start     # or: npm run dev
```

---

## Testing

```bash
npm run test:unit          # no database needed
npm run test:integration   # needs the throwaway container below
npm test                   # both
npm run lint && npm run typecheck
```

### The throwaway database

Integration tests and the proofs use one container **you** start, on a
non-default port, and remove afterwards. One container for the whole service:
the four lanes each had their own while they ran in parallel, and that is now a
trap rather than a convenience.

```bash
PW=$(openssl rand -base64 18 | tr -dc 'A-Za-z0-9' | head -c 20)
docker run -d --name pa-test-int -e MYSQL_ROOT_PASSWORD="$PW" \
  -p 127.0.0.1:33620:3306 mysql:8.0
printf '%s' "$PW" > tests/.mysql-password && chmod 600 tests/.mysql-password
# afterwards:
docker rm -f pa-test-int
```

`PA_TEST_DB_PORT`, `PA_PROOF_CONTAINER` and `PA_PROOF_DB_PORT` override the
defaults if you want a different container.

**Never** run these against `ucaas-mysql`, against `c12-rehearsal`, or against
`104.194.8.181`. `scripts/proof-setup.ts` refuses any host that is not
`127.0.0.1`, and refuses port 3306.

### The proofs

```bash
npm run proof:all      # every proof below, one verdict
```

Each one names the host on every piece of evidence and each carries its control.

| Script | What it proves |
|---|---|
| `npm run proof:w2.1` | Platform identity. `support_l1` refused on three finance routes and every refusal audited; a `platform_owner` gets a genuine 200 on each of `/plan/upsert`, `/rate/insert` and the invoice void, read back out of the database; an invented route is 404; a customer token fails on its **signature**; the service refuses to start with an undeclared route; the audit chain verifies |
| `npm run proof:w3.1` | Cost, against a hand calculation |
| `npm run proof:w3.2` | Plan and rate card versions, and grandfathering |
| `npm run proof:w4.2` | Invoicing: three paths, one number |
| `npm run proof:w4.3` | Roll-ups, and the collector's connection ceiling |
| `npm run proof:w4.4` | The support console and fraud detection |
| `npm run proof:int.1` | The seams between the lanes |
| `npm run proof:int.2` | Service-state holds and single-instance safety |
| `npm run proof:security` | The security pass, and that `docs/openapi.yaml` has not drifted |

### The scheduled jobs

Nothing in this service runs on its own. One job per invocation:

```bash
npm run tick -- dunning
npm run tick -- rollup --from 2026-09-01 --to 2026-09-30
npm run tick -- invoice-run --month 2026-08 --dry-run
```

Exit 3 means another runner holds the lock — refused, not queued, and not a
failure. `deploy/systemd/` has five timer units, **all disabled**, and a README
saying which are safe to enable and which are not.

---

## How the gate works

Every request goes through one decision, in this order, refusing at every step
(contract 3.2):

```
a token that verifies          -> else 401
the route's ONE permission key -> else the service never started
a live grant holding that key  -> else 403, recorded
the target inside its scope    -> else 403, recorded
sensitive? fresh re-auth       -> else 403 REAUTH_REQUIRED, recorded
sensitive? a second approver   -> else 202 pending, recorded
                allow, recorded
```

A **403 never signs the administrator out.** Only a 401 does. That is defect D-2
and the console depends on it.

### Adding a module

Later lanes add modules without touching existing ones:

1. Make `src/modules/<name>/index.ts` exporting a `ModuleDef`:

   ```ts
   export const ratesModule: ModuleDef = {
     name: 'rates',
     basePath: '/rates',
     routes: [
       {
         method: 'post',
         path: '/:uuid/publish',
         summary: 'Publish a rate card version',
         permission: 'rate.publish',                       // exactly one key
         validate: { params: uuidParam, body: publishSchema },
         target: (req) => ({ type: 'rate_card', id: req.params.uuid }),
         handler: async (req, res) => { /* ... */ },
       },
     ],
   };
   ```

2. Add it to the list in `src/modules/index.ts`. That is the only shared file.
3. `npm run openapi` to regenerate `docs/openapi.yaml`.

The modules, and who owns them:

| Directory | Lane | What it holds |
|---|---|---|
| `auth`, `identity`, `audit`, `approvals`, `impersonation`, `company`, `security` | PA-1 | Who our staff are, what they may do, and what they did |
| `invoices` | PA-7 | The invoice object, the month-end run, the ledger, tax and the price source |
| `payments` | PA-7 | Payment attempts, the idempotent retry, the read-only reconciler, the provider interface |
| `dunning` | PA-7 | The remind → warn → restrict → suspend ladder, and the notifier |
| `credits` | PA-7 | Credit notes, refund requests, write-offs |
| `wallet` | PA-7 | The wallet ledger and its reconciliation |
| `revenue` | PA-7 | MRR, ARR, ARPU, churn, ageing, and the legacy view |
| `ratecards`, `pricebook`, `cost`, `plans`, `subscriptions` | PA-6 | Rate card and plan versions, the vendor price book, DID cost, margin, subscriptions |
| `rollups`, `reports`, `carrierquality` | PA-8 | The nightly collector, the fact tables, the dashboard, exports and scheduled reports |
| `support`, `fraud`, `compliance`, `provisioning` | PA-8 | Company 360, call trace, fraud rules, retention and legal hold, the provisioning state machine |

Money inside those modules is **integer micros** and never a float. See
`docs/REVENUE-METRICS.md` for every formula, and **`HANDOVER.md`** for what is
built, what is a stub, what is off by default, and the decisions the owner still
has to sign. `docs/CONTRACT-CORRECTIONS.md` lists every place the build differs
from the build plan.

Each route declares **exactly one** of:

| Declaration | Means |
|---|---|
| `permission: '<key>'` | The normal case. The full gate runs |
| `public: true` | No token is possible yet: sign-in, the passcode step, accepting an invitation, redeeming an impersonation ticket. Still audited |
| `selfService: true` | Needs a finished sign-in, but acts only on the caller's own account: logging out, enrolling a passcode, re-authenticating |

Declaring none, or more than one, **throws during start-up** and the process
does not come up. There is a test for that, and the proof script runs it.

`target` matters: it is how the scope test knows which customer is being reached
for, and it is what the audit row records. A route that acts on a customer and
declares no target can only be reached by an administrator with `all` scope.

---

## Permission keys and roles

The catalogue lives in `packages/authz/src/permissions.ts` and the bundles in
`roles.ts`. **The package is authoritative, not the database** — `seedCatalogue`
makes the tables agree with the code, and deletes keys the code no longer has.

Sensitivity is a property of the key, not the route:

- **`reauth`** — the caller must have confirmed their password in the last ten
  minutes: `impersonate.start`, `recording.play`, `recording.export`,
  `report.export.pii`, `admin.role.edit`, `otp.master`.
- **`twoPerson`** — a different administrator holding the same key must approve:
  `company.purge`, `plan.publish`, `rate.publish`, `invoice.void`,
  `charging.enable`, plus `credit.issue` above the bound and `admin.grant` of
  `platform_owner`.
- **`topLevelOnly`** — the books and the audit trail, which a scoped grant never
  carries: `invoice.*`, `cost.*`, `margin.view`, `audit.view` and the
  `admin.*`/`security.*` keys.

### Sharing the decision with default-api

`packages/authz` has **zero runtime dependencies** and compiles to plain
CommonJS, so default-api vendors a copy of `src/`:

```bash
npm run build:authz               # -> packages/authz/dist
node packages/authz/hash.js       # the hash of the four decision files
```

`HASH` is checked by a test in this repository and by the matching test in
default-api. If the two copies drift, both go red. See
`packages/authz/README.md`.

---

## The audit log

One row per request, in `mcm_control.admin_action_audit`. It records who, when,
from which address, which capability, which route, which customer, what changed,
the outcome (`allowed` / `refused` / `pending` / `error`) and the reason.

**Reads are recorded as reads** (`is_read = 1`) for the keys that touch personal
data or recordings, which is the question everybody asks after an incident.

It is append-only in two independent ways:

1. **Privileges.** `scripts/mysql-audit-grants.sql` creates the service's MySQL
   user with `SELECT, INSERT` on that table and no `UPDATE` or `DELETE`. It is a
   documented script for a database administrator to run **by hand**; the
   migration runner does not execute it.
2. **A hash chain.** Each row carries the previous row's hash, so an edit or a
   deletion is detectable even by somebody who does have the privileges.

```bash
npm run verify-chain     # exit code 1 if a row was changed or removed
```

`changes` is a `LONGTEXT` column holding canonical JSON, not a `JSON` column,
because MySQL reformats what it stores in a `JSON` column and that would break
the chain on read-back. Cast it when you need to query inside it.

**Retention is seven years.** Pruning older rows is a separate privileged job
that does not exist yet, and it must re-anchor the chain when it runs.

---

## The staff IP allow list

CIDR ranges in `mcm_control.admin_ip_allowlist`, checked in middleware in front
of every route, sign-in included.

**An empty list, or a list where every entry is switched off, allows every
address.** That is deliberate: creating the table must not lock the platform
out. The list only starts refusing once somebody puts an active range in it.

Adding a **first** range that does not cover your own address is refused by
name, because it would shut you out of the session you are using. Send
`force: true` if you mean it.

---

## What is a stub

Stated plainly, because a reader should not have to find out by trying it:

- **`src/modules/_placeholders`** — **gone.** All three stubs (`POST /plan/upsert`,
  `POST /rate/insert`, `POST /invoice/void`) are now real routes: PA-6 built the
  first two and PA-7 replaced the third with `POST /invoices/{uuid}/void`. The
  module was deleted at the integration merge; nothing in this service answers 501.
- **Lane PA-7's own stubs** are listed in `HANDOVER.md`. The short version:
  nothing sends a notification, nothing calls a real payment provider.
- **Company purge** — `POST /companies/{uuid}/purge-request` records an approved
  decision and reports what a purge *would* drop. **There is no code path in
  this service that drops a database or deletes a customer's rows**, and
  `company_purge_job.executed_at` is always NULL. Somebody must still build the
  execution half, deliberately, with the owner's approval.
- **Alerts** — break-glass and impersonation raise an alert through
  `ALERT_WEBHOOK_URL`. With no URL set, they are written to the local log only.
- **Email** — invitations return the token in the API response. Nothing here
  sends mail; the console or a later lane must.

---

## What lane PA-6 added

Cost, the price book, and versions that cannot be edited behind your back.
The full account is in `HANDOVER-PA6.md`; this is what a developer needs to know
before touching these modules.

| Module | Base path | What it holds |
|---|---|---|
| `src/modules/ratecards` | `/rates` | Rate card versions, their rates, the two-person publish, "the rate in force at 14:32", the bulk import, Buy cards and the carrier bindings report |
| `src/modules/pricebook` | `/pricebook` | The dated vendor price book, and DID cost per country and type |
| `src/modules/cost` | `/cost` | AI cost recomputed from the price book, beside the vendor's own figure |
| `src/modules/cost` | `/margin` | Margin by company, plan, country, carrier or day, with its coverage |
| `src/modules/plans` | `/plans` | Plan versions, entitlements, rate bindings and quotes |
| `src/modules/subscriptions` | `/subscriptions` | Which company is on which plan version, the change log and the migration tool |

`src/modules/cost/money.ts` holds the money helpers every one of them uses.
**Amounts are integer micros, never a float** (contract 3.7), and `formatMicros`
never rounds — `formatMicrosFixed` is for display.

### Three rules these modules keep

1. **A published version never changes.** Enforced in the service *and* by a
   database trigger on `rate_card_version`, `plan_version`, their children and
   `vendor_price_book`. A raw `UPDATE` is refused. The tests prove it with a
   control: the same statement succeeds against a draft.
2. **Nothing is ever guessed.** No rate match is `UNRATED`. No price in the book
   is `priced: false` with the reason. No cost coverage is `available: false`
   with the reason. A zero is never used to mean "we do not know".
3. **Every importer is a dry run by default and a no-op the second time.**

### Migrations

This lane owns **100–199**. `migrations/100` to `migrations/106`, all in
`mcm_control`. A migration whose statements contain semicolons — a trigger body —
names its own separator on a line of its own:

```sql
-- migrate:delimiter $$
```

Files without that line split on `;` exactly as before. **A semicolon inside a
SQL string literal will still cut a statement in half**, so avoid one or name a
separator.

### Tables owned by other lanes

`usage_cost`, `call_carrier_attribution`, `wallet_transaction` and
`company_billing_mode` belong to lane **PA-4** (`mcm-repos/metering`). This lane
reads them and must never define them. The integration fixtures load PA-4's own
`.up.sql` files, and a test fails if the local fallback copy drifts from them.

### Running this lane's tests

Everything defaults to the one container now; there is nothing extra to set.

```bash
npm run test:integration
npm run proof:w2.1
```

---

## Status

**TESTED.** All four lanes are merged. 326 unit tests and 388 integration tests
pass — **714**, none failing — and all nine proofs run green with their
controls, against a throwaway container `pa-test-int` on 215. `npm audit`: 0
vulnerabilities. Migrations go up from empty, down to empty and up again.

It is **not CONFIRMED** — that word belongs to the auditor, not the builder —
and it is **not deployed**. See `HANDOVER.md`.

---

## Lane PA-8 — rollups, reports, support, fraud, compliance, provisioning

Added by lane PA-8. Migrations `300`–`340`. Seven module directories:
`rollups`, `reports`, `support`, `fraud`, `compliance`, `provisioning`,
`carrierquality`.

### The one rule that matters here

**A serving endpoint never opens a tenant database.** Pack scenario L1 names
reporting fan-out across the 83 tenant databases as the most likely way to take
the phone system down, because the API, the database and the switch share one
box. So:

- `src/modules/rollups/collector.ts` is the **only** thing that visits tenant
  databases, through **one shared pool** with a hard connection ceiling
  (`ROLLUP_TENANT_CONNECTIONS`, default **2**), tenants visited one at a time,
  a per-tenant time budget, incremental by watermark, back-off when the server
  reports a high `Threads_connected`, and a kill switch.
- Everything that serves a figure reads `fact_daily_*` tables.
- `tests/unit/pa8-serving-path.test.ts` walks the static import graph and fails
  if a serving file can reach the collector, or if any file outside a short
  named allow list imports the tenant pool.
- The one exception is the support console's `tenant-peek.ts`: a bounded,
  single-company, on-demand read, through that same ceiling-limited pool.

### Environment

All optional, all read at the point of use so nothing else has to change:

| Variable | Default | What it does |
|---|---|---|
| `ROLLUP_TENANT_CONNECTIONS` | `2` | The hard ceiling on tenant connections |
| `ROLLUP_TENANT_BUDGET_MS` | `5000` | A slow tenant is abandoned, not the run |
| `ROLLUP_THREADS_CEILING` | `120` | Stand down above this `Threads_connected` |
| `ROLLUP_BATCH_ROWS` | `5000` | Rows read per tenant batch |
| `PA8_OBSERVER_HOST` | `unknown-host` | The host name recorded on every observer run |

`rollup_control` overrides the first three at run time, and carries the kill
switch, so an operator can stop a collection without a deploy.

### Where every figure comes from

Every fact row carries a `source`, and every list carries `data_as_of` and
`row_count`. Where a lane that owns a ledger has not landed, the answer is
`available: false` with a reason — **never a zero**. That applies to revenue and
cost (`wallet_transaction`, `usage_cost`), to carrier attribution, to invoices
and dunning, and to MOS and post-dial delay, which are reported only where a
real measurement exists.

### Testing this lane

```bash
npx tsx --test tests/unit/pa8-*.test.ts
npx tsx --test --test-concurrency=1 tests/integration/pa8-*.test.ts
```

`tests/integration/pa8-env.ts` gives this lane's suites their own SCHEMA names
inside the shared container, so they and PA-1's can run at the same time without
one dropping the other's database. Every fixture is synthetic; nothing in this
lane connects to `104.194.8.181`.

### Adding a module here

Same as above, with one extra rule: if the module serves a figure, add its entry
file to `SERVING_ENTRIES` in `tests/unit/pa8-serving-path.test.ts`. If it needs
a tenant read, it goes on the allow list in the same file and somebody should
ask why.
