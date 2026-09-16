# Plans & billing — fix 1 and fix 2 (15 Sep 2026)

Two of the four things that had to be true before the new plans are advertised.
Built and rehearsed here; applied on the live API by the owner with one command.

## Apply

```bash
bash /root/mycountrymobile-web/backend-patches/plans-billing/apply.sh
```

Six steps, one ssh each, stops at the first failure: stage files on 104 → guarded schema
change → two dist patches (each backs up what it touches) → `node --check` on all five
files → `pm2 reload default-api --update-env` → a public verification of the plan list.

## Fix 1 — hidden plans were still selectable inside the portal

`GET /api/plan/list` filtered on `status` only, so a plan hidden from the pricing page
(`show_on_pricing = 0`) was still listed — and choosable — from Change plan. The list is
now **what is for sale, plus the caller's own plan** when a valid login token is on the
request. That second clause matters: the Plan, Storage and Change plan screens find the
company's plan in this list, and 67 companies sit on hidden (grandfathered) plans.

No token, or a bad one, gives the public list — never an error — because the pricing
page calls this endpoint with no token at all. Admin tokens are not user tokens, so
they get the public list too; super-admin has `/api/admin/plan/list` for everything.

Files: `dist/controllers/PlanController.js` (patch `patch_plan_list_visibility.py`),
source `src/controllers/PlanController.ts`.

## Fix 2 — "100 texts a month" was not true

SMS charged the wallet from the first message and never read `free_sms`. Now:

| Where | What happens |
|---|---|
| Schema | `companies.free_sms`, `companies.free_mms` (INT NULL). `company-free-sms.sql`, guarded. |
| Grant | `CommonHelper.getPlanAiFreeMinutes` now also returns `free_sms` / `free_mms` from the plan, so every path that already spreads it — sign-up, trial sign-up, admin company create, plan change, renewal cron — grants texts the same way it grants AI replies. Yearly plans get 12×, as the AI allowance does. |
| Send | A message may go while free texts remain, even with an empty wallet (`SmsAllowanceHelper.hasAllowance`). |
| Delivery | The webhook that used to take money first takes **one free text** inside a row lock (`consumeDelivered`); only when none is left does it charge. One delivered message = one text, whatever its segment count. |
| Scope | Only destinations on the plan's allowed-country list draw on the allowance — the same rule credits follow. Anything else is charged from message one. |
| Safety | Any failure inside the allowance step falls towards **charging**, never towards free. |

**One-time grant to existing companies.** The SQL backfills every company whose
`free_sms` is NULL with this cycle's allowance from its plan (Ultimate 1,000, Professional
500, Starter 100, Basic 0). The plan promised it all along and they have been paying for
it; this is the honest default. If you would rather not, delete the `UPDATE` block from
`company-free-sms.sql` before applying — everything else still works and existing
companies simply start receiving texts at their next renewal.

Files: `dist/helpers/SmsAllowanceHelper.js` (new), `dist/helpers/CommonHelper.js`,
`dist/models/Company.js`, `dist/controllers/SmsController.js` (patch `patch_sms_allowance.py`);
source twins under `src/` plus `migrations/20260915140000-company-free-sms.js`.

## Proven before apply

Rehearsed on copies of the live compiled files scp'd from 104 on 15 Sep:
both patches apply, all five files pass `node --check`, a second run is a no-op.
`SmsAllowanceHelper` decision logic: 14 assertions (allowed/not-allowed country, none left,
never granted, MMS column, send-time gate, DB failure → charge).

## After apply — what to look at

1. Public: `apply.sh` step 6 prints how many rows the public list returns and whether
   any hidden row leaked. Expect 11 rows, `none`.
2. Signed in as a company on a **hidden** plan (any of the 45 on Ultimate): Billing › Plan
   still shows Ultimate; Change plan shows Ultimate as current and the 11 new plans as
   alternatives, and none of Basic / Starter / Professional.
3. Texts, from a test company on a plan with an allowance, to a US number:
   text 1 — wallet unchanged, `companies.free_sms` down by one on delivery;
   text N+1 — wallet charged as before. A text to a country not on the plan's list is
   charged from the first message.
4. `pm2 logs default-api` — no `plan-sms-allowance: could not consume` lines. One would
   mean a delivery was charged because the allowance step failed; read the reason.

## Fix 3 — the minute meter (REPORT mode)

