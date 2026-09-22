# Platform account — build plan and shared contracts

**21 September 2026.** Builds `docs/SUPERADMIN-HANDOVER-PACK.md` (the platform-account
pack). This file is the contract between the build lanes. If a lane needs to
break a contract here, it changes this file first and says so on the board.

Status of everything in this file: **OPEN** until a lane row on
`docs/PROGRAM-BOARD.md` says otherwise. Builders stop at CLAIMED or TESTED.
Nothing here is deployed. **181 is read-only for every lane.**

> **Corrected 22 September.** The build differs from this document in nine places;
> the authoritative list, with reasons, is `platform-api/docs/CONTRACT-CORRECTIONS.md`
> (copy under `backend-patches/platform-account/platform-api-docs/`). In short:
> 3.5 — `service_status` is **derived** from `mcm_control.company_service_hold`
> (one standing hold per source; the column is the most severe hold, or ACTIVE;
> releasing a hold re-evaluates, never sets ACTIVE) — **needs the owner's yes**;
> 3.3 — `plan.migrate` is conditional two-person, and `rollup.view`,
> `rollup.run`, `notification.edit` plus PA-8's fraud/provisioning/retention/
> legalhold/dsr/registry/support.trace keys exist; 3.7 — `usage_cost`,
> `company_billing_mode`, `wallet_transaction` and every new platform table live
> in `mcm_control`, not `mycountrymobile_db`, and `wallet_transaction` has no
> `uuid`; 3.4 — real column names are `last_reauth_at`, `role_uuid`,
> `scope_organisations`, `granted_at`, `requested_by`/`decided_by`,
> `occurred_at`/`actor_uuid`; 3.8 — 202 pending, re-auth-required and
> `available:false` response shapes are documented in `docs/openapi.yaml`;
> section 4 — the `_placeholders` module no longer exists; section 5 — one shared
> test container per run, not one per lane.

## 1. Owner decisions taken as given

The owner said on 21 Sep: build all of it, audit, then deploy only on approval,
and "I will go with your recommendations". So Section 14 of the pack is taken as:

| # | Decision | Taken as |
|---|---|---|
| 1 | Wave One first | Yes. Reconciliation, version control and the deploy lock run beside the builds, and **no service is rebuilt from source on 181** |
| 2 | Is metered voice revenue? | Not decided by us. Cost and margin are built so the owner can decide with numbers |
| 3 | Charging switch | Per company, never global, default `report`. Built, left off |
| 4 | Disposable company | "Unified Testing 345" `f19350a4-b7e9-4b30-a697-1a15be9ad07c`. Still needs the owner's yes before any destructive proof |
| 5 | Reseller | Out. Scope axis is built; feature deferred; screens labelled |
| 6 | Break-glass holders | Owner names two people at deploy time. Every use alerts |
| 7 | Deleting a company | Built as: suspend → cancel → purge, purge is two-person and drops the database. The 11 orphans are listed, not dropped |
| 8 | Budget | Not applicable |

## 2. Why the shape is what it is

Three measured facts decide the architecture:

1. **No service on 181 is a git checkout, and default-api carries 350 hand-edits.**
   A rebuild reverts the security fixes. So default-api may only receive a
   **small anchored patch**, in the proven `backend-patches` shape.
