# Sales-lead capture on /get-started

Status: authored, NOT applied. See `patch_leads.py` and `apply-leads.sh` in
the parent directory - this directory is the payload they deploy.

When a visitor on the /get-started sign-up wizard verifies their email by
OTP, but has not yet finished creating a real account, their email (and
name/plan/path if already known) is now recorded as an "open" row in a new
`signup_leads` table, so sales can follow up if they abandon before signup
completes. Once they actually create the account (`signup` or
`signup-on-trial`, after the User/Company rows are committed and any Stripe
payment step has run), the matching lead is marked "converted" - kept, not
deleted, for funnel analytics - and is excluded from the admin list by
default.

No password, ever. `signup_leads` has no column that could hold one.

## New endpoints

Both sit behind `adminAuth` (the internal admin-console guard, the same one
`plansRoute` already uses), mounted at `/api/admin/leads`:

```
GET /api/admin/leads/list?status=open&page=1&limit=50
```
```json
{
  "success": true,
  "data": {
    "message": "Signup leads",
    "result": {
      "rows": [
        {
          "id": 41,
          "uuid": "b2b1c2e0-...-...",
          "email": "prospect@example.com",
          "first_name": null,
          "last_name": null,
          "plan_uuid": "",
          "path": null,
          "status": "open",
          "created_at": "2026-09-18T10:02:11.000Z",
          "updated_at": "2026-09-18T10:02:11.000Z",
          "converted_at": null
        }
      ],
      "total": 1,
      "page": 1,
      "limit": 50
    }
  }
}
```
`status` defaults to everything except `converted`. Pass `status=all` to see
every row including converted ones, or `status=converted` /
`status=contacted` / `status=lost` / `status=open` for one specific value.

```
PUT /api/admin/leads/status/:uuid
Body: { "status": "contacted" }
```
```json
{ "success": true, "data": { "message": "Lead updated", "result": { "...": "the updated row" } } }
```
`status` must be one of `open` / `contacted` / `converted` / `lost` - anything
else is a 400, not a silent no-op.

## The two hook points

1. **`AuthController.verifyOtp()`** - a single shared endpoint handles OTP
   verification for both login and sign-up; there is no `type`/`purpose`
   field on the request that tells them apart (confirmed against both the
   TypeScript source mirror and `verifyOtpValidation`'s Joi schema, which has
   no such field and rejects unknown keys). What the method already computes
   for its own purposes - whether the OTP's email resolves to an existing
   company on this website - is used instead: if it does **not**, this can
   only be the sign-up flow, because the login flow's own `sendOtp` refuses
   to send an OTP for an email with no existing company in the first place.
   The hook is a pure `if (normalizedWebsiteUuid && !resolvedCompanyUuid)
   { ... }` sibling added next to the method's existing
   `if (resolvedCompanyUuid) { ... }` block - no existing line is touched.

   The website is tested as well as the company on purpose. The line that
   computes `resolvedCompanyUuid` short-circuits to `null` *without looking
   anything up* when the website did not resolve, so guarding on
   `!resolvedCompanyUuid` alone would file an existing customer as a sales
   lead whenever org resolution hiccuped during an ordinary sign-in. Only a
   lookup that genuinely ran and genuinely found no company records a lead.
2. **`AuthController.signup()` and `signupOnTrial()`** - right before each
   method's own final success response, after `customerTxn.commit()` (the
   User/Company rows are real) and after the `if (payment) { ... }` block has
   already run (a declined card does not block the hook - the account is
   real either way; only a hard failure creating the Stripe customer itself,
   which returns an error before reaching this point, skips it).

Both hooks are fail-open twice over: `LeadsService.recordOpenLead()` /
`convertLead()` never throw (each is one big try/catch that logs and
returns), and the anchored insert at each call site wraps the `require()` and
the call in its own try/catch again, so even a bad deploy (e.g. a missing
file) cannot turn a real OTP verification or a real signup into a 500. This
was the explicit, non-negotiable constraint for this patch.

## What `verifyOtp` can and cannot capture

`verifyOtpValidation` only allows `email`, `otp`, `device_id`, `version` in
the request body (`schema.validate(req.body, { abortEarly: false })` with no
`allowUnknown`/`stripUnknown` - see `middlewares/validator.ts`). Sending a
`plan_uuid`, `name`, or `path` on `/verify-otp` would be rejected outright
with a 422 today. So **the "open" lead created at OTP-verify time only ever
has `email`** - `first_name`/`last_name`/`plan_uuid`/`path` are `null` (or,
for `plan_uuid`, `""` - see below) until the conversion hook backfills them
from `signup`/`signup-on-trial`'s request body, which does carry all of
those fields. If a visitor never completes signup, sales sees an
email-only lead, not a fully-named one. Widening `verifyOtpValidation` to
accept and pass through more fields from the wizard is a separate, larger
change to a hot, security-sensitive endpoint and was deliberately left out
of this patch.

## `plan_uuid` is written as `""`, never `NULL`

