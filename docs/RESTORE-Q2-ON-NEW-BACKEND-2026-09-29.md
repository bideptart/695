# Q-2 restored on the new backend — prepared, not applied

**Date:** 29 September 2026
**Host all evidence came from:** `104.131.68.96`, hostname **`Unified-Backend`** (the
"new backend"). Nothing in this document was measured on `104.194.8.181`.
**State: CLAIMED (builder) and TESTED (automated).** Not applied, not restarted,
not deployed, not confirmed. The Auditor has not seen it.

---

## In plain words, for the owner

A while ago we fixed a hole that let any signed-in person sign somebody else out.
We fixed it on the old server by editing the code that was already running there.
We never put that fix into the master copy of the code. When the system moved to
the new server, it was rebuilt from the master copy — and the fix was not in it,
so it disappeared. Nobody was told. **The hole is open on the live system right
now.**

So this time there are two pieces, and both matter:

1. **A patch for the running server.** It stops the hole as soon as the service is
   restarted. This is a plaster: it lives only on that machine.
2. **A change to the master copy of the code.** This is what survives the next
   rebuild. Without it we would be back here again.

I have prepared both and tested them on copies. **I have not touched the live
server** beyond reading it and doing a rehearsal that writes nothing. The rehearsal
output is below.

**One thing you should know before deciding.** Another Claude session already
claimed and built this same fix for this same server on 25 September, and an
Auditor confirmed it on a copy. That package is real and good. Its problem is that
the live file changed a few hours after they measured it, so their patcher now
refuses to run — correctly, that is the safety check working. Also, like the
original, **their package does not put the fix in the master copy of the code**, so
it would disappear again at the next rebuild.

My recommendation: **use their package for the running server after they re-pin it
to today's file, and use my master-copy change for durability.** Two people should
not both be editing the same file. You decide which builder finishes it; I have
made my source change a standalone patch so it can be handed to either.

Would you like me to hand this to that session, or to carry on myself?

---

## 1. The hole, re-proved on this host

```
/var/www/prod/default-api/dist/controllers/AuthController.js
md5    39501334bec15b1592356b11a700c1d8
mtime  2026-09-25 16:04:38 +0000       size 263362
```

Route, on this host:

```
dist/routers/authRoute.js:169
  authRoute.post("/logout", AuthMiddleware_1.default,
                 (0, validator_1.validate)(AuthValidator_1.logoutValidation),
                 (0, responseHelper_1.catchErrors)(logout));
dist/app.js:252   app.use("/api", authRoute_1.default);
```

So the live path is **`POST /api/logout`**. (The task brief calls it
`/api/user/logout`; on this box it is `/api/logout`.) `logoutValidation`
(`dist/validators/AuthValidator.js:74`) makes `user_uuid` a **required** body
string and checks nothing else about it. There is no privilege middleware on the
route.

The handler takes `user_uuid` straight from the body, and the static `logOutUser`
(`AuthController.js:3926`) scopes its destroy on `user_uuid` alone:

```js
let whereCond = { user_uuid: normalizedUserUuid };
...
yield DeviceSecurityModel_1.default.destroy({ where: whereCond });
```

No company in the clause. Any signed-in user can end any colleague's sessions; a
company ADMIN can end sessions in another company.

### Marker counts, with controls

Counted on `104.131.68.96`, over `/var/www/prod/default-api/dist`, `*.js` only,
with `.bak` and `.candidate` excluded.

| Search | Files | Note |
|---|---|---|
| `MCM_LOGOUT_PRIVILEGE_GATE_V1` | **0** | the Q-2 gate is gone |
| `isPrivileged` | **0** | the older August fix is also absent |
| `logOutUser` | **2** | control — the search works |
| `deleteDIDNumber` | **4** | control |
| `MCM_INVENTED_CONTROL_ZZZ` | **0** | negative control |
| total `.js` files | **506** | |

