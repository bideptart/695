# tenant-api — supervision policy save guard (CA-B6b)

**Status: TESTED. Not CONFIRMED, not DEPLOYED.** Nothing here has been
applied, installed, restarted or reloaded on any host. Evidence came from
**181** (`ssh mcm-api-new`, 104.194.8.181), read-only, on 24 September 2026.

## Why it exists

`docs/audits/AUDIT-CA-B6-SUPERVISION-POLICY-2026-09-24.md` items (d) and (h):

- **(d)** `CompanySettingsController.save` (`POST
  /api/tenant/user/company-settings/save`) validates only that `section`
  matches `^[a-z][a-z0-9_]{1,63}$` and that `settings` is an object/array.
  `CompanySettingsRepository.save` (`dist/repositories/
  CompanySettingsRepository.js:265`, the ONLY caller-site of `.save` in the
  service — confirmed by `grep -rl CompanySettingsRepository
  /var/www/prod/tenant-api/dist`) re-validates the same two shape checks and
  nothing else. A hand-built request — `{section:"barge_announce",
  settings:{value:"silent", apply:true, locked:false}}` — **would persist
  today**, from an authenticated admin session, even though the field is
  shipped `status:'none'` (not enforced anywhere) and the screen's own client
  gate (`supervisionFieldSaveGate` in
  `src/lib/supervision-recording-policy.ts`) refuses to send it.
- **(h)** No swagger/OpenAPI file exists anywhere under
  `/var/www/prod/tenant-api` (confirmed by directory listing, 24 Sep 2026).
  The only place an outside integrator would find the "some sections are not
  honoured" rule was two files inside this frontend repo — neither reachable
  from the live controller.

This package closes both: a **server-side** refusal, and a comment at the
validation site itself.

## What is in here

| Path | What it is |
|---|---|
| `install/helpers/supervisionPolicyEnforcement.js` | tenant-api's own copy of the enforcement table |
| `patch_supervision_policy_save_guard.py` | the dist patcher |
| `tests/fixtures/pristine/controllers/CompanySettingsController.js` | the live file, byte-identical to 181 today (md5 `cfaa558e6bff3ea943f2a7da9a59eea0`) |
| `tests/fixtures/stubs/*` | minimal stand-ins for the controller's other dependencies (`BaseController`, `ApiErrors`, `ResponseModel`, `CompanySettingsRepository`), so the REAL controller can be driven with a mock request/response without a database. `helpers/companySettingsSections.js` is not a stub — it is the real file, read off 181 the same session, pure logic with no DB. |
| `tests/supervision-policy-save-guard.test.cjs` | drives the REAL patched controller, both before (CONTROL) and after |

## Why a separate file from default-api's registry

default-api and tenant-api are two services on two different dist trees
(`/var/www/prod/default-api`, `/var/www/prod/tenant-api`) with no shared
`node_modules` or module path between them — there is nothing for either to
`require()` across. So this is a **second, mirrored** copy of the same six
rows, not a shared module. `tests/supervision-policy-defaults-mirror-test.cjs`
(repo root `tests/`) is the guarantee: it requires both files directly and
asserts every field's `enforcement` status is identical between them, and
identical to the frontend's own `FIELD_ENFORCEMENT` — a divergence fails
that test, not a customer's save.

## The edit

In `CompanySettingsController.save()`, right after the existing section-name
shape check and before anything else runs:

```js
if (ENFORCEMENT_BY_FIELD[section] === "none") {
    throw new CompanySettingsError(
        `"${section}" is not enforced yet and cannot be saved.`, 400, undefined,
        { code: "not-enforced", field: section });
}
```

The response shape (via the controller's existing `fail()` handler) is
`{success:false, error:{message, detail:{code:"not-enforced", field}}}` —
`error.detail` is the same field the controller already uses for a version
conflict's `error.current`, so this is not a new response convention.

A section whose status is `"live"` (`recording`, today) or a section this
table does not name at all (`operational_hours`, `company_security`, every
existing screen) is **completely unaffected** — this is a refusal added,
never a permission granted, and every existing save path keeps working
exactly as it does today.

**The controller comment above the check, and this README, ARE the API
surface documentation for this rule** (audit item (h)) — this service ships
no swagger/OpenAPI file at all, confirmed by directory listing on 181, so
there is nowhere else to put a "some sections are not enforced" note that an
integrator reading the actual endpoint would ever see.

## Order

No dependency on the other two CA-B6b packages — `CompanySettingsController.js`
is a standalone file, not touched by any other lane's patcher (confirmed:
`grep -rl CompanySettingsController /var/www/prod/tenant-api/dist` finds only
this file and its own repository). Can be applied independently.

```
python3 patch_supervision_policy_save_guard.py /var/www/prod/tenant-api/dist            # read only
python3 patch_supervision_policy_save_guard.py /var/www/prod/tenant-api/dist --apply
python3 patch_supervision_policy_save_guard.py /var/www/prod/tenant-api/dist --rollback            # report
python3 patch_supervision_policy_save_guard.py /var/www/prod/tenant-api/dist --rollback --apply    # restore
```

## Switches

**None needed.** The save guard only refuses a section whose own registry
status is `"none"` — by definition, nothing on a call reads that field yet,
so there is no live behaviour to protect with a report-first switch and no
wrong direction a report mode would need to catch. The refusal is the same
shape whether it ships in report mode or not, because there is no report
mode: an unenforced field either persists (today, the bug) or it does not
(after this patch, the fix). The moment a field's status flips to `"live"`
(the same one-line change CA-B6's own registry comment describes), this
guard stops refusing it automatically — no second change needed here.

## The honest limit

This closes the **server-side** gap for the five CA-B6 fields specifically.
It does **not** add a general per-section schema to `company-settings/save`:
any section name this table does not know about (the vast majority of the
service's sections) is still accepted with no field-level validation at all,
exactly as the audit described — "the entire section-name space is free-form
JSON." That is unchanged by design; CA-B6b's brief is the five named fields,
not a general schema engine for this endpoint.

## Tests

`node tests/supervision-policy-save-guard.test.cjs` — 19 checks: a CONTROL
proving the pristine (unpatched) controller lets `barge_announce` save
through to the repository (the exact gap item (d) found), all five CA-B6
fields refused 400 with `{code:"not-enforced", field}`, `recording` (a
`"live"` field) and an unknown section (`operational_hours`) both saving
exactly as today, a non-admin still refused 403 (unaffected by this patch),
idempotent re-apply, and a byte-exact rollback.

## 26 Sep 2026 — re-cut for 104.131.68.96, NOT AUTHORIZED

`patch_supervision_policy_save_guard.recut-104131-20260926.py` is this patcher re-pinned to the new
host's `CompanySettingsController.js` (`1b993259` → `5dcfd456`, helper `c9d58047`); the original above
keeps its `cfaa558e` pin for the 181 file. Diff between the two bases: 69 lines, all the
desk-phone `admin_password` redaction plus one require path, none inside `save()`; the anchor still
occurs once. The re-cut **refuses (exit 3) unless CA-B6b step 1's marker
`MCM_SUPERVISION_POLICY_DEFAULTS_V1` is present in `/var/www/prod/default-api/dist/services/settingsResolver.js`**
— i.e. until the CA-C5 resolver (item 3 of the 26 Sep restoration order) and step 1 are on the host —
so a patcher that fits the new md5 still cannot run ahead of its predecessors. Proven on a scratch
copy only: predecessor absent → refused; present without marker → refused; with marker → dry-run,
apply to `5dcfd456` (parses), re-apply idempotent, rollback byte-exact to `1b993259`. Applied nowhere.