2. **The default-api checkout on 215 does not compile today** (8 errors in
   another agent's uncommitted files) and lacks routes that are live.
3. The 21 Sep architecture note already chose a separate service and a separate
   schema for the platform side.

Therefore:

| Piece | Where | Delivered as |
|---|---|---|
| **platform-api** — new service. Identity, audit, approvals, impersonation, cost, versions, invoices, dunning, rollups, support, fraud | New repo `/home/ucaas/UCAAS/mcm-repos/platform-api` | A real source tree with history. Deployable on its own, touches no running service |
| **mcm_control** — new MySQL schema | Same MySQL server as `mycountrymobile_db` | Reversible migrations inside platform-api |
| **Admin gate** in default-api — one function in front of all 128 admin routes | default-api branch + dist patcher | Source on a branch from `origin/main`; anchored patcher with `--check` default, marker, backup, rollback, verify-live |
| **Switch enforcement** | call-manager-api (Go), fs-xml-api (Go), one Lua prompt table | Branches + bundles. Own tests |
| **Metering** | New repo `/home/ucaas/UCAAS/mcm-repos/metering` holding the two live `/opt` scripts, byte-identical first commit, then extended | Source tree + install script with `--check` default |
| **Console screens** | admin-portal | Branch from a snapshot commit of the tree that is actually deployed |

No Kafka, no ClickHouse, no data lake. No rewrite of `cdr-ingest.py` or
`usage-meter.py`. No rival names in product text, code or commit messages.

## 3. Contracts

### 3.1 Tokens (S4)

- Platform tokens are signed with **`ADMIN_JWT_SECRET`**, never `JWT_SECRET`.
  HS256, `aud = "mcm-platform"`, `iss = "platform-api"`, `sub = admin_user.uuid`,
  `sid = admin_session.uuid`, lifetime 8 h, no remember-me.
- A service with `ADMIN_JWT_SECRET` unset or equal to `JWT_SECRET` **refuses to start**.
- Login, MFA (TOTP) and re-authentication live in platform-api:
  `POST /api/platform/v1/auth/login`, `/auth/mfa/verify`, `/auth/reauth`, `/auth/logout`.
  Captcha stays mandatory on login.
- The default-api gate accepts platform tokens only. `ADMIN_LEGACY_TOKEN=on`
  is a deploy-window escape, default off, logged on every use.

### 3.2 The decision function (pack §3.1)

One pure function, one test suite, used by both services:

```
decide({ admin, grants, permission, target, now, reauthAt, approval })
  -> { outcome: 'allow' | 'refuse' | 'pending', status: 200|401|403|202, reason }
```

Order, fail closed at every step: token → admin active → route has exactly one
permission key (else the service does not boot) → a live grant (not revoked, not
expired) whose role holds the key → target inside grant scope → sensitive key:
fresh re-auth (≤ 10 min) and/or an approved `approval_request` by a different
admin, else `pending`/202. **Every outcome writes an audit row, refusals included.**

Lives in `platform-api/packages/authz` with zero dependencies. default-api
vendors a copy; a test in each repo fails if the two copies' hashes differ.

### 3.3 Permission keys

Exactly the keys in pack §5, plus those the 128 existing routes need
(`did.*`, `addon.*`, `organisation.*`, `ai.*`, `alert.*`, `notification.*`,
`dnc.*`, `otp.master`, `dashboard.view`, `billing.view`, `meeting.view`,
`sms.view`, `call.view`). Naming: `<noun>.<act>`, the business act, not the screen.

Sensitivity: `two_person` — `company.purge`, `plan.publish`, `rate.publish`,
`invoice.void`, `credit.issue` above the L2 bound, `admin.grant` of platform_owner,
`charging.enable`. `reauth` — `impersonate.start`, `recording.play`,
`recording.export`, `report.export.pii`, `admin.role.edit`, `otp.master`.

System roles (bundles, seeded, not editable): `break_glass`, `platform_owner`,
`finance`, `support_l1`, `support_l2`, `network_ops`, `compliance`, `read_only`.
Custom roles from day one. Scope: `all` (with a separate `includes_future` flag),
`organisation:[…]`, `company:[…]`. A scoped grant never carries `invoice.*`,
`cost.*`, `margin.view`, `audit.view`.

Grant rules enforced in the service, with tests: nobody grants a role they do
not hold or outside their own scope; grants may expire; the last
`platform_owner` cannot be revoked; `break_glass` does nothing but restore
grants and alerts on every use.

### 3.4 mcm_control tables — identity (owned by platform-api)

`admin_user`, `admin_session`, `admin_permission`, `admin_role`,
`admin_role_permission`, `admin_grant`, `approval_request`,
`impersonation_session`, `admin_action_audit`.

`admin_action_audit` is append-only: no UPDATE or DELETE grant for the service's
MySQL user, plus `prev_hash`/`row_hash` (SHA-256 chain) so an edit is detectable.
Columns: who (uuid + email), when, ip, user agent, permission key, method, route,
target type/id, company, organisation, changes JSON, outcome
(`allowed|refused|pending|error`), reason, status code, request id. Seven-year
retention. **Reads of recordings and PII exports are audited as reads.**

`admin_user.legacy_admin_uuid` links the one existing `admins` row. `admins` is
left in place and untouched.

### 3.5 Company service state (owned by platform-api; read by the switch)

New column on `mycountrymobile_db.companies`:

```
service_status ENUM('ACTIVE','RESTRICTED','SUSPENDED','CANCELLED') NOT NULL DEFAULT 'ACTIVE'
service_status_reason VARCHAR(64) NULL, service_status_at DATETIME NULL
```

`RESTRICTED` = outbound chargeable calls refused (dunning step 3, spend cap).
`SUSPENDED`/`CANCELLED` = all non-emergency outbound refused. Additive, default
ACTIVE, so applying it changes nothing until somebody sets it. **Deploy order:
column first, then the Go service**; the Go query tolerates the column's absence
by treating it as ACTIVE and logging once.

### 3.6 Switch refusal (pack §3.2)

Order inside the rates decision, **emergency first**: emergency number →
always allow, never rated, never counted against anything → country allow list
(exists) → `service_status` → wallet/cap for chargeable destinations only.
New messages: `ACCOUNT_SUSPENDED`, `ACCOUNT_RESTRICTED`, `INSUFFICIENT_BALANCE`.
Each refusal is logged with company, destination class and reason. The emergency
list is data (`emergency_numbers` by country, seeded 911/933/112/999/000/111/110/
119/100/101/102/108), not a literal.

### 3.7 Money (owned by the metering lane where it writes, platform-api where it writes)

- New tables use integer **micros** (`*_micros BIGINT`, millionths of the currency
  unit) plus `currency CHAR(3)`. Never a float. Existing decimal columns are left alone.
- `usage_meter` keeps its shape; inbound and messages write the same shape with
  `direction` and a new nullable `service` (`CALL|SMS|MMS|FAX`).
- `usage_cost` — sibling of a `usage_meter` row: `usage_meter_id`, `cost_type`,
  `vendor` (provider uuid), `cost_micros`, `currency`, `source`
  (`estimated|vendor_invoice`), `buy_rate_ref`, `reconciled_at`. UNIQUE on
  (`usage_meter_id`,`cost_type`).
- Buy cards reuse `ratecards` with `type='Buy'` and the existing rate tables.
- `company_billing_mode` — `company_uuid`, `mode` (`report|charge`), `enabled_by`,
  `approved_by`, `enabled_at`. Absent row = `report`.
- `wallet_transaction` — append-only ledger: `company_uuid`, `kind`
  (`usage_debit|reversal|topup|credit|adjustment`), `amount_micros`, `currency`,
  `idempotency_key` UNIQUE (`usage:<usage_meter.id>` for debits), `ref`,
  `created_by`. `companies.credits` is updated in the same transaction.
- Published versions are immutable: `rate_card_version`, `plan_version`; a call
  rates against the version in force at `start_stamp`. Rounding is a column on
  the card version and is printed on the invoice.

### 3.8 API shape

`/api/platform/v1/...`, JSON, cursor pagination, every list carries
`data_as_of` and `row_count` (pack G6). Errors: `{ error: { code, message } }`.
403 never signs the user out; only a 401 **from the auth endpoints or on the
session check** does (D-2).

## 4. Lanes — one builder each, no shared files

| Lane | Pack items | Builder | Repo / branch |
|---|---|---|---|
| PA-1 platform-api: skeleton + identity | W2.1, J1–J6, H2, S2–S4 | security-engineer | `platform-api` · `main` (new repo) |
| PA-2 default-api admin gate | W2.1 (the 128 routes), D-1, D-4, J7 | fullstack-engineer | `default-api` · `security/platform-admin-gate-20260921` |
| PA-3 switch enforcement | W2.2, A5, S10 | voip-engineer | `call-manager-api`, `fs-xml-api` · `build/service-state-enforcement-20260921` |
| PA-4 metering under version control, then carrier, inbound, messages, cost rows, charging | W1.2 (scripts), C4, C5, C7, D2, W3.4, W4.1 | fullstack-engineer | `metering` · `main` (new repo) |
| PA-5 reconciliation table | W1.1 | auditor | this repo · docs only |
| PA-6 platform-api money: cost, price book, plan/rate versions, bulk import | W3.1, W3.2, B2, B6, B7, D1, D3, D4, D-3 | after PA-1 lands | `platform-api` module dirs |
| PA-7 platform-api: invoices, dunning, credits, revenue metrics | W4.2, E2–E7 | after PA-6 | `platform-api` |
| PA-8 platform-api: rollups, support console, fraud, compliance, provisioning state machine | W4.3, W4.4, W3.3 (state machine only), A4, A6, G1–G6, H1–H4, I1, I4–I6 | after PA-1 | `platform-api` |
| PA-9 console screens | every screen above, D-2, D-5, D-6 | ui-engineer, after API contracts exist | `admin-portal` |
| PA-10 security, load, stress harness | pack §12 | security-engineer + auditor, on a staging stack on 215 | this repo `tests/platform/` |

**Not built, on purpose:** the rewritten public sign-up flow is not deployed or
changed (pack §13). W3.3 is limited to the provisioning state machine and the
failed-sign-up screen.

## 5. Testing ground

Integration tests run against a throwaway `mysql:8.0` container on 215 named
`pa-test-<lane>` on a non-default port, removed afterwards. **Never** against 181,
never against the `ucaas-mysql` or `c12-rehearsal` containers. Evidence names the host.

## 6. What "finished" means here

The pack's six gates. A lane reaches **TESTED** when its branch is pushed (or
bundled, for Bitbucket repos that cannot be pushed from 215), its tests pass and
its proof-with-control script exists and passes on the 215 staging stack. It
reaches **CONFIRMED** only by the auditor, and **DEPLOYED** only by the owner's
developer after the owner's explicit approval.