Units matter here. `logOutUser` = **2 files**; inside `AuthController.js` alone it
occurs **4 times**. `AuthMiddleware` = **58 files** / **635 occurrences** — the
brief's figure of 70 matches neither, so use these.

---

## 2. What differs on this backend from what the board records about 181

| Thing | Board / register (181) | Measured on 104.131.68.96, 29 Sep |
|---|---|---|
| Q-2 state | **CONFIRMED 20 Sep**, LIVE VERIFIED 19 Sep | **gone.** Marker 0. That row's evidence is against a host that no longer serves this product |
| Route path | `/api/logout` (old patch doc) / `/api/user/logout` (brief) | **`/api/logout`** |
| Route middleware | "AuthMiddleware and nothing else" | AuthMiddleware **plus a Joi validator** that makes `user_uuid` required |
| `logOutUser` call sites | 1 (marker 2 files) | **3** (marker 4 in-file). The two new ones are `changePassword:3635` and `forgotPassword:3755`, both passing `getUser.uuid` — the server-resolved caller, never a body value. So the gate belongs on the HTTP handler only; putting it inside `logOutUser` would break both |
| `AuthController.js` md5 | `7c8d8424…` before, `52f2989a…` after | `39501334bec15b1592356b11a700c1d8` — a different revision entirely |
| `RoleResolverService` | assumed | present, `dist/services/RoleResolverService.js`, 14056 bytes, 25 Sep 10:41. `exports.default`, static `resolveCaller`. **Not committed in any source repo** (see §6) |
| Another session-destroying path | not recorded | `dist/services/PersonStateService.js` has its own `endAllSessions(user_uuid)`, a step-for-step copy of `logOutUser`'s "all" branch, used by person suspend/remove. **Out of scope for Q-2 and not assessed here** — an auditor should check whether that path is privilege-gated |
| Supervision | systemd assumed | `default-api` under **pm2**. `fs-xml-api` also pm2 (`systemctl is-enabled` → `not-found`), FreeSWITCH is a **Docker container**. A `systemctl` check here answers literally-true and misleading |
| Another dist-only patch | — | `MCM_POLICYREAD_V1` in `dist/middlewares/AuthMiddleware.js` carries a comment saying it was "re-applied on 104.131.68.96, 25 Sep 2026", and it is **0 files in the canonical source**. It has the same disease as Q-2 and will vanish at the next rebuild |
| Tenant databases | 83 | **not measured.** This session had no database credentials; the `.env` read was refused. The brief says 84; that figure is unverified here |

---

## 3. The old patch: what actually happened when I tried it

The brief said the old patch would not apply and told me to re-anchor. **That is
only half true, and the difference matters.** I tested instead of assuming.

**The original 181 patcher fits.** `backend-patches/default-api/patch_logout_privilege_gate.py`
run in `--check` mode against a byte-identical copy of today's live file:

```
file:   .../oldpatch-trial.js
md5:    39501334bec15b1592356b11a700c1d8
CHECK ONLY: anchors found exactly once and adjacent; the patch fits. Nothing written.
```

Its two anchor lines each appear exactly once and are adjacent on this revision.
It was **not refused**. I did not run it with write.

**The Stage-1 re-cut for this host refuses**, and that is the patcher that matters,
because that is the one someone actually cut for this box (see §5):

```
target : .../mirror2
marker : MCM_LOGOUT_PRIVILEGE_GATE_V1    mode: DRY RUN (nothing is written)
REFUSED: controllers/AuthController.js md5 is 39501334bec15b1592356b11a700c1d8;
this patcher accepts 5c928afaa39be6c4b5ed08e7332c43d8. The file has changed since
the read this was cut against. Re-read the live bytes before doing anything.
Nothing was written.
EXIT=3
```

Its md5 pin is stale: it was cut against the 25 Sep 13:15Z read, and the live file
was rewritten at 25 Sep 16:04. **The refusal is the pin working.** I did not force it.

