# CA-Q33 fix — signup seeds the new admin's `settings` column

**Status: TESTED (syntax + standalone logic, 9/9). NOT APPLIED. NOT AUTHORIZED.** Built
28 Sep 2026 against the live `/var/www/prod/default-api/dist/controllers/AuthController.js`
(md5 `39501334bec15b1592356b11a700c1d8`, 4,356 lines, read over ssh, read-only). Nothing
on the host was written or restarted. Branch only, per the owner's ruling. The owner
decides whether and when to apply.

## The defect and the fix

`docs/audits/LIVE-PRODUCT-BASELINE-2026-09-28.md`, board CA-Q33: none of the three
self-signup paths in `AuthController.js` (standard signup, signup-v2, an OIDC/quick-signup
path) ever seeds the new ADMIN user's `settings` column — confirmed live, 15 of 73
companies affected.

The fix calls the SAME shared helper `UserController.addMember` already uses
(`CommonHelper.generateDefaultGeneralSetting`), a considered choice, not a shortcut: it
makes signup consistent with every other user-creation path rather than inventing a
parallel seeding shape, and it means the still-open C5 decision to remove the `recording`
section from that shared helper's stamp (docs/DESIGN-C5-THREE-INSTRUCTIONS-2026-09-24.md
§9/§12) benefits every signup created after that fix lands, automatically, with no second
patch here. This patch does not make the recording-stamp problem (CA-Q26) any worse than
every other creation path already makes it — it only stops leaving `settings` NULL.

None of the three sites generates the user's uuid before `create()` today (the model
default supplies one after the row exists). A fourth path in the same file,
`samlJitProvision`, already generates one explicitly (`require("uuid").v4()`) for exactly
this reason — this patch reuses that same proven pattern, generating the uuid once and
passing the identical value into both `generateDefaultGeneralSetting` and the `uuid`
field of `create()`.

## The three sites

Two of the three (`:1334` standard signup, `:1728` signup-v2) are **byte-identical** in
their `User.create()` block — the same 812-character text, confirmed by exact count. The
same edit is applied to both, sequentially (each `.replace(old,new,1)` consumes the first
remaining occurrence; the patcher checks the anchor occurs **exactly twice** before doing
this, refusing otherwise — never a silent guess at which occurrence is which). The third
(`:3150`) has different variable names (`name.split(" ")[0]` etc., no transaction
wrapper) and its own, separately-anchored edit.

**Not touched:** `samlJitProvision` (a fourth signup path in the same file) is thinner
still — no `phone`, role forced to `AGENT` — and is not one of the three CA-Q33 named;
left alone rather than silently expanding scope.

## Proof

Patcher (scratch copy of the live bytes): dry-run WOULD EDIT (2 shared + 1 unique) →
apply `39501334` → **`89338513`** (`node --check` passes, 3 markers present, confirming
both shared sites AND the unique site all got the insertion) → re-apply ALREADY APPLIED,
same md5 → rollback byte-exact `39501334` → foreign hand-edit refused with the md5 to
`--accept-md5` → accepted → byte-exact.

`tests/signup-settings.test.js` — **9/9**: proves the NEW logic this patch introduces
(uuid generated once and used consistently in both the settings call and the create()
row; fullName built correctly for both the shared-sites shape and the site-3 `name`-based
shape; `countryInfo` is `null` at all three sites, since none of them does a country
lookup — confirmed by absence of any `Country_1`/`findCountryInfo` reference anywhere in
`AuthController.js`). `CommonHelper.generateDefaultGeneralSetting` itself is **stubbed**,
not executed — its real file requires ~13 relative modules (Sequelize models, two
internal API services) plus `moment-timezone`/`google-libphonenumber`/`sequelize`/
`sms-length`, none installed in this sandbox; not attempted, said plainly rather than
claimed. What is proven is the calling code's own new risk (uuid consistency, arg order,
yield sequencing); the shared helper's own behaviour is unmodified by this patch and
already runs in production today via `UserController.addMember`.

## Deploy shape (whoever is authorized)

`python3 patch_signup_seed_settings.py /var/www/prod/default-api/dist` (dry-run) →
`--apply` → `pm2 restart default-api` → one real signup through each of the three paths
must produce a user row with a populated `settings` column (`SELECT settings FROM
mycountrymobile_db.users WHERE uuid=…` not NULL) and a company whose
`company_settings` table gets created on first company-settings-screen visit, same as
every working company today. Rollback: `--rollback --apply`, restart.

## What a backfill of the 15 existing NULL-settings companies would take — NOT built, NOT applied

A backfill is a **data write** on real (if dormant) rows and is the owner's call, so this
is an estimate only, based on a read-only check of the 15 rows:

- **All 15 admin accounts have `last_login_at = NULL` — nobody has ever logged into any
  of them.** So a backfill changes no session's live state; the risk is purely "does the
  written value make sense", not "does it disrupt someone using the account right now".
- 13 of the 15 are internal test/QA signups (`QA Trial …`, `Signup v2 test …`,
  `F2 Token …`, `guerrillamailblock.com` throwaway addresses) — low stakes either way.
- 2 are real: `sushil` (id 82, `is_trial=Y plan_status=ACTIVE email_verified=1
  payment_verified=1` — a genuine verified/paying account with nobody having logged in
  since signup) and `Smart Education System` (id 85, the newest company on the platform,
  `email_verified=1 payment_verified=0`).
- **Shape of a backfill, if the owner authorizes one:** for each of the 15 rows, compute
  `CommonHelper.generateDefaultGeneralSetting(null, "<first> <last>", <existing uuid>,
  <existing extension>)` and `UPDATE users SET settings=? WHERE uuid=?`, guarded by
  `WHERE settings IS NULL` (idempotent, refuses to overwrite anything that's since been
  set some other way) and run inside a transaction per row with a before/after count
  check (15 rows changed, not more, not fewer). Two of the two tenant DBs that never got
  a `company_settings` table (`sushil`, `Smart Education System`) would still need their
  first company-settings-screen visit (or an equivalent lazy-create trigger) to get one —
  the backfill only fixes the user row, not the tenant table, which self-creates on first
  real use exactly as it does for every working company.
- **Not built.** This is a shape, not a script; the owner decides whether it's worth
  doing given the platform is staging with no real customers today.
