# Correction package — S-1 and S-2

20 September 2026. Both items were rejected by an independent audit. This is the
correction and nothing else: no new lane, no new features.

**Status: TESTED.** Automated checks passed. **Not CONFIRMED** — that is the
auditor's word, not mine. Not merged, not deployed, not live verified.

---

## The short version, in plain English

There are two doors in this system that were meant to be shut and were not.

**The first door.** There is a web address that takes an e-mail address and
hands back everything about the company that person works for — including the
secret name of that company's own database. Last time, we put a lock on the
door so that strangers off the internet could not open it. The auditor said that
was not enough, and the auditor was right. Anyone who works at *any* company on
our platform could still sign in, type in somebody else's e-mail address, and be
handed that other company's details. Being let in the building is not the same
as being allowed in every room.

**The second door.** Each company can connect our system to their own customer
records. Reading those settings was already private. **Changing** them was not.
If you knew the id number of another company's connection — and the website
hands that number to the browser — you could overwrite it. That one crosses
between companies.

Both are now closed in the real source code, not just in the copy running on the
server, and both have tests that prove a company can reach its own data and
cannot reach anybody else's.

**Nothing has been put on the live system.** These are saved changes waiting for
review.

---

## 1. Is the authenticated cross-tenant leak real?

**Yes. It is real, and it was the substantive defect.**

`infoViaEmail` resolved the target company from the e-mail address in the
request body and never read `req.auth` at all:

```js
const { email } = req.body;
let user = (yield User_1.default.findOne({ where: { email } }));
const model = yield Company_1.default.findOne({
    where: { uuid: user.company_uuid }, ... });
```

So adding `AuthMiddleware` stopped an anonymous caller and nothing else. A
signed-in user of company A could name any address in company B and be handed
company B's `uuid`, `payment_status`, `db_name`, plan, plan dates, amount,
postal address and seat count. `db_name` is the key `tenant-api` takes, and
`tenant-api` authenticates nobody.

### Evidence, with a control of the same shape

| Check | Result | Control |
|---|---|---|
| `req.auth` inside `infoViaEmail` | **0** | `req.auth` elsewhere in the **same file, same class** — **20**, including `list()`, the very next method, which opens `const { company_uuid, uuid, plan_uuid } = req.auth as IAuth;` |
| Handler identical across all source states | md5 `fcb1cebd7a3fadb3c5ab36d178584d56` over the method's 75 lines in **all four** — `mcm-repos` HEAD and working tree, `votaal`, `mcm-backend` | — |
| Same logic deployed | `dist/controllers/UserController.js` on 104.194.8.181, md5 `b346ec0601c72e79bf94fdd17a98aa4d`, read 20 Sep | — |

### Demonstrated, not argued

The behavioural test run against the **unfixed** canonical source
(`DEFAULT_API_REPO=/home/ucaas/UCAAS/mcm-repos/default-api`) fails, and prints
the exposure:

```
FAIL 3  A asking for B is refused 403  -> got 200
FAIL 3  and B's db_name does not appear
    ... "company_info":{"uuid":"cmp-bbbbbbbb","payment_status":"overdue",
        "db_name":"mcm_beta_2222222222", ... "total_licenses":250}
```

A caller authenticated as company A received company B's complete record,
database name included. Exit code **1**, as it must be.

---

## 2. Which repository, and on what evidence

**The canonical repository is still formally unresolved — the owner has not
answered.** What follows is the measurement, so the answer can be a one-word
confirmation rather than an investigation.

### Measure: compile each candidate's source, diff against the running dist

Each candidate's `.ts` was transpiled with the compiler options the three
`tsconfig.json` files share (they are byte-identical in `compilerOptions`), then
normalised for whitespace and diffed against the file actually running on
104.194.8.181. Fewer differing lines = closer to the deployed bytes.

**`default-api`**

| Candidate | `userRoute` diff lines | `UserController` diff lines |
|---|---|---|
| **`/home/ucaas/UCAAS/mcm-repos/default-api`** (bitbucket, 466 src, 157 dirty) | **20** (10 live / 10 cand.) | **198** (79 / 119) |
| same repo at HEAD `97553ab` | 20 | 664 (364 / 300) |
| `/home/ucaas/votaal/ucaas/default-api` (gh-votaal, 340 src) | 39 (31 / 8) | 732 (427 / 305) |
| `/home/ucaas/UCAAS/mcm-backend/default-api` (no remote, 340 src) | 39 (31 / 8) | 732 (427 / 305) |

**`mcm-repos` is closest on both files, by both measures.** `votaal` and
`mcm-backend` are byte-identical copies of each other for these files
(`UserController.ts` md5 `b5cb0783…` in both).