So the honest statement is: the *text* of the 181 gate still fits this revision; the
*pin* on the 25 Sep re-cut does not. Neither is a reason to replay either one
unchanged, for the three reasons in §4.

---

## 4. What the re-anchored patch changes, and why it is not a replay

**`backend-patches/default-api/patch_logout_privilege_gate_v2.py`**

The rule it installs is the same rule as 181's. Three things are different, each
because of something measured on *this* box:

1. **It asserts `dist/services/RoleResolverService.js` exists and has the shape it
   calls** (`resolveCaller`, `exports.default`). The old patcher never did. The gate
   resolves the caller's role through that service; if it were missing, *every*
   cross-user logout would land in the catch and answer 403 — including a genuine
   account owner signing a colleague out. The gate would look like it worked while
   quietly breaking the admin control. On this box the file is present, so the
   assertion passes; it is asserted anyway, because the next rebuild is exactly when
   it would stop being true.

2. **The anchor is the whole opening of `logout(req, res)`**, not two bare lines:
   the signature, the `_super` binding it calls through, the `var _a, _b, _c, _d;`
   and the three statements down to `authUser`. Two bare lines can drift into
   another method; a match on this block proves the insertion point is inside
   `logout()` and that `_super.sendError` is bound there.

3. **Companies are read from the `users` table for both sides.** The old patch
   trusted `req.auth.company_uuid` for the caller. On this revision
   `dist/middlewares/AuthMiddleware.js:263` builds `req.auth` as
   `Object.assign({}, user.toJSON(), user.toJSON().company ?? {})`, and the same
   middleware writes `user.company_uuid || user.company.uuid` at line 195 — i.e. it
   does not itself assume `company_uuid` is set on every row. The new gate does one
   `User.findAll` for both uuids and keeps `req.auth.company_uuid` only as a
   fallback for the caller. A caller whose company cannot be established either way
   is refused.

   *Checked while doing this:* the company `include` in AuthMiddleware selects
   `amount, stripe_token, plan_uuid, db_name, website_uuid, plan_status,
   plan_features` — **not `uuid`** — so the merge does not overwrite the user's own
   uuid and `req.auth.uuid` really is the person. **If a future build adds `uuid` to
   that attribute list, `req.auth.uuid` becomes the COMPANY uuid and this gate's
   "self" test silently inverts.** That is written into the patcher's header.

Also added: **a caller whose own uuid cannot be read is refused.** Without a "self"
to compare against, the ungated behaviour is the hole itself.

**The marker is deliberately unchanged** — `MCM_LOGOUT_PRIVILEGE_GATE_V1`. The
board, the release log and existing audit greps look for that string, and emitting
a second marker would make a `grep -c` read 2 and look doubled. The re-anchor date
is in the comment instead.

**`--check` is the default** (board P0-21). Nothing is written without `--apply`.

### The dry run, verbatim, against the live host

`bash backend-patches/default-api/apply-logout-privilege-gate-unified.sh --check`

