# Branch handover register — FROZEN 20 September 2026

**Frozen so one stable version can be audited.** Nothing below is CONFIRMED except
where stated. Deployment is paused. `integration/all-lanes-20260920` **must not be
merged** — it combines only part of the programme and can hide branch dependencies
and conflicts. Individual branches are reviewed first, then a new reviewed
integration branch is built.

---

## 1. The three security fixes — front of the review queue

**A correction that matters for review.** A branch diff against `main` is NOT the
fix. These branches were cut from points that already carried other work, so
`git diff main..branch` returns **7,040 / 25,162 / 17,186** insertions. The
reviewable unit is the **single commit** named below.

### S-1 · Unauthenticated tenant-information endpoint

**Fix commit `f01817c`** on `security/lane-c-people-access-20260920`.
(`ae29c53` is the branch tip and contains only board rows.)

`POST /api/user/info/via/email` has no auth middleware. One email address returns
that company's `db_name`, payment status, plan, postal address and seat count,
from the open internet. It pairs with `tenant-api`, which authenticates nobody and
needs only a `db_name`.

| Files in `f01817c` | |
|---|---|
| `backend-patches/default-api/patch_people_access_holes.py` | 293 |
| `backend-patches/default-api/tests/verify-people-access-holes.sh` | 142 |
| `src/lib/custom-role-ceiling.ts` | 220 |
| `tests/custom-role-ceiling-test.cjs` + `.build.cjs` | 338 |
| `scripts/test-core-regressions.mjs` | 6 |
| `docs/SHEET-LANE-C-ACCESS-2026-09-20.md` | 777 |

```
npm run test:core                                     # includes custom-role-ceiling, 50 assertions
python3 backend-patches/default-api/patch_people_access_holes.py   # --check is the DEFAULT, writes nothing
bash backend-patches/default-api/tests/verify-people-access-holes.sh
```

Evidence: **422** from inside the handler with no token, against `user/list` →
**401** and an invented route → **404**. Safe to close, measured: **0** frontend
callers (control `user/list` → 3+ files); **2** request-log hits in 8 days
(control **201,248**).

**Dependencies: none.** Reviewable standalone.

### S-2 · Cross-tenant CRM overwrite

**Fix commit `a5d8440`** on `build/lane-h-apply-and-crm-20260920` — branch tip and
fix are the same commit.

CRM **reads** are already private. The **write** matches on `_id` and `type`
alone, so any signed-in caller holding an integration id can overwrite it **in any
company**. The frontend hands that id back to the browser. **This one crosses
tenants.**

| Files in `a5d8440` | |
|---|---|
| `backend-patches/crm-integration-api/patch_crm_owner_scope.py` | 228 |
| `backend-patches/crm-integration-api/rollback-crm-owner-scope.sh` | 118 |
| `backend-patches/crm-integration-api/CRMRepository.settings-owner-scope.patch` | 90 (source twin) |
| `backend-patches/crm-integration-api/tests/verify-crm-owner-scope.sh` | 114 |
| `backend-patches/crm-integration-api/tests/show-settings-filter.cjs` | 65 |
| `src/lib/settings-lock.ts` + tests | 1,318 |
| `src/lib/company-apply-push.ts` + tests | 2,077 |
| `src/lib/company-policy.ts`, `src/components/common-settings/index.tsx` | 140 |

```
npm run test:core                      # settings-lock + company-apply-push, 188 new assertions
python3 backend-patches/crm-integration-api/patch_crm_owner_scope.py   # --check default
bash backend-patches/crm-integration-api/tests/verify-crm-owner-scope.sh
```

**Note for the reviewer:** this commit carries two unrelated things besides the
CRM fix — the settings **read-only lock**, and `company-apply-push.ts`, the
overwrite planner that is **unwired, unmerged and undeployed** with its switch
defaulting to `keep`. The CRM fix is `patch_crm_owner_scope.py` and its tests
only. The planner should be read as deliberately inert, not as shipped behaviour.

Proven on a byte-identical copy of the live bundle: `--check` default → apply →
second apply **ALREADY APPLIED, md5 unchanged** → rollback **byte-identical**.
The first apply **refused to write** because `node --check` rejects a temp file
without a `.js` name — the safety net working, documented in the script.

**Dependencies: none for the CRM fix.** Does not touch `isConnected`, so it does
not conflict with `claude/sheet-lane-e-channels-20260920`.

### S-3 · Live-call monitoring authorization

**Fix commit `2a5a7e4`** on `security/lane-l-roles-contact-center-20260920`.

Listen, whisper, barge and hang-up on a colleague's live call have **no
server-side role check anywhere on the path**. It is not an HTTP route — browser →
socket event `call-monitor` → NATS `callcenter.monitor` → esl-manager — which is
why every route-by-route audit missed it.

| Files in `2a5a7e4` | |
|---|---|
| `src/lib/contact-center-roles.ts` | 886 |
| `tests/contact-center-roles-test.cjs` | 713 (458 assertions) |
| `tests/contact-center-live-fixture.json` | 121 (verbatim live trees from 181) |
| `backend-patches/contact-center-authz/tests/verify-contact-centre-authz.sh` | 176 (**unfired**) |
| `scripts/test-core-regressions.mjs` | 6 |
| `docs/LANE-L-ROLES-CONTACT-CENTER-2026-09-20.md` | 542 |