Nothing counted a call minute. `companies.call_duration_used` was read by one screen and
written by nothing, so "unlimited", "2,000 pooled minutes" and "then $0.012 a minute" were
all labels. `usage-meter.py` is the counter — a small service beside the CDR ingest on
104, **deliberately not inside it** (the ingest is shared and fragile; a bug there stops
every tenant's call history).

What it does, every 60 seconds: read each tenant's new answered outbound calls from
`call_history`, price each one from the plan's own rate card (longest `dialprefix`
match, the card's billing blocks — the same rule the rest of the platform uses), sort
it into a bucket, split its minutes into covered-by-plan and chargeable, and write one
ledger row per call to `usage_meter` in the main database.

| Bucket | Rule |
|---|---|
| INTERNAL | extension, short code, conference: free |
| DOMESTIC | the plan's own countries (US, CA): covered by the seat's minutes — unlimited on most plans, a counted pool on the dialer |
| POOL | a **landline** in one of the plan's pooled countries (the 20, `plans.intl_pool_countries`): covered while the pool lasts (`intl_pool_minutes` × seats), then the rate |
| INTERNATIONAL | everything else: the destination's rate from the first second |
| CAMPAIGN | a dialer leg: minutes against the dialer's pool; the rate shown is the card's, for reference |
| UNRATED | no rate row matched: flagged, never guessed |

**Report mode means:** ledger only. No wallet, no counter, no screen changes. Charging is
a separate switch, thrown only after the ledger has been read against real calls for a
week. Any doubt in the code falls towards *not charging* and *flagging*.

Files: `usage-meter.py`, `usage-meter.sql` (pool columns on `plans` + the 20 countries on
Standard/Pro/Contact centre + the ledger), `usage-meter.service` / `.timer`,
`test_usage_meter.py` (41 assertions, no database needed).

Apply, in two steps so the numbers are read before anything runs on a timer:

```bash
bash /root/mycountrymobile-web/backend-patches/plans-billing/apply_meter.sh            # schema + install + ONE dry run
bash /root/mycountrymobile-web/backend-patches/plans-billing/apply_meter.sh --enable   # then start the 60-second timer
```

Read the ledger:

```sql
select klass, count(*) calls, sum(minutes) min, sum(covered_min) covered, sum(would_charge) would_charge
from usage_meter group by klass;
```

Open decisions the ledger will inform: whether the dialer's 2,000 minutes are per seat
pooled (`× licenses`, as coded) or per company; whether the 60-second billing blocks on
the card are what the carrier bills us in; and what to do with UNRATED rows.

## Fix 4 — the server enforces the plan (REPORT mode)

Plan gating lived only in the browser: 57 route guards there, none on the API. The role
guard on the API asks what the *caller's role* allows, never what the *company bought*.
`PlanEntitlementGuard` is the missing half. It runs inside the auth middleware — the one
place every authenticated request passes once the company is known — and asks: does this
company's plan include the module this route belongs to?

| Route prefix | Plan key |
|---|---|
| `/api/campaign` | `campaign.IS_SHOW` |
| `/api/ai`, `/api/v2/ai`, `/api/livekit` | `ai.IS_SHOW` |
| `/api/video`, `/api/video-meeting` | `video.IS_SHOW` |
| `/api/omni` | `omni_channel.IS_SHOW` |
| `/api/call-queue` | `phone_system_action.access.QUEUE` |
| `/api/crm`, `/api/zapier` | `integration.IS_SHOW` |
| `/api/fax` | `messages.access.FAX` |

`/api/calls` (the campaign router's second mount) is deliberately **not** listed yet — the
report will show whether ordinary calling uses it before it is tied to campaigns.

**Report mode** unless `.env` has `PLAN_ENFORCE=enforce`: one log line per request it would
have refused (`planGuard: report mode, would have refused {...}`), request allowed. Read a
week of them with `guard_report.sh` before enforcing. Three rules that hold in every mode:
only an explicit `false` in the map can ever refuse — an **absent key or a missing map is
allowed and logged** with its own reason, because the maps are uneven across older plans;
guests and AI-bot tokens are skipped; any failure inside the check allows the request.

It reads the company's own map (`companies.plan_features`, 61 of 67 companies have one and
all 61 agree with their plan), falling back to the plan's map (cached 60 s).

Files: `PlanEntitlementGuard.js` (new, → `dist/helpers/`), `patch_plan_guard.py`
(adds `plan_features` to the company attributes the auth loads, and the hook before
`next()`), `test_plan_guard.cjs` (25 assertions), `guard_report.sh`. Source twins:
`src/helpers/PlanEntitlementGuard.ts`, `src/middlewares/AuthMiddleware.ts`.

```bash
bash /root/mycountrymobile-web/backend-patches/plans-billing/apply_guard.sh   # report mode
bash /root/mycountrymobile-web/backend-patches/plans-billing/guard_report.sh  # a few minutes later, and daily
```

To enforce, later: add `PLAN_ENFORCE=enforce` to `.env`, `pm2 reload default-api --update-env`.

## Rollback

On 104, beside each patched file: `*.bak-plan-list-visibility-<stamp>` and
`*.bak-plan-sms-allowance-<stamp>`; restore, remove `dist/helpers/SmsAllowanceHelper.js`,
`pm2 reload default-api --update-env`. The two columns can stay (harmless, ignored) or
be dropped with `ALTER TABLE companies DROP COLUMN free_sms, DROP COLUMN free_mms`.

## addons/ — add-on purchase (staged 15 Sep)

Self-serve add-ons on top of the plan, on the seat-purchase rails. Install with
`bash addons/apply_addons.sh` (backs up app.js and PaymentController.js to
`dist.addons-bak-<stamp>/`, installs four files, applies two anchored patches, runs
`company-addons.sql`, reloads pm2). `bash addons/apply_addons.sh --check` only
syntax-checks. Tests: `node --test addons/test_company_addon.cjs` (set
`DIST104_PAYMENT=<copy of compiled PaymentController.js>` and `DIST104_CRON=<copy of
compiled CronController.js>` to also dry-run the two patches). The same install also
patches `CronController.js` so held add-ons renew with the plan (`AddonRenewal.js`).
After installing, re-run `bash apply_meter.sh` once so the meter on 104 picks up the
international add-on's pool minutes (the timer stays enabled). This takes real money
through Stripe once installed; the portal shows "Add" only when
`GET /api/company-addon/catalogue` answers.