```
=== target ===
Unified-Backend
Tue Sep 29 05:19:38 UTC 2026
file: /var/www/prod/default-api/dist/controllers/AuthController.js
  mtime=2026-09-25 16:04:38.654551254 +0000 size=263362
39501334bec15b1592356b11a700c1d8  /var/www/prod/default-api/dist/controllers/AuthController.js
expected before: 39501334bec15b1592356b11a700c1d8
expected after:  1ed918ab74d8e2bf1d341a7aca51b1fe

=== markers before (.bak and .candidate excluded; a zero needs a control) ===
  MCM_LOGOUT_PRIVILEGE_GATE_V1   0
  isPrivileged                   0
  logOutUser                     2
  deleteDIDNumber                4
  MCM_INVENTED_CONTROL_ZZZ       0

=== shipping the patcher ===

=== DRY RUN (nothing written, nothing reloaded) ===
mode:   CHECK (dry run - nothing will be written)
file:   /var/www/prod/default-api/dist/controllers/AuthController.js
md5:    39501334bec15b1592356b11a700c1d8
resolver: /var/www/prod/default-api/dist/services/RoleResolverService.js (14056 bytes)
symbol: User_1.default     ok (the User model (used for the caller/target company lookup))
symbol: _super.sendError   ok (the error responder bound in the logout handler)
symbol: sequelize_1.Op     ok (the Sequelize operators object (used for the two-uuid lookup))
anchor: ANCHOR_BEFORE  found exactly once
anchor: ANCHOR_AFTER   found exactly once
anchor: adjacency   ok (the gate goes between them)

CHECK ONLY: the patch fits. Nothing was written and nothing was reloaded.
would insert: 51 lines, 3852 bytes
re-run with --apply once the owner has approved.

Dry run only. Re-run with --apply (and then --reload) once the owner has approved.
EXIT=0
```

The only thing this wrote anywhere was `/tmp/patch_logout_privilege_gate_v2.py` on
the host, which the same command deleted. The dist file was not touched; its md5 is
unchanged.

### Predicted result of the apply

Produced by running `--apply` against a **byte-identical local copy**, not on the host:

```
before md5  39501334bec15b1592356b11a700c1d8
after  md5  1ed918ab74d8e2bf1d341a7aca51b1fe      <- assert this after any real apply
backup      AuthController.js.bak-logoutgate-<stamp>-md5-39501334bec15b1592356b11a700c1d8
node --check on the written .js   ->  syntax ok
```

### Idempotency, shown

Second `--apply` run on the already-patched copy:

```
mode:   APPLY
md5:    1ed918ab74d8e2bf1d341a7aca51b1fe
ALREADY APPLIED (marker MCM_LOGOUT_PRIVILEGE_GATE_V1 present) - nothing to do
md5 unchanged: 1ed918ab74d8e2bf1d341a7aca51b1fe
```

The directory afterwards held exactly one backup — the second run wrote nothing.

### Rollback that proves its own undo

The backup's filename carries the **pre-patch** md5, so the rollback can assert
that what it restored is byte-for-byte what was there before. Rehearsed locally
against the patched copy:

```
restoring: .../AuthController.js.bak-logoutgate-20260929-051601-md5-39501334bec15b1592356b11a700c1d8
md5 promised by the backup's own name: 39501334bec15b1592356b11a700c1d8
md5 of the backup file itself:        39501334bec15b1592356b11a700c1d8
md5 of the live file before restore:  1ed918ab74d8e2bf1d341a7aca51b1fe
md5 of the live file after restore:   39501334bec15b1592356b11a700c1d8
    RESTORE PROVED: the live bytes are the pre-patch bytes.
    syntax ok
  MCM_LOGOUT_PRIVILEGE_GATE_V1: 0
  control logOutUser:           4
```

If the restored md5 does not match the name, the rollback aborts before reloading.

### The `node --check` extension trap, reproduced

Node decides module format from the **extension**, so checking a backup by its real
name fails and reads as a corrupt backup. It is not corrupt. Reproduced here on
node v22.23.2:

```
TypeError [ERR_UNKNOWN_FILE_EXTENSION]: Unknown file extension
".bak-logoutgate-20260929-051601-md5-39501334bec15b1592356b11a700c1d8" for
.../AuthController.js.bak-logoutgate-20260929-051601-md5-39501334bec15b1592356b11a700c1d8
```

Both scripts only ever `node --check` the real `.js` path, and both say so in a
comment. The same trap bit this session once more, in a different costume: the test
harness had to be renamed `.cjs` because `package.json` in `mycountrymobile-web`
declares `"type": "module"`.

---

## 5. Somebody else already claimed this — read before doing anything