Note the second row: the live dist is closer to `mcm-repos`' **working tree**
(198) than to its committed HEAD (664). The deployed bytes include work that is
uncommitted in that shared checkout. That is worth the owner knowing, and it is
why the commit was built in a throwaway clone rather than in that checkout —
which carries 157 files of other agents' unfinished work.

**`crm-integration-api`** — the question does not arise at file level:
`src/repositories/CRMRepository.ts` is **byte-identical** (md5
`ba4806bbe711702a4bf39e28b8b633c7`) in all three candidates. The live bundle on
181 carries the same defect and the same double-encoded `Use _id` comment.
Control in that bundle: `createdById: userData.userUuid` appears **6** times, so
its absence from `settings()` is an absence and not a failed grep.

### Targeted, and re-targetable

Commits were prepared against `mcm-repos` for both. Re-targeting was measured,
not assumed (`patch --dry-run`, writes nothing, on throwaway copies):

| Fix | mcm-repos | votaal | mcm-backend |
|---|---|---|---|
| S-1 | **applies cleanly** | controller hunk applies; **`userRoute.ts` hunk fails** | same |
| S-2 | **applies cleanly** | **applies cleanly** | **applies cleanly** |

Control: the same gate **refuses** an unrelated tree, so those passes are real.

**Cost of re-targeting S-1, exactly:** one line. The substantive fix — the
tenant scoping in the controller — applies to all three. Only the router hunk
fails, because those two checkouts have a different `userRoute.ts`. Their route
line is identical (`userRoute.post("/info/via/email", catchErrors(Main.infoViaEmail));`
at line 34 in both) and `auth` is already imported at line 4 in both. Inserting
`auth, ` is the whole job.

**Nothing was pushed to any repository not already in use.** Both fixes are
delivered as a git bundle plus a patch file in the frontend repo, the way the
SMS compliance work was delivered.

---

## 3. S-1 — deliverable

| | |
|---|---|
| **Canonical repository** | `/home/ucaas/UCAAS/mcm-repos/default-api` — `git@bitbucket.org:mycountry/default-api.git` |
| **Base commit** | `97553abacaa01ee334b987a049a3bc85f9d986ce` |
| **Feature commit** | `9bb9f7058571e14971b16c79f8f376c269413137` |
| **Branch** | `security/s1-tenant-scope-info-via-email-20260920` |
| **Delivered as** | `backend-patches/default-api/s1-tenant-scope-info-via-email.bundle` and `.patch` |

**Changed files (3):**

- `src/controllers/UserController.ts` — `company_uuid` goes into the
  `User.findOne` where clause, so the **query** excludes other companies rather
  than a check running after the row is fetched. 403 when `req.auth` carries no
  company; 403 — **identically** — when no user matches. "Not in your company"
  and "no such person" are deliberately indistinguishable, so the route is not
  an address-enumeration oracle across all 82 tenants. This also replaces the
  old behaviour for an unknown address, which was to dereference null and return
  422 carrying `Cannot read properties of null (reading 'company_uuid')`.
- `src/routers/userRoute.ts` — mounts the route behind `auth`, the source twin
  of the dist patch.
- `tests/tenant-scope-info-via-email-test.cjs` — 19 assertions, behavioural.

**Containment (the dist patch), in the frontend repo:**

- `backend-patches/default-api/patch_info_via_email_tenant_scope.py` — patches
  `dist/controllers/UserController.js`. `--check` is the default (P0-21), backs
  up in the same operation, `node --check` before replacing, idempotent,
  `--rollback` restores the exact preimage.
- `backend-patches/default-api/tests/verify-info-via-email-scope.sh` — the live
  allowed/denied pair. **Deliberately unfired** (see §5).

Lane C's `patch_people_access_holes.py` is **unchanged** and lives on its own
branch, which is frozen for audit. It adds the route authentication; this adds
the scoping. **Both are needed.** Neither is sufficient alone.

---

## 4. S-2 — deliverable

| | |
|---|---|
| **Canonical repository** | `/home/ucaas/UCAAS/mcm-repos/crm-integration-api` — `git@bitbucket.org:mycountry/crm-integration-api.git` |
| **Base commit** | `76ddf9c5c52f57faeee62be6c44b306bcdf82320` |
| **Feature commit** | `e1a845d5aca23b6a5450c7fd4cfbba1e32befbdf` |
| **Branch** | `security/s2-crm-owner-scope-20260920` |
| **Delivered as** | `backend-patches/crm-integration-api/s2-crm-owner-scope.bundle` and `.patch` |

**Changed files (2):**

- `src/repositories/CRMRepository.ts` — `companyId` and `createdById` go into
  **both** filters of `settings()`. Not just the existence check: the two are
  separate round trips with nothing holding them together, so the update must
  stand on its own. The method's existing 404 answers — no new error path, no
  new status code, no way to tell "not yours" from "not there". These are the
  same two keys `settingsGet` already filters on, so nobody loses access to
  anything they could already see. The double-encoded `Use _id` comments are
  left exactly as stored; the change was applied with a regex spanning them.
