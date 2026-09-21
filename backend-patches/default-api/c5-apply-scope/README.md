# C5 — the endpoint behind "who does this apply to?"

**Status: TESTED. Not CONFIRMED, not DEPLOYED.** Nothing here has been applied,
installed, restarted or reloaded on any host. Evidence came from **181**
(`ssh mcm-api-new`, 104.194.8.181), read-only, on 21 September 2026, or from
**215** (this machine).

## Why it exists

§5 of the handover pack describes a three-way chooser — everyone · only those
who never chose · only new people — and says *"We already do this and the owner
has confirmed it is correct. Do not change it."*

The independent audit (`audit/c5-20260921`) checked. That sentence is true of
neither the running product nor `main`:

* the live company-rules chunk on `unified.mycountrymobile.com` offers one
  switch per rule and the sentence *"Saving here does not rewrite phones that
  are already set up"*. Searching it for the other two answers returns **0**,
  against a control that finds the form's other strings;
* `src/lib/company-apply-push.ts` exists in one commit, `a5d8440d`, on two lane
  branches, is **absent from `origin/main`**, and lane H's own report calls it
  *"new, UNWIRED — imported by no screen"*.

So the chooser is built for the first time. The browser half is
`src/lib/company-apply-scope.ts` and `src/components/mcm/apply-scope-dialog.tsx`;
this is the server half.

## The three answers, and which of them need a server at all

| Answer | What it means | Writes? |
|---|---|---|
| Only people who never chose *(the default)* | the cascade already does this — a company default reaches anybody with no value of their own | **no** |
| Everyone | people who chose their own setting are moved onto this one | yes |
| Only new people | everybody here today is pinned to what they have now, so the new default reaches nobody who already exists | yes |

The middle answer needs no endpoint, and this endpoint says so rather than
inventing work. That is also why the browser feature-detects: until this is
deployed, the dialog offers **only** the middle answer and explains what will
happen instead of showing two buttons that would do nothing.

## Four properties, and how each is achieved

| | How |
|---|---|
| **Transactional** | every person in one run is inside one sequelize transaction. A failure half way leaves nobody changed |
| **Idempotent** | by CONTENT, not by a ledger: a person who already holds what the run would write is counted `unchanged`. A ledger would need a new table, and **a migration on the live database is not something this package is allowed to want** |
| **Never touches what it must not** | the fields are re-decided HERE, from the company's and the office's own records, not taken from the browser. Dropped: anything the feature table does not govern (international dialling has no `settings` home on the server side at all), and any person a lock at a level OTHER than the one running this holds |
| **Audited** | one entry per run, with the answer, the level, the rules, the run id, the three counts and the people. Written after the commit, so it records what happened rather than what was attempted |

A **dry run** writes nothing and returns the same counts, so the number an admin
approves is produced by the same code that does the work.

## What is in here

| Path | What it is |
|---|---|
| `src/controllers/CompanyApplyScopeController.js` | the controller the patcher installs — `tsc` output of the source twin |
| `patch_c5_apply_scope.py` | the dist patcher |
| `live/companySelfRoute.live.js` | the deployed router, md5 `2a2fee1fdacf2898bbbe708ed4006ed2`, 18 lines |
| `tests/apply-scope.test.cjs` | the real controller, patched by the real patcher, driven as Express drives it |

The source twin is `src/controllers/CompanyApplyScopeController.ts` in the
default-api commit exported as
`../c5-settings-resolver/c5-settings-resolver.{bundle,patch}`.

## A warning for whoever rebuilds default-api

The source twin **does not typecheck in the default-api repository today**:
`SitePolicyService` and `AuditLogService` exist in `dist/` and not in `src/`.
The source tree has drifted behind the running service. The compiled file in
this package was produced from that source with the repository's own tsconfig
flags (`--module commonjs --target es6 --esModuleInterop`) and passes
`node --check`; it is installed by the patcher, not by a rebuild. **That drift
is a finding in its own right and is not C5's to fix.**

## Order

`dist/services/settingsResolver.js` must be installed first. This patcher checks
for it and refuses without it — and the test proves the refusal, on a tree with
no resolver, leaves the router untouched.

```
python3 ../c5-settings-resolver/patch_c5_settings_resolver.py --root /var/www/prod/default-api --apply
python3 patch_c5_apply_scope.py --root /var/www/prod/default-api            # read only
python3 patch_c5_apply_scope.py --root /var/www/prod/default-api --apply
python3 patch_c5_apply_scope.py --root /var/www/prod/default-api --rollback
```

## The tests, and their controls

`tests/apply-scope.test.cjs` — **24 passed, 0 failed**.

| Property | The case | The control beside it |
|---|---|---|
| transactional | a write fails half way → 500, rollback, nobody written | a clean run commits |
| idempotent | the second run of the same plan writes nothing and reports `already_run` | the first run writes 2 |
| safe | `international_calling` is dropped from the field list | `recording` is not, and does write |
| safe | a person an office lock holds is skipped | with no office lock the same person is written |
| safe | an office whose rules cannot be read is left alone | a company whose rules cannot be read stops the whole run, 503 |
| safe | a uuid from another company is not found | — |
| audited | one entry, with the counts, the run id and the people | a dry run records none |
| dry run | returns the counts and writes nothing | its count equals the real run's count |

Plus: the patcher mounts the route behind `RequireAdminRole`, and refuses
entirely when the resolver it depends on is not installed.

**A patch on disk is not a patch in the running process.** Applying this changes
nothing until default-api is restarted, and that is a separate step that needs
the owner's approval.