Found by searching every branch for work touching these files, which is what the
claim protocol in `_SHARED_RULES.md` exists for.

- **Board claim, `706dd7b6`, 25 Sep:** "Stage-1 security fixes re-cut for the NEW
  backend 104.131.68.96 — D-1 settings privilege, company-settings read guard,
  **logout privilege gate**", by "Claude session 065d7f (security-engineer)".
- **Branch:** `claude/blissful-torvalds-9b3358`, tip `ff28368b` (25 Sep 13:51Z).
  Also on `worktree-agent-a7489d81b2562edfb` at `c677ff28`.
- **Package:** `backend-patches/stage1-security-104-131/` — three patchers over a
  shared `_s1_engine.py`, with md5 pins in and out, a defined order (logout gate →
  D-1 → read guard), restore-on-failure, and matching rollbacks.
- **State:** its README says **CONFIRMED on a copy by the Auditor**
  (`docs/AUDIT-STAGE1-SECURITY-104-131-2026-09-25.md`), **not deployed**.
- **It is not on `main`.**

Two facts about it, both measured here:

1. **Its logout patcher refuses today** (exit 3, output in §3) because its pin
   `5c928afa…` predates the 25 Sep 16:04 rewrite of the live file. Re-pinning is a
   small job for whoever owns it.
2. **It does not commit anything to source either.** Its durability problem is
   identical to the one that brought Q-2 back. The source commit in §6 is the piece
   nobody has done.

Its gate text is the 181 text verbatim, so it carries the three weaknesses in §4
(no resolver assertion; two-line anchors; `req.auth.company_uuid` trusted).

**Interaction I could not test:** their D-1 patcher edits `updateUserSetting()`, a
different method (its own controls name `updateUserSetting(request, response) {`),
so it should not disturb the logout anchors — but I could not run the combined
order, because every one of their patchers refuses on today's md5. **Do not run
both packages against the same file.** One builder per feature.

---

## 6. The source commit — the half that survives a rebuild

### Which repository, and the evidence

**Candidate: `/home/ucaas/UCAAS/mcm-repos/default-api` → `git@bitbucket.org:mycountry/default-api.git`**
(also pushed to `github-backup` → `bideptart/mcm-backend`).

Evidence, re-measured against **this** backend:

- It is the **only** git checkout of `default-api` anywhere under `/home/ucaas`,
  `/var/www` or `/opt` on 215 (`find` for `default-api/.git` returns exactly one).
- The backend box has **no** `src/` and **no** `.git` under `/var/www/prod/default-api`,
  so the deployed dist was built elsewhere.
- Every feature visible in the deployed `AuthController.js` is present in this
  repo's `src/`, with a negative control at 0:

  | Search in `src/` | Files |
  |---|---|
  | `except_himself` | 2 |
  | `isBreachedPassword` | 6 |
  | `FORGOT_PASSWORD_DAILY_LIMIT` | 1 |
  | `CaptchaService` | 4 |
  | `IpAllowlistService` | 4 |
  | `resolvePublicWebsiteSettings` | 1 |
  | `PLAN_RENEW_SCOPE` | 1 |
  | `MAX_CONCURRENT_LOGINS` | 2 |
  | `logoutValidation` | 2 |
  | `MCM_THIS_STRING_IS_INVENTED_ZZZ` | **0** (control) |

- The strongest single piece: the TypeScript `logout()` in this repo is a
  line-for-line pre-image of the compiled handler on the host — same
  `normalizedUserUuid`, same `except_himself` block, same
  `Op.notIn: [currentToken, encryptedCurrentToken]`, same `payload` spread.

Two deployed markers are **absent** from this source — `MCM_LOGOUT_PRIVILEGE_GATE_V1`
(Q-2) and `MCM_POLICYREAD_V1` (the AuthMiddleware patch re-applied on this box on
25 Sep). Both are dist-only patches that were never committed. That is not evidence
against the repo; it is evidence of the disease.