- `tests/crm-owner-scope-test.cjs` — 23 assertions, behavioural.

The audit accepted the logic. What it rejected was the delivery: a `.patch` file
carried in the frontend repo, and tests that asserted on a string. This is a
real commit in the canonical repository, with tests that exercise the query
filter.

---

## 5. The tests — what they prove, and what they do not

Both tests **lift the real method out of the real source file, compile it, and
run it** against a two-company fixture behind stub models that implement
Sequelize `where` / Mongo filter matching for real. They are not string
assertions. Remove the scoping and they fail.

### Nine categories

| Category | S-1 | S-2 |
|---|---|---|
| allowed | own-company read → 200 with own `db_name`; colleague too | owner updates own integration; value really changes |
| denied | cross-tenant read → 403 | cross-tenant write refused **and B's stored value unchanged** |
| **wrong company** | both directions | both directions |
| wrong office / group | **N/A — stated, not faked.** The record is company-level | **asserted as a boundary:** same person, different site, still succeeds. The scope is company + creator, **not** site |
| missing permission | no `req.auth` → 403; empty `company_uuid` → 403 | colleague in the same company cannot write it |
| stale / concurrent | N/A — single read, no write | **case 10:** a check made to pass while the row belongs to B does not carry the write through. This is why **both** filters are scoped, and it fails if either is dropped |
| empty / default | unknown address and empty e-mail → 403, byte-identical to a cross-tenant refusal | no id → create, stamped with the caller's company and user |
| failure and recovery | pre-fix control (case 9) | pre-fix control (case 9) |
| audit evidence | refusal body asserted byte-exact in the live script | identical status **and** identical message for "not yours" / "not there" |

### The control that makes the passes mean anything

Each test's case 9 reads the **pre-fix** method from git at the base commit,
runs it through the **identical** harness, and **requires the attack to
succeed**. If the harness cannot reproduce the bug it cannot prove the fix.

- S-1 case 9: pre-fix cross-tenant read returns **200** carrying B's `db_name`. ✓
- S-2 case 9: pre-fix cross-tenant write **succeeds** and leaves B's integration
  holding the attacker's value. ✓
- Both also check the pre-fix **own-company** path worked, so the fix is not
  merely breaking the feature.

And the whole test was run against the **unfixed canonical source** — exit **1**,
with the failures quoted in §1. A test that passes on broken code proves nothing.

### What is NOT proved

**No live proof.** Nothing was written to 104.194.8.181; the box was read-only
throughout, and no account was created. The live allowed/denied pair needs two
disposable accounts in two different companies — a production write, not
authorised for this correction. It is written out in full and left unfired, the
same way lane C left part 3 of its script. **A code-level proof is not a live
proof and does not substitute for one.**

`verify-info-via-email-scope.sh` exits **2** ("NOT CONFIGURED") rather than
passing vacuously when its tokens are unset.

---

## 6. Full test commands and exit codes

Every command run bare, exit captured **first**, no pipes.

### The fixes, proven

```
cd /home/ucaas/UCAAS/mcm-repos/default-api        # after fetching the bundle
node tests/tenant-scope-info-via-email-test.cjs
                                        -> 0    19 passed, 0 failed

cd /home/ucaas/UCAAS/mcm-repos/crm-integration-api
node tests/crm-owner-scope-test.cjs     -> 0    23 passed, 0 failed
```

From the frontend checkout, against a repo named by env var:

```
DEFAULT_API_REPO=<repo> node backend-patches/default-api/tests/tenant-scope-info-via-email-test.cjs   -> 0
CRM_API_REPO=<repo>     node backend-patches/crm-integration-api/tests/crm-owner-scope-test.cjs       -> 0
```

### The same tests against the UNFIXED source — they must fail

```
DEFAULT_API_REPO=/home/ucaas/UCAAS/mcm-repos/default-api \
  node backend-patches/default-api/tests/tenant-scope-info-via-email-test.cjs      -> 1
CRM_API_REPO=/home/ucaas/UCAAS/mcm-repos/crm-integration-api \
  node backend-patches/crm-integration-api/tests/crm-owner-scope-test.cjs          -> 1
```

### Bundles verify and land on a fresh clone

These are **thin** bundles: they carry the one commit and name the base as a
prerequisite. So they must be verified **from inside a clone of the canonical
repository**, which has that base:

```
cd <clone of /home/ucaas/UCAAS/mcm-repos/default-api>
git bundle verify <...>/s1-tenant-scope-info-via-email.bundle       -> 0
cd <clone of /home/ucaas/UCAAS/mcm-repos/crm-integration-api>
git bundle verify <...>/s2-crm-owner-scope.bundle                   -> 0
# fetched into fresh clones of both canonical repos; base matched the declared
# base in each; behavioural test re-run from the landed commit       -> 0
```

