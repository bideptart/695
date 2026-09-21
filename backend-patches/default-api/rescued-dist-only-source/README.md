# Rescued: a security gate that exists ONLY in the compiled bytes on 181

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