**This still is not proof of canonicity.** It is the best-evidenced candidate, and
the owner has not answered the question. Treat it as a candidate.

### The commit

| | |
|---|---|
| Repository | `git@bitbucket.org:mycountry/default-api.git` (checkout `/home/ucaas/UCAAS/mcm-repos/default-api`) |
| Base commit | `97553abacaa01ee334b987a049a3bc85f9d986ce` — "Add-ons: super-admin catalogue control (foundation phase)", 18 Sep 2026 |
| Branch | `security/q2-logout-privilege-gate-20260929` |
| Feature commit | **`7d0ae561278135465df4e302718ec8eea89c90aa`** |
| Changed files | **one** — `src/controllers/AuthController.ts`, 85 insertions, 0 deletions |

**Why base on `97553aba` and not the working tree.** That checkout has **176
uncommitted files** of another builder's campaign work, and the four auth files are
all modified. Committing from it would ship their unfinished work. The `logout()`
method is **byte-identical** between `97553aba` and the dirty working tree
(`diff -u` of both extracts: no output), so the same hunk fits both.

**Re-targetability, proved.** The patch applies to the current dirty working tree
of the canonical checkout — checked, not applied:

```
$ git apply --check --verbose q2-logout-gate-20260929.patch
Checking patch src/controllers/AuthController.ts...
Hunk #1 succeeded at 1398 (offset 318 lines).
EXIT=0
```

**Delivered as a bundle plus a patch file**, in `bideptart/mycountrymobile-web`
(never pushed to the Bitbucket remote from here):

```
backend-patches/default-api/q2-src-commit/q2-logout-gate-20260929.bundle   (4496 bytes, thin)
backend-patches/default-api/q2-src-commit/q2-logout-gate-20260929.patch    (161 lines)
```

```
$ git -C /home/ucaas/UCAAS/mcm-repos/default-api bundle verify q2-logout-gate-20260929.bundle
... is okay
The bundle contains this ref:
7d0ae561278135465df4e302718ec8eea89c90aa refs/heads/security/q2-logout-privilege-gate-20260929
The bundle requires this ref:
97553abacaa01ee334b987a049a3bc85f9d986ce
```

### Typecheck, with a control

`tsc --noEmit` over the whole tree, before and after the change, in a clean clone
at the base commit with the canonical checkout's `node_modules`:

```
before: 46 errors, exit 2
after:  46 errors, exit 2
diff -u tsc-before.txt tsc-after.txt  ->  IDENTICAL: the gate adds no TypeScript error
```

Zero of the 46 mention `AuthController.ts`; they are in `callQueueRoute.ts` (15),
`Admin/PlansController.ts` (8), `userRoute.ts` (5) and ten other files.

**Say this plainly: the base commit does not compile cleanly on its own.** The
honest claim is "this change adds no new type error", not "the source builds".

### One thing in the source commit that needs a decision

`RoleResolverService` is required **lazily** in the TypeScript, not imported.
`src/services/RoleResolverService.ts` and `src/helpers/roleGuard.ts` are **untracked**
in the canonical checkout — `git status` reports both as `??` — while
`dist/services/RoleResolverService.js` is live on the backend. A static import
would make this one-file security commit fail to compile on a clean checkout.
**Swap it for a normal import the moment those files are committed.** That they are
deployed-but-unversioned is itself worth a board row.

---

## 7. Tests — allowed and denied, and a case that cannot pass vacuously

`backend-patches/default-api/tests/test-logout-privilege-gate.cjs`

It does not assert on strings. It lifts the actual `logout(req, res)` method out of
a real compiled `AuthController.js` by brace-matching the bytes, lifts the real
`__awaiter` helper from the same file, puts the method in a class with the same
shape the compiled controller has, and calls it. No network, no database, no real
account, no host.