> **Caveat an auditor will hit.** Running `git bundle verify` from inside *this*
> repository prints `error: Repository lacks these prerequisite commits:
> 97553ab…`. That is **not corruption** — the frontend repo simply does not
> contain the backend's history. Verify from a clone of the canonical repo.

**Round-trip through GitHub, checked:** after pushing and re-cloning the branch,
both bundle files are byte-identical to the local copies (md5 `b054db73…` and
`5b9e9dc1…`). Using **only** the re-cloned copy, each bundle was fetched into a
fresh clone of its canonical repo and its test re-run:

```
s1 : 9bb9f70   passed 19, failed 0   -> 0
s2 : e1a845d   passed 23, failed 0   -> 0
```

### Dist patch, proven in a sandbox built from the exact live bytes

Sandbox preimage md5 `b346ec0601c72e79bf94fdd17a98aa4d` = the live file.

```
python3 backend-patches/default-api/patch_info_via_email_tenant_scope.py <sb>             -> 0  (wrote nothing)
python3 ... --apply <sb>                                                                  -> 0  md5 -> 9b26b25dc62075ef11854589f56d3d04
node --check <sb>/controllers/UserController.js                                           -> 0
python3 ... --apply <sb>   (again)                                                        -> 0  ALREADY APPLIED, md5 unchanged
python3 ... --rollback <sb>                                                               -> 0  md5 -> b346ec06… exact preimage
python3 ... --apply <a file it was not written for>                                        -> 3  refused (anchor check is real)
```

Emitted bytes checked: `company_uuid: __callerCompanyUuid` ×1, the 403 refusal
×2, and the control `const { company_uuid, uuid, plan_uuid } = req.auth;` still
×1 in `list()`.

### CRM syntax gate

A full `tsc --noEmit` is **not available** — `crm-integration-api` has no
`node_modules` on 215, so every import would report "cannot find module" and the
result would say nothing about this change. Stated, not hidden.

```
transpile CRMRepository.ts, then node --check the emitted JS                               -> 0
control: the same gate on a deliberately broken copy                                       -> rejected
```

### default-api typecheck

The repository does **not** typecheck clean at `97553ab`: 42 pre-existing errors
from committed files importing services that exist only in that checkout's
uncommitted work. A bare exit code proves nothing, so it was measured with a
control:

| | total errors | in `UserController.ts` | in `userRoute.ts` |
|---|---|---|---|
| without the change | 42 | 0 | 5 |
| with the change | 42 | 0 | 5 |

Error sets are **identical** once line numbers are stripped. The change
introduces no new type error.

### Project gate

```
npm run test:core     -> 0    "Core regression gate passed against freshly compiled source."
```

**Note:** this worktree had **no `node_modules` at all**, and `test:core` first
failed with `spawnSync .../esbuild ENOENT` — an environment fault, not a defect
in the change. `node_modules` was symlinked to the main checkout, as this
project's other worktrees do, and the gate then passed. The behavioural tests
were **not** added to `test-core-regressions.mjs`: they need a backend source
checkout that will not exist everywhere the gate runs, and a test that cannot
find its subject would either pass vacuously or fail for the wrong reason. The
three lists in that file are also a known merge conflict in every lane.

---

## 7. One measurement error, recorded

The first version of the bundle-verification script piped each test into `tail`
and read `$?` — which is **`tail`'s** exit code, not the test's. It reported a
**PASS** for a harness that had bailed out with "cannot load typescript" on a
fresh clone with no `node_modules`.

Two things were wrong and both are fixed: the script now runs each test bare and
captures its exit code before displaying anything, and both harnesses try a list
of TypeScript locations and exit **2** — never 0 — when none is found. A harness
that cannot run has not passed.

It is recorded because it is the exact shape of the six withdrawals this
programme has already had: a well-formed check aimed slightly off target.

---

## 8. What must happen next

1. **Independent audit.** Nothing here is CONFIRMED.
2. **Owner names the canonical repository.** The evidence in §2 points at
   `mcm-repos` for both. S-2 re-targets for free; S-1 costs one line.
3. **Owner decides on the live proof.** Firing the allowed/denied pair needs two
   disposable accounts in two different companies, created and then deleted. It
   is a production write and needs explicit approval.
4. **Deploy is a separate approval again**, and both halves of S-1 — lane C's
   route authentication and this scoping — must go together.

### Still true, and not closed by this work

The owner's designated urgent item — **recording playback is enforced in the
browser only** — is untouched here. So is **billing, which has no server-side
permission check at all**, and the **five known holes in `default-api`**,
including the one where any signed-in user can end a colleague's sessions. Those
remain **OPEN**.
