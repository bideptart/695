# Deployed-only code, with no source in any repository

**This is a backup, not a patch. Nothing here is meant to be applied.**

> Two lanes rescued into this directory and neither rescued the same live file,
> so the contents are the union of both and no byte comparison was needed. The
> C4/C13 rescue is described first; the API-guard-truth rescue of
> `AuthController.js` is the last section. The two manifests are kept apart on
> purpose: `MANIFEST.md` covers the fifteen files below, and
> `MANIFEST-api-guard-truth.md` covers the guard-truth set.

Fifteen files that customers depend on every day exist **only as the deployed
artefact on 181**. If that machine were lost, or if somebody overwrote one of
these files, there is no repository anywhere that could produce it again. This
directory is the first copy of them held under version control.

`MANIFEST.md` lists every file with the md5, mtime and byte count it had on 181
when it was taken, so any future copy can be checked against the real thing.

## Three cases, and each one is worse than the last

**`default-api-dist/` — compiled JavaScript, no TypeScript source.**
`policyRegistry.js`, `SitePolicyService.js`, `sitePolicyEvent.js`,
`SettingsHierarchyService.js` and `SitePolicyController.js` are the whole
office-policy feature. **None of their `.ts` sources is tracked in
`/home/ucaas/UCAAS/mcm-repos/default-api`** — not in its working tree, not
anywhere in its git history. VERIFIED: `git ls-files | grep -iE
'policyRegistry|SitePolicy|sitePolicyEvent|SettingsHierarchy'` returns nothing,
while the same command finds `src/helpers/companyRuleFlags.ts` and
`src/routers/siteRoute.ts`, which is the positive control proving the search
works. A partial source copy exists at
`backend-patches/central-office-policy/default-api/src/services/` — shipped into
*this* repo by an earlier lane — but it is a patch artefact, it covers only two
of the five files, and nothing builds from it.

**`fs-xml-api/` — the Python call router, and there is no source repo at all.**
`/opt/fs-xml-api-1.2.5/dialplan_service.py` is 6,755 lines and decides how every
inbound call on the platform is routed. `mcm-repos/fs-xml-api` is the **dead Go
repository** — a completely different program that is not what `ExecStart` runs
(`/usr/bin/python3 /opt/fs-xml-api-1.2.5/dialplan_service.py`). The only other
Python copy on 215 is a stale sync stage at
`/home/ucaas/UCAAS/.sync-stage-181/router/dialplan_service.py`, md5
`5a6c7e4f06c8ca4e15aa78b8a3423925`, 284,184 bytes, 19 Sep — **17,437 bytes
smaller and a day older than the file that is running.** It is not a source of
truth and must not be treated as one.

This is section 6 §10.9 ("the guard code production depends on is not
committed") at a much larger scale than that entry describes.

## What this directory is NOT

- It is **not** a source repository. Committing compiled JavaScript does not
  give anyone the TypeScript back.
- It is **not** deployable. Nobody should copy these files onto 181; they came
  *from* 181 and putting them back would be a no-op at best.
- It **does not** replace asking the owner's developer where the real source is.
  That question is the actual fix, and it should be asked before anyone tries to
  rebuild `default-api` or the router from source. Every `backend-patches/`
  package in this repo that edits a dist file exists because of this problem.

## Why these fifteen

They are the files the C4 and C13 work reads or patches, plus every module
`dialplan_service.py` imports at startup — because rescuing the router without
the modules it imports would rescue something that cannot run.

## Re-verifying a rescued file against the live one

```
ssh mcm-api-new 'md5sum /opt/fs-xml-api-1.2.5/dialplan_service.py'
md5sum fs-xml-api/dialplan_service.py
```

If the two differ, the live file has changed since 21 September and every patch
package in `backend-patches/switch/` that anchors on it must be re-checked with
its `--check` mode before it is applied.

---

# The API-guard-truth rescue: a security gate that exists ONLY in the compiled bytes on 181

**Read-only copy. Nothing here is applied, and nothing here is the source of truth
for a build.** This directory exists because a control that protects customers
today lives in a file nobody can rebuild from.

| | |
|---|---|
| Host | **104.194.8.181** (`ssh mcm-api-new`) |
| Live path | `/var/www/prod/default-api/dist/controllers/AuthController.js` |
| Copied | 21 September 2026 |
| **md5** | **`52f2989ae5e68be2928e9f9cf4ca008e`** — read on 181 before the copy, and re-read on the copy after it. Identical. |
| Size | 264,074 bytes · 4,288 lines |
| File mtime on 181 | 2026-09-19 08:58:32 UTC |
| default-api process | pm2 id 23, pid 3205044, started **2026-09-20 07:46:18 UTC** |

The file is **older than the process**, so these bytes are the ones running.

## What is in it that is nowhere else

A block marked `/*MCM_LOGOUT_PRIVILEGE_GATE_V1*/` inside `logout()`. It refuses a
sign-out aimed at somebody other than the caller unless the caller's **resolved**
system role is `ADMIN`, or their `req.auth.role` is the literal `GLOBAL`; and, for
a non-GLOBAL caller, unless the target is in the same company.

**The canonical source has none of it.** In
`/home/ucaas/UCAAS/mcm-repos/default-api`, `logout()` reads
`String(user_uuid ?? authUser?.uuid ?? "")` and never compares the two.

### Why that is worth a directory of its own

**The next `npm run build` of default-api would delete a live security control**
and nobody would see it go. There would be no failing test, no diff to review, no
marker to grep for — the built file would simply stop refusing, and any signed-in
person could again end a colleague's sessions on every device they own.

This is the same failure mode section 10.9 of the developer spec describes, and
the same one that lost a guard on 31 August.

## What was done about it

The gate is now written **in the canonical source**, on branch
`security/c1-c2-c3-role-scope-20260921` of `mcm-repos/default-api`
(`src/controllers/AuthController.ts`), delivered as
`backend-patches/c1-role-model/default-api/c1-c2-c3.bundle`.

The source version is deliberately **stricter**, not merely equal:

| Case | Live gate today | The source version |
|---|---|---|
| target is yourself | allowed | allowed |
| no target named | allowed (falls back to you) | allowed (falls back to you) |
| target is a colleague, caller is an ordinary user | **403** | **403** |
| target is a colleague, caller is a company ADMIN | **200 — allowed** | **403** |
| target is a colleague, caller is GLOBAL | **200 — allowed** | **403** |
| target is in another company | 403 | 403 |
| an admin genuinely needs to sign somebody out | no other route used | `POST /api/person/sign-out/:uuid` — admin-only, **admin-scope checked**, and **audited** |

So on this route the source refuses strictly more than the live gate does, and the
legitimate admin case moves to a route that records who did it. That is a
superset, and `tests/logout-gate-superset-test.cjs` proves it by running **both**
decisions over the same cases rather than by reading them.

## Rules for this copy

- It is **evidence**, not a build input. Never compile it, never copy it back.
- If the live file changes, take a new copy with a new md5 rather than editing
  this one.
- It is safe to read: it is compiled JavaScript with no credentials in it. It was
  checked for the obvious ones before being committed (`grep -ciE
  'password|secret|api_key'` finds only parameter names, not values).