**The anti-vacuity case:** the same harness also runs the **pre-fix** method and
*requires the attack to succeed*. If the pre-fix attack ever stops succeeding, the
harness is lying and the run fails.

```
$ node backend-patches/default-api/tests/test-logout-privilege-gate.cjs \
      <live 39501334… bytes>  <the same bytes with the gate on>
```

```
pre-fix file : .../AuthController.js.live   marker MCM_LOGOUT_PRIVILEGE_GATE_V1 = 0
patched file : .../AuthController.js        marker MCM_LOGOUT_PRIVILEGE_GATE_V1 = 1

PRE-FIX METHOD - the attack MUST succeed here, or this harness proves nothing
  PASS  pre-fix: an AGENT ends a colleague's sessions   [status=200 destroyed_for="u-other-a"]
  PASS  pre-fix: a company ADMIN reaches into ANOTHER company   [status=200 destroyed_for="u-other-b"]
  PASS  pre-fix control: a person ends their own other sessions   [status=200 logOutUser_calls=1 msg="Logged out successfully"]

PATCHED METHOD - allowed cases
  PASS  ALLOW  a person ends their OWN other sessions (the Security screen flow)   [status=200 logOutUser_calls=1 msg="Logged out successfully"]
  PASS  ALLOW  a person ends ALL of their own sessions   [status=200 logOutUser_calls=1 msg="Logged out successfully"]
  PASS  ALLOW  a company ADMIN ends a colleague's sessions, same company   [status=200 logOutUser_calls=1 msg="Logged out successfully"]
  PASS  ALLOW  a platform GLOBAL reaches across companies   [status=200 logOutUser_calls=1 msg="Logged out successfully"]
  PASS  ALLOW  an ADMIN whose users.company_uuid is blank, via req.auth fallback   [status=200 logOutUser_calls=1 msg="Logged out successfully"]

PATCHED METHOD - denied cases
  PASS  DENY   an AGENT ends a colleague's sessions   [status=403 logOutUser_calls=0 msg="You can only sign out your own sessions."]
  PASS  DENY   a company ADMIN reaches into ANOTHER company   [status=403 logOutUser_calls=0 msg="You can only sign out people in your own company."]
  PASS  DENY   an unresolvable custom role is not treated as ADMIN   [status=403 logOutUser_calls=0 msg="You can only sign out your own sessions."]
  PASS  DENY   an ADMIN naming a uuid that does not exist   [status=403 logOutUser_calls=0 msg="You can only sign out people in your own company."]
  PASS  DENY   a caller whose own uuid cannot be read   [status=403 logOutUser_calls=0 msg="We could not tell who you are, so nobody was signed out. Please sign in again."]

PATCHED METHOD - the role resolver is unavailable (must fail CLOSED)
logoutPrivilegeGate: could not resolve the caller's role: resolver unavailable (simulated)
  PASS  DENY   require() of the resolver throws   [status=403 logOutUser_calls=0 msg="Your role could not be checked, so nobody was signed out. Please try again."]
logoutPrivilegeGate: could not resolve the caller's role: database unreachable (simulated)
  PASS  DENY   resolveCaller rejects (database unreachable)   [status=403 logOutUser_calls=0 msg="Your role could not be checked, so nobody was signed out. Please try again."]
  PASS  ALLOW  own sessions still work while the resolver is down   [status=200 logOutUser_calls=1 msg="Logged out successfully"]

16 cases, 16 passed, 0 failed
EXIT=0
```

Every denied case asserts three things together: status 403, the right message, and
**`logOutUser` was never called** — so a denial is a denial, not a 403 after the
damage.

### Full test commands and exit codes