```
npm run test:core          # contact-center-roles, 458 assertions, all nine categories
# verify-contact-centre-authz.sh is deliberately UNFIRED - monitoring, queue deletion
# and time-off approval are excluded by explicit skips that state why
```

Evidence in `socket-api/dist/src/index.js`: `SUPERVISOR`, `ADMIN`, `MANAGER`,
`AGENT`, `permission`, `RequirePermission` **all 0**; positive controls in the same
file `ensureVerifiedUser` 1, `call-monitor` 2; negative control 0. And the
permission tree **grants** it — AGENT holds `barge`, `hangup`, `listen`, `wishper`
over `ALL_CALLS`. **Within a company, not across** — both services verify tenant.

**NOT PROVED BEHAVIOURALLY.** Firing it joins a real call on a real handset. This
is code-proved with controls, which is weaker than the 403/302 pair used
elsewhere. It needs two test handsets on an approved disposable tenant.

**DEPENDENCY: `2a5a7e4` stacks on Lane G** (`438fa93`, `8fce287`, `0ef1695`,
`70d7483`) **and Lane C** (`ae29c53`, `f01817c`). It cannot be reviewed in
isolation from Lane G's role model, and Lane G's contact-centre comments in
`role-model.ts` are **known stale** after this lane's correction. That correction
belongs in one commit updating comments, migration and tests together.

**Review order: S-1, then S-2, then S-3.**

---

## 2. "Safe for independent review" is NOT "safe to merge"

Stated prominently because the distinction has already been blurred once.

| Branch | Limit |
|---|---|
| `build/lane-m-people-lifecycle-20260920` | **No working transfer endpoint.** The plan and 75 assertions exist; the endpoint does not. Needs a disposable tenant and Lane B's review of the `sites` side |
| `build/lane-n-auth-and-account-20260920` | **Backfill not applied.** Nine existing records still hold greetings under names nothing reads. Fixed for future saves only |
| `build/lane-b-company-locations-20260920` | **Not wired to any screen.** Vite tree-shakes the modules out, so a green build proves nothing about them |
| `security/lane-g-role-model-20260920` | **Migration SQL has never met a MySQL server.** No sandbox was available; rehearsing on 181 would have broken read-only. The decision half is rehearsed, the SQL half is not |
| `build/lane-j-main-line-20260920` | **PARTIAL.** Ownership rules and 55 assertions only — no persistence, API, ownership enforcement, deletion protection, screen, number assignment, operators, room phones, hours, greetings, voicemail or end-to-end call |
| `integration/all-lanes-20260920` | **Do not merge.** Partial combination; can hide dependencies and conflicts |

---

## 3. Build-pipeline defect — do NOT normalize building as root

**Previous guidance in this programme said "build the frontend as root". That was
wrong and is withdrawn.** A root-owned output directory is an environment problem,
not a reason for routine root builds.

**Correct practice:** build as `ucaas` into a writable temporary output directory:

```
npx vite build --outDir /tmp/<scratch>/build --emptyOutDir
```

**The defect to fix, not work around:** `vite.config.ts:12` sets
`envDir: '/etc/mycountrymobile-web'`, and that directory is `drwx------ root root`.
Built as any non-root user, `VITE_API_BASE_URL` and the other backend origins come
out **empty** — measured: **0** references to `api2.mycountrymobile.com` in a
`ucaas` build, against **1** in the live bundle, with a control proving the build
was real (`Recording` present in 45 files).

That is a **build-pipeline defect**: environment loading depends on a path only
root can read. It should be fixed by making the env readable to the build
identity, or by loading it outside a root-only path — not by escalating every
build to root. Until it is fixed, a non-root build **must not be deployed**,
because it fails silently: the portal returns 405 on every API call.

---

## 4. Continuing, source-only

Wiring Lane B into real screens and APIs · completing the person-transfer endpoint
safely · preparing the greetings backfill **without running it** · Main Line
screen → API → persistence → routing · the remaining Sheet rows and Company/People
URLs · tests and rollback plans.

**No migrations, real calls, monitoring tests, destructive tests, restarts or
deployments without separate owner approval. No existing role assignment changes.**

---

## 5. Dialpad evidence

`help.dialpad.com` returns **HTTP 403** to direct fetches, from both the fetch tool
and `curl` with a browser user-agent. **Every Dialpad citation in this programme is
a search-engine extract, not a page read in context**, and is labelled *reasonable
inference* rather than *verified Dialpad behaviour*. Official URLs are recorded so
they can be independently opened:

- https://help.dialpad.com/docs/admin-permissions-in-dialpad
- https://help.dialpad.com/docs/user-settings-policies
- https://help.dialpad.com/docs/manage-a-main-line
- https://help.dialpad.com/docs/differences-between-departments-contact-centers
- https://help.dialpad.com/docs/global-department-settings

**One contradiction remains unresolved** and it decides whether Contact Center
Admin is one role or two: one extract says Contact Center Admin *"is also referred
to as Department Administrator"*, while other pages treat them separately. A later
search returned Dialpad's own separate wording — *"As a Department Administrator,
you can control… your Department(s)"* versus *"As a Contact Center Administrator,
you can control… your Contact Center(s)"*, each assigned independently by a Company
or Office Admin — which supports **two roles**. That is still an extract, not a
page read in context. **Someone who can open those pages should settle it.**