The model's `plan_uuid` column stays nullable, matching the requested schema.
But `LeadsService` never actually writes `NULL` to it - it always normalizes
a missing plan to `""`. This is because the `(email, plan_uuid)` unique
index would not otherwise dedupe repeat OTP verifications: MySQL treats
every `NULL` in a unique index as distinct from every other `NULL`, so two
`upsert`-style writes with `plan_uuid: null` would insert two rows, not
update one. `""` is a real, comparable value, so it does what a "no plan
yet" case needs. `LeadsController.list()`'s rows will show `plan_uuid: ""`
rather than `null` for such leads - callers should treat both the same way.

## Why conversion doesn't just re-run the same upsert

By the time `signup()`/`signupOnTrial()` run, `plan_uuid` is known, but the
lead row created at OTP-verify time was keyed on `(email, "")`. A literal
upsert on `(email, plan_uuid_now)` would miss that row and create a second
one that never gets marked open. `convertLead()` instead: (1) looks for the
exact `(email, plan_uuid)` row first, (2) falls back to the most recent
non-converted row for that email on **any** plan, and (3) if truly nothing
is on file (the OTP hook never ran, or failed), creates the row directly
already `converted` - so a completed signup is never lost from the funnel
count even if step 1 didn't happen.

## AdminMiddleware.js - not duplicated here

The task brief for this patch called for a local copy of `AdminMiddleware.js`
under `leads/middlewares/` if this repo did not already have one, since
`patch_leads.py` can only copy files that actually exist locally. That copy
turned out to be unnecessary: a read-only

```
ssh mcm-api-new "ls -la /var/www/prod/default-api/dist/middlewares/AdminMiddleware.js"
```

on 18 Sep 2026 confirmed the file is already live (`plansRoute` and every
other `adminRoute.use(...)` mount already depend on it). `leadsRoute.js`
just `require()`s it from its existing location, exactly like
`plansRoute.js` does - nothing new to ship for it.

## The migration will not run yet, as authored

`migrations/20260918000000-sync-signup-leads-table.js` follows this repo's
`syncModelByTable` convention, matching the ~50 other `sync-*-table`
migrations already recorded as applied in this host's `SequelizeMeta` table.
But as of 18 Sep 2026, `scripts/migrations/syncModelByTable.js` does **not**
exist anywhere on `mcm-api-new` (confirmed by a read-only `find` across
`/var/www`, `/root`, `/opt`, `/home`) - it was evidently only present in
whatever full source checkout originally ran those ~50 migrations, and was
never carried into this `dist`-plus-patches deployment. Running
`npx sequelize-cli db:migrate` today would fail on this migration with a
module-not-found error, the same problem the (also never-applied)
`20260902000000-sync-company-security-audit-log-table.js` migration in this
same directory would hit.

This is why `LeadsService.ensureTable()` creates `signup_leads` itself with
`CREATE TABLE IF NOT EXISTS` on first use - the same escape hatch
`AuditLogService.js` already relies on for `company_audit_logs` (see that
file's own header comment). The feature works with or without the migration
ever running; the migration file is kept for whenever a real rebuild, from a
tree that still has `syncModelByTable`, happens anyway.

## Files

- `models/SignupLead.js` - the Sequelize model. `id` BIGINT UNSIGNED PK,
  `uuid` unique, `email` required, `first_name`/`last_name`/`plan_uuid`/`path`
  nullable, `status` (default `open`), `created_at`/`updated_at`/
  `converted_at`. Compound unique index on `(email, plan_uuid)`.
- `services/LeadsService.js` - `ensureTable()`, `recordOpenLead()` (the
  OTP-verify hook's entry point), `convertLead()` (the signup hooks' entry
  point), `list()`, `updateStatus()`. `recordOpenLead`/`convertLead` never
  throw.
- `controllers/Admin/LeadsController.js` - `list(req, res)`,
  `updateStatus(req, res)`. Same `sendSuccess`/`sendError` envelope as every
  other controller extending `BaseController`.
- `routers/Admin/leadsRoute.js` - `GET /list`, `PUT /status/:uuid`, both
  behind `AdminMiddleware`.

## Rollback

```
bash backend-patches/default-api/rollback-leads.sh
```
Restores `routers/Admin/index.js` and `controllers/AuthController.js` from
`patch_leads.py`'s own `.bak-leads-<stamp>` files (the newest one for each),
removes the 4 files this patch added (or restores their own backup if one of
them happened to already exist), and reloads pm2. The `signup_leads` table
itself is left in place - rollback removes the code, not the data.

## Open questions for review

1. Should `verifyOtpValidation` eventually accept `plan_uuid`/`name`/`path`
   so the "open" lead is fully populated from the moment of OTP verify,
   instead of only from conversion? That is a change to the request contract
   of a hot, security-relevant endpoint and was intentionally left out here.
2. The "no `type` field, infer sign-up from an unresolved company" approach
   is correct given today's `sendOtp`/`sendOtpOnSignUp` split (login OTPs can
   only be requested for an email with an existing company), but it is an
   inference, not an explicit signal. If a future change ever lets `sendOtp`
   issue a login OTP for an email that does not yet resolve to a company (it
   does not today), this hook would misfire as a lead-capture on a real login
   attempt. Worth a comment/guard if that endpoint ever changes.
3. `plan_uuid: ""` vs `null` (see above) is a deliberate choice to make the
   unique index usable, but it is a slightly unusual convention worth a
   reviewer's explicit sign-off before this ships.