| Command | Exit |
|---|---|
| `python3 backend-patches/default-api/patch_logout_privilege_gate.py --check <copy of live bytes>` | 0 — the **old** patcher still fits (see §3) |
| `python3 .../stage1-security-104-131/patch_s1_logout_gate.py <copy of live dist>` | **3** — the other lane's patcher refuses on today's md5 |
| `python3 backend-patches/default-api/patch_logout_privilege_gate_v2.py <copy>` | 0 — dry run, the default |
| `python3 backend-patches/default-api/patch_logout_privilege_gate_v2.py --apply <copy>` | 0 — `39501334…` → `1ed918ab…` |
| `node --check <patched copy>` | 0 |
| `python3 backend-patches/default-api/patch_logout_privilege_gate_v2.py --apply <copy>` (again) | 0 — ALREADY APPLIED, md5 unchanged, no second backup |
| `bash <rollback proof rehearsal on the copy>` | 0 — restored md5 == md5 in the backup's name; marker 0, control 4 |
| `node backend-patches/default-api/tests/test-logout-privilege-gate.cjs <pre> <post>` | 0 — 16/16 |
| `tsc --noEmit` at base commit, before the gate | 2 — 46 pre-existing errors |
| `tsc --noEmit` at base commit, with the gate | 2 — the same 46, output byte-identical |
| `git apply --check .../q2-logout-gate-20260929.patch` (canonical dirty tree) | 0 — hunk at offset +318 |
| `git bundle verify .../q2-logout-gate-20260929.bundle` | 0 — okay |
| `bash backend-patches/default-api/apply-logout-privilege-gate-unified.sh --check` (live host) | 0 — dry run, nothing written |

---

## 8. What has NOT been done

- **Not applied.** The live dist is untouched; its md5 is still `39501334…`.
- **Not restarted, not deployed.** `default-api` is running the old code.
- **Not live-verified.** No real token, no real account, no live 403 and no live
  200. The four-way attack-and-control script is written into the apply wrapper and
  must be run with disposable accounts after any real apply.
- **Not confirmed.** I am the builder. CONFIRMED is the Auditor's word.
- **Not merged.** Nothing near `main`.
- **Source commit not pushed to Bitbucket.** It exists only as a bundle and a patch
  file in `bideptart/mycountrymobile-web`, per the instruction.
- **Tenant database count not measured** — no credentials in this session.
- **The combined order with the other lane's D-1 patcher not tested** — their
  patchers refuse on today's md5.

## 9. What I recommend, and what I need from the owner

1. **Decide who finishes the running-server patch** — the 25 Sep Stage-1 session
   (re-pinned) or me. Not both; we are in the same file.
2. **Take the source commit either way.** It is the only piece that survives a
   rebuild, and no other lane has one.
3. **Let me flag `MCM_POLICYREAD_V1` as a board row** — it is a second dist-only
   patch on this box with no source behind it, and it will vanish the same way.
4. **Approve the apply when you are ready.** The apply, the reload and the live
   verification are three separate yeses.

Which would you like?

---

## Files

All paths absolute.

| File | What it is |
|---|---|
| `/home/ucaas/mycountrymobile-web/.claude/worktrees/agent-a96c113148ca43ba8/backend-patches/default-api/patch_logout_privilege_gate_v2.py` | the re-anchored dist patcher, `--check` by default |
| `.../backend-patches/default-api/apply-logout-privilege-gate-unified.sh` | dry run / apply / reload wrapper for `104.131.68.96` |
| `.../backend-patches/default-api/rollback-logout-privilege-gate-unified.sh` | rollback that asserts the restored md5 against the backup's own filename |
| `.../backend-patches/default-api/tests/test-logout-privilege-gate.cjs` | the 16-case harness, including the pre-fix must-still-be-exploitable cases |
| `.../backend-patches/default-api/q2-src-commit/q2-logout-gate-20260929.bundle` | the source commit, thin bundle on base `97553aba` |
| `.../backend-patches/default-api/q2-src-commit/q2-logout-gate-20260929.patch` | the same commit as a patch file, re-targetable |
| `.../docs/RESTORE-Q2-ON-NEW-BACKEND-2026-09-29.md` | this document |
