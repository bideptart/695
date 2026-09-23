# Lane M — People lifecycle: invite, activate, suspend, restore, delete, transfer

**Work order item 3. URL in scope: `/admin-settings/people`.**

Branch `build/lane-m-people-lifecycle-20260920`, pushed to `origin`.
Commits `bdf60fe`, `584a9aa`, and this document.

**State: CLAIMED / TESTED. Nothing here is CONFIRMED.** Nothing was deployed,
nothing was restarted, no migration was executed, no real person was removed,
suspended or transferred, and no role assignment was changed. Every live read
below is read-only against **104.194.8.181 ("181")**, named per row.

---

## The short version

Of the six lifecycle stages, **four work, one never happens, and one does not
exist at all.**

| Stage | State |
|---|---|
| Invite | PARTIAL — the machinery is complete and the Pending stage never occurs |
| Activate | PARTIAL — everybody lands straight on Active |
| Suspend | MATCH — works, reversible, and until this lane, unaudited |
| Restore | MATCH — 72 hours, and the purge that enforces it really runs |
| Delete | **UNSAFE** — destroys the person's own number's routing |
| **Transfer** | **MISSING** — and the control for it is live and inert today |

**What transfer actually breaks today:** nothing, because it never happens.
The Location dropdown on a person's edit drawer has always been editable, has
always put `site_uuid` into the body it posts, and the server has never read
it. The admin is told "User details updated successfully" and the person does
not move. That is the finding.

---

## Corrections to the work order's known ground

Two of the three things I was told to build on are **no longer true**, and one
is true and worse than stated. Saying so is the point of the row.

### 1. "Soft delete works but nothing purges" — WRONG as of today

The lazy purge in `DeletedUserService` is deployed on 181 and is running.

| Measure | Live value, 181, `mycountrymobile_db`, 20 Sep 2026 |
|---|---|
| Soft-deleted rows | 4,036 (against 149 live — the work order's figures are exact) |
| Removed within the 72-hour window | 1 |
| Removed longer ago than the window | 4,035 |
| **Of those, tombstoned (`email LIKE 'deleted+%'`)** | **4,034** |
| **Of those, phone cleared** | **4,034** |
| Control: live rows with a real e-mail | 149 |

A sample tombstone: `deleted+969e23b520fa+ramandeep.kaur@capanicus.com`, which
is exactly the `deleted+<uuid fragment>+<original>` shape
`DeletedUserService.purgeExpired` writes. So the e-mail IS freed and the
72-hour promise IS enforced.

**The real defect is narrower and still worth a row.** The purge is *lazy and
per-company* — it runs only on add-person, e-mail-validate, list-deleted and
restore, for that one company. One row, in one tenant, removed on
**17 Sep 2026**, is three days past the window and still holds `TEST@gmail.com`
and a real phone number, because nobody in that tenant has touched a
purge path since. A company that never opens its People screen never purges.

- **Status:** PARTIAL. **Missing layer:** persistence (no timed sweep).
- **Evidence:** five-row `UNION ALL` count with a live-row control, against
  `mycountrymobile_db.users` on 181; plus the single offending row selected by
  `deleted_at < NOW() - INTERVAL 72 HOUR AND email NOT LIKE 'deleted+%'`.
- **Dialpad:** "deleted users can be restored for up to 72 hours… After 72
  hours, users are permanently deleted, and all records associated with those
  users will be anonymized." — <https://help.dialpad.com/docs/manage-your-users>,
  read 20 September 2026. *verified Dialpad behaviour.*

### 2. "`removalRouting.ts` excludes the very numbers it protects" — TRUE, and here is the exact mechanism

Live `dist/controllers/UserController.js` on 181, `delete()` from line 756:

- **line 818** — the blanket update, inside the transaction:
  `DIDNumber.update({user_uuid:null, type:"P", forward_call_actions:null, settings:null}, {where:{user_uuid:uuid, company_uuid}, transaction})`
- **line 837** — the protective SELECT, *after* it, in the *same* transaction:
  `... WHERE company_uuid = :company_uuid AND forward_call_actions IS NOT NULL AND forward_call_actions LIKE :needle`

Within that transaction the person's own numbers have just had
`forward_call_actions` set to NULL, so `IS NOT NULL` excludes them. The
`stripExtensionFromNumberRouting` loop therefore protects **only other
people's** numbers that happened to forward to this person's extension. The
leaver's own number loses hours, holidays, greeting, hold music, voicemail,
recording rules and destination.

The blast radius, live on 181:

```
did_numbers, deleted_at IS NULL:
  47 total | 35 with a user_uuid | 46 with routing | 35 with both
```

**35 of 47 live numbers are one removal away from losing everything.** That is
the work order's figure, independently re-measured.

The **control** that makes this a finding and not a guess, and it is
shape-matched rather than merely well-formed: the same SELECT, the same
helper and the same loop **do** work — on numbers that are not owned by the
person. Nothing about the query is broken; the ordering is.

- **Status:** UNSAFE. **Missing layer:** persistence (statement order).
- **The fix is one move, not new code:** run the `stripExtensionFromNumberRouting`
  loop *before* the blanket update, or narrow the blanket update to
  `{user_uuid: null, type: "P"}` and let the helper decide the rest — which is
  what the helper exists for. **Not written here.** Lane J owns
  `personRemovalPlan`; reordering statements inside `delete()` on top of that is
  a collision waiting to happen, and the work order told me to use lane J's
  work, not to rewrite it. **Dependency: lane J.**

### 3. "`profile` still has no guard at `UserController.js:1479`" — TRUE on the live box

Live line 1479 is `obj["profile"] = profile !== null && profile !== void 0 ? profile : null;`

The **control sits four lines below it, in the same function**: line 1484 is
`if (caller_id) { obj["caller_id"] = caller_id; }` and 1487 is
`if (greetings) { obj["greetings"] = greetings; }`. Three adjacent assignments
into the same object; two guarded, one not. So any `/api/user/update` that
omits `profile` clears the person's photo.

Lane A patched this (`fd8e23e`). **It is not deployed.** That is a lane A row,
recorded here because it is load-bearing for every lifecycle write.

---

## Row by row

### M-1 · Invite → Pending

**Status: PARTIAL. Missing layer: none in code — the default never reaches it.**

The machinery is complete and correct: `user_invites` (51 rows on 181) with
`token_hash`, `expires_at`, `accepted_at`; `POST /api/invite/accept`;
`POST /api/invite/resend`; `POST /api/invite/pending`; a Pending tab on the
People screen showing expiry, with a Resend / Re-invite button. `addMember`
sets `status: inviteOnly ? "PENDING" : "ACTIVE"`, where
`inviteOnly = !user.password` (live line 1035).

**But there is not one PENDING person on the entire platform.**

```
users, deleted_at IS NULL, on 181:
  ACTIVE 139 | INACTIVE 9 | SUSPENDED 1 | PENDING 0
  ACTIVE and never signed in: 40
```

The **control**, and it is the same shape — same column, same service family,
a non-default value written by the tenant: **SUSPENDED = 1.** The column takes
tenant-set values and `PersonStateService` writes them. So `PENDING 0` is a
real zero, not a column nobody writes.

*Reasonable inference, not verified:* the Add-people form only recently began
defaulting to "Send them an invite link"
(`password_type: 'email'`); its own source comment says it previously opened on
`'common'`, i.e. admin-typed password, which produces `inviteOnly = false` and
an immediately-ACTIVE person. The 40 never-signed-in ACTIVE people are
consistent with that. I have not proved it and do not claim it.

**Dialpad**, <https://help.dialpad.com/docs/add-remove-team-members> and
<https://help.dialpad.com/docs/manage-your-users>, both read 20 September 2026:
- *verified*: the admin list lands on "Active or Pending Users" by default.
- *verified*: users who have not accepted show as **Invited**; "Pending" is
  reserved for the account creator / first user.
- *verified*: an invite is resent from Options → Admin → Resend Invite.
- *verified, and Unified does not do this*: if a user never accepts and the
  account stays pending, deleting it is **immediate and permanent** — the
  number and account "will be permanently deleted immediately and cannot be
  restored". Unified gives a never-accepted invitee the same 72-hour window as
  a real employee, which is harmless but is a divergence.

**Unresolved question:** how long a Unified invite is good for. `expires_at`
exists per invite; no product rule states the interval, and the People screen
renders whatever the row says. The signup OTP window is ten minutes and is a
different thing entirely — do not confuse them.

**Remaining work:** confirm the Add-people default reaches production, then
re-measure `PENDING`. If it stays zero, the Pending tab is decoration.

---

### M-2 · Accept → Active

**Status: UNVERIFIED.** `POST /api/invite/accept` exists and
`dist/controllers/InviteController.js` contains no literal `ACTIVE`, `PENDING`
or `EXPIRED` — the status flip, if it happens, is inside a service. With zero
PENDING rows on the platform there is nothing live to observe, and proving it
needs the disposable account this lane was not given. **Stated as unverified
rather than guessed.** Written as check 1 of the unfired suite.

---

### M-3 · Suspend and restore (reactivate)

**Status: MATCH, with one gap this lane closed. Missing layer: audit trail.**

`PersonStateService` on 181 is deployed, complete and good work: four states
(PENDING / ACTIVE / SUSPENDED / REMOVED, the last derived from `deleted_at`),
the ENUM widened on first use because migrations are not reliably run here,
every session destroyed at suspend, the phone registration kicked
(`RegistrationKickService`), queue membership handled
(`QueueMembershipService`), and reversible in one click. `EXPIRED` and
`INACTIVE` are shown to the tenant as "Suspended", which is what they do to
the person.

Authorisation is decided in `helpers/roleGuard.ts` on the **resolved system
role**, never the free-text `users.role`. **Verified, not weakened:** only an
ADMIN may grant ADMIN, and any ADMIN is refused delete and suspend outright.
Lane M changed none of it.

**The gap: none of it was recorded.** `dist/routers/personStateRoute.js`
mounts no audit middleware, so suspending a colleague, switching them back on,
or ending every session they have, left nothing behind.

Two controls, both shape-matched:
1. **Eight routers in the same `dist` mount `AuditTrail`** — `didRoute`,
   `mediaRoute`, `numberRoute`, `rolesRoute`, `sipDeviceRoute`, `siteRoute`,
   `siteRoute.candidate`, `userRoute`. `personStateRoute` is not one of them.
2. **`company_audit_logs` on 181 holds live rows written by that middleware**:
   `people.add` 22, `people.update` 44, `people.remove` 4, `people.role.bulk` 3,
   `people.caller-id` 48. The middleware works.

And the sharpest part: **a rule for this router was already written and has
never fired.** `PEOPLE_RULES` contains
`{ method: "POST", path: P("/sign-out/:uuid"), action: "people.sign-out", … }`,
and `P` builds an exact match on the express route path, so it would match
`personStateRoute`'s `/sign-out/:uuid` precisely. It sits in the array mounted
on `userRoute`, which has no such route. `people.sign-out` has zero rows.

`inviteRoute.js` mounts no audit middleware either — so resending an invite is
also unrecorded.

**Built:** `backend-patches/default-api/patch_person_state_audit.py`
— adds `people.suspend` and `people.reactivate` to `PEOPLE_RULES`, and mounts
`AuditTrail(PEOPLE_RULES)` on `personStateRoute` **before** the routes, which
the middleware's own comment requires.

**Rehearsed, not deployed.** On copies of the two live files, fetched by `scp`
from 181 (`AuditTrail.js` md5 `3fec0fc6…`, `personStateRoute.js` md5
`156f95ec…`):

| Step | Result |
|---|---|
| `--check` | `would apply` for both — so both anchors match the live files |
| run 1 | `applied`, one timestamped backup each |
| `node --check dist/middlewares/AuditTrail.js` | exit 0 |
| `node --check dist/routers/personStateRoute.js` | exit 0 |
| run 2 | `already applied` for both |
| backups after two runs | **exactly one each** — the second run wrote nothing |

Source twins in the same change:
`backend-patches/default-api/person-state-audit/src/routers/personStateRoute.ts`
(whole file) and `…/src/middlewares/AuditTrail.PEOPLE_RULES.ts` (the array
only — `AuditTrail.ts` is shared with other lanes and a whole-file twin here
would let the next lane's edit be silently reverted).

**Genesys, for a feature Dialpad lacks.** Dialpad has no documented standalone
per-user suspend; deactivation flows from the directory (their guidance is to
let SCIM suspend the account when the IdP user goes). Genesys Cloud does have
deactivate, and **deactivating a user removes their roles**, which its own
developer forum describes as making deactivation effectively non-reversible —
<https://developer.genesys.cloud/forum/t/deactivating-users-now-removes-their-roles/26309>,
read 20 September 2026. **Unified-specific decision, and the better one:**
Unified's suspend keeps the role and is genuinely one click to undo. Recorded
so nobody "aligns" it later.

**Remaining work:** deploy the patch (owner approval), then fire check 1 of the
unfired suite.

---

### M-4 · Delete with a recovery window

**Status: UNSAFE (the routing destruction, M-2 of the corrections above) /
MATCH (the window itself).**

The window works. `listDeleted` purges first, filters tombstones, and returns
`restore_until`; `restore` refuses with 410 past the window and 409 when there
is no licence; the Removed tab shows it. 4,034 tombstoned rows prove the purge
runs.

Two behaviours worth stating plainly, both already documented in the service's
own comments and neither a defect:

- **Restore does not put routing back.** The routing was cleared on *other
  people's* records and there is no copy of it. An admin restoring somebody
  rebuilds their call rules by hand.
- **A freed number goes to Unused / Reserved numbers and stays on the bill.**
  The People screen's Reserved-numbers tab shows it, and
  `removal-impact.ts` says it in words. *This matches Dialpad*: "when an admin
  deletes a user or removes a previously assigned number… the number goes into
  your Reserved Pool" — <https://help.dialpad.com/docs/manage-your-users>,
  read 20 September 2026. *verified Dialpad behaviour.*

**Missing layer:** persistence (the statement order at line 818).
**Dependency:** lane J owns `personRemovalPlan`; the reorder belongs with it.
**Remaining work:** the reorder, then check 5 of the unfired suite, which is
written to fail today and pass afterwards.

---

### M-5 · Transfer — between offices

**Status: MISSING. Missing layers: API, persistence, authorization surface,
audit trail, test coverage. The UI layer exists and is inert.**

This is the lane's headline.

**The screen already tries.**
`src/pages/admin-settings/people/update-forwarding/index.tsx:443` builds the
save payload for a person and includes:

```ts
...(basic?.site?.value ? { site_uuid: basic.site.value } : {}),
```

**The server has never read it.** Live `UserController.js:1469` destructures
the whole of what `update` will honour:

```js
let { first_name, last_name, profile, job_title, settings, greetings,
      caller_id, role_uuid = null, custom_role_uuid = null,
      call_forwarding } = req.body;
```

`site_uuid` is not there. The write at line 1583 is built from `obj` plus
`notification_settings`, so the office is discarded and the reply is still
`"User details updated successfully"`.

**The control, and it is the same shape — same column, same file, a write path
that does work.** `site_uuid` is not a field this codebase has forgotten:

- it is a SELECT attribute in this very file at lines 142, 329, 624 and 664 —
  the server reads it back happily;
- it is accepted and written on the **create** path: `addMember` destructures
  it at line 1011 and writes it at line 1116;
- it is in `UserValidator` at lines 93 and 115 — `createUserValidatorAdmin`
  and `createUserValidator`, **both create validators**. There is no update
  validator at all.

So the column is live, readable, and settable exactly once: when the person is
added. A zero here is a real zero.

**SCIM cannot do it either.** `ScimService` creates with
`site_uuid: auth.site_uuid` — the token's own office, with no way for an IdP to
choose per user — and its PATCH mapper handles `active` and does not handle
site. Same-shape control: `active` **is** in that mapper and **does** work
(line 139 calls `PersonStateService.suspend`/`reactivate`), so the mapper
exists and functions; site is simply absent from it. An IdP that moves somebody
between offices cannot express it.

**And writing one column would not be a transfer.** Three other rows carry an
office of their own, none derived from the person's:

| Table | Database | Live count on 181 |
|---|---|---|
| `did_numbers.site_uuid` | central `mycountrymobile_db` | 47 of 47 live numbers carry one |
| `sip_devices.site_uuid` | central `mycountrymobile_db` | 9 of 12 |
| `call_history.site_uuid` | **each tenant DB** (`mcm_*`), 83 of them | per call |

Note the last one deliberately: `users` is central and `call_history` is not,
so a query for either against the wrong database returns zero and looks like a
finding. Both were read from the right one.

**How many customers this affects:** 9 of 82 tenants have more than one office
(`sites`, grouped by `company_uuid`, `HAVING COUNT(*) > 1`). 146 of 149 live
people carry a `site_uuid`.

**What site_uuid actually drives**, so "it is only a label" cannot be claimed:
`AdminScopeService`, `SettingsHierarchyService` and `SitePolicyService` all
read it on 181. A person's office decides which settings they inherit and what
an admin scoped to a location can see.

**Built:** `src/lib/person-transfer.ts` — the transfer **plan**, not the write.
Pure, 75 assertions, wired into `test:core`. It says what moves, what stays,
what does not survive, and what stops the move; and `buildTransferWrite` names
every row a transfer must touch in one tested place, returning `null` for a
blocked plan so a refused move cannot become a request by accident. Every
product rule in it is labelled *verified* / *decision* / *open* with its source
and date.

**Dialpad**, <https://help.dialpad.com/docs/manage-your-users>, read
20 September 2026:
- *verified*: a transferred user "keeps the license, phone number, and settings
  they had previously, with no other change to the user's account besides the
  office they are associated with".
- *verified*: transferring to an office **in a different country** removes the
  local and fax numbers assigned to that user and assigns a new number in the
  new office's country; the licence is unchanged.
- *verified*: cross-border transfer is only possible when the two offices are
  on the same price level.
- *verified*: it is a Company Admin action on Premium / Advanced (or legacy
  Pro / Enterprise).

- *Unified-specific decision*: re-stamp the number's and the device's own
  office so the three rows agree. Dialpad does not document this because it
  does not expose a number's office as a separate field.
- *Unified-specific decision*: a cross-border transfer **releases** the number
  and does **not** auto-buy a replacement. A silent purchase inside an action
  nobody called a purchase is not something this platform should do. The plan
  says the person will have no number until one is given to them, and that the
  released number stays on the bill.
- *Unified-specific decision*: desk phones default to **staying**. A handset
  bolted to a desk in London does not fly to Leeds; the admin names the ones
  that are physically going.
- *Unresolved question*: historic `call_history` rows keep the office they were
  stamped with, so per-office reports for past months do not change. Dialpad
  does not document this either way. Stated in the plan rather than guessed.

**Built: the screen stops lying.** The Location select in the person edit
drawer is now read-only and says so, with the reason in the note beneath it and
the evidence in a comment above it. The unused `isSiteDisabled` prop went with
it — nothing passed it, and it only offered a way to switch the honesty back
off. The value still hydrates and is still carried through the save untouched,
so nothing about the request changed.

**Remaining work, in order:**
1. `update` (or, better, a dedicated `POST /api/person/transfer/:uuid`) accepts
   an office, guarded by `RequireAdminRole` + `RequireInScope`, inside a
   transaction that also re-stamps `did_numbers` and the named `sip_devices`.
2. An audit rule, `people.transfer`, on the router that carries it.
3. The transfer dialog on the People screen, driven by `planTransfer`.
4. Check 4 of the unfired suite, written to fail today.

**Dependency:** lane B and lane I own Locations and the Location tier. The
transfer endpoint writes `sites`-adjacent rows and should be reviewed by
whoever owns them.

---

### M-6 · Groups and queues on a move

**Status: SOURCE ONLY.** `planTransfer` models it — a queue or group that
belongs to the old office is flagged as something the person loses, a queue at
the destination is not flagged, and a company-wide queue with no office is not
flagged. None of it is enforced anywhere, because nothing performs a transfer.
`ring_groups` lives in each tenant database and carries no `site_uuid` of its
own, so office-scoped groups are a shape the data does not yet have.
**Unresolved question**, and it is the owner's: should a group belong to an
office at all, or to the company?

---

## Tests

`tests/person-transfer-test.cjs` — **75 assertions, 0 failures**, all nine
categories. Wired into `scripts/test-core-regressions.mjs`, so it is part of
`npm run build`, not a file somebody has to remember to run.

| Category | What it pins |
|---|---|
| allowed | ADMIN / MANAGER / SUB-ADMIN may move somebody; number and extension carry; **with AGENT as the control, so the loop is not passing vacuously** |
| denied | AGENT blocked; a plan without multi-office blocked; a removed person blocked and told to restore first |
| wrong company | a foreign office is not silently treated as "same office" — the division of labour with the server's tenant filter is pinned so nobody later silences it here and calls it handled |
| wrong office or group | already-at-that-office blocked; memberships at the old office flagged; the destination's own queue **not** flagged; a company-wide queue **not** flagged |
| missing permission | an empty role and an absent role both fail closed, as `roleGuard` does |
| **stale / concurrent save** | a target with a label and no uuid is refused outright, and yields no write — the exact shape that has emptied fields on eleven screens; a person who arrived without their office can still be moved and the unknown office is not named as a real place; two concurrent plans stay distinct |
| empty / default | no person, no target, a person with nothing; a **blank country counts as the same country**, so a working number is never released over missing reference data |
| **failure and recovery** | cross-border release names where the number went, that the person now has none, and that it still costs money; a price-level mismatch blocks **before** anything is released, and yields no write at all |
| audit evidence | every line carries a stable code and level (so an audit row quotes the code, not prose that will be reworded); the write lists every kind of row it touches; **no line leaks a column name at the reader** |

`backend-patches/tests-live/people-lifecycle-unfired-test.sh` — the six
destructive proofs, **unfired**. It refuses with exit 3 unless
`LANE_M_I_MEAN_IT=yes-destructive` is set, names the disposable account each
check needs, and carries a shape-matched control for every absence check
(including one that downgrades a "fail" to a "skip" when the control is also
zero, because then the query is wrong and the finding is worthless).
`bash -n` clean; the refusal was exercised.

---

## Gates

Each measured **alone**, no pipe, into a writable log in the session
scratchpad. From the worktree at
`/home/ucaas/mycountrymobile-web/.claude/worktrees/agent-af21340ba660d6c62`.

| Gate | Command | Exit | Evidence |
|---|---|---|---|
| Core regressions | `npm run test:core` | **0** | `person-transfer: 75 passed, 0 failed`; `person-profile-fields: 32 passed, 0 failed`; "Core regression gate passed against freshly compiled source." |
| Types | `npx tsc -b` | **0** | log file zero bytes |
| Bundle | `npx vite build --outDir <scratchpad>/dist-lane-m --emptyOutDir` | **0** | `✓ built in 49.96s`; `index.html` and `assets/` present |
| Lint (targeted) | `npx eslint src/lib/person-transfer.ts src/…/basic-information/index.tsx` | **0** | no output |

---

## Files

Frontend
- `src/lib/person-transfer.ts` — new
- `tests/person-transfer-test.cjs` — new
- `scripts/test-core-regressions.mjs` — the new module and test added to the gate
- `src/pages/admin-settings/people/update-forwarding/basic-information/index.tsx` — the Location control made honest

Backend, **not deployed**
- `backend-patches/default-api/patch_person_state_audit.py`
- `backend-patches/default-api/person-state-audit/src/routers/personStateRoute.ts`
- `backend-patches/default-api/person-state-audit/src/middlewares/AuditTrail.PEOPLE_RULES.ts`
- `backend-patches/tests-live/people-lifecycle-unfired-test.sh`

Documentation
- `docs/LANE-M-PEOPLE-LIFECYCLE-2026-09-20.md` — this file

**Stale document found on the way:** `backend-patches/people-roles/README.md`
opens "**NOT DEPLOYED.**" and cites `mcm-new`, which `docs/PLATFORM-MAP.md`
records as `142.93.121.121` — **retired since 17 September, do not test against
it**. That bundle IS on
181: `removalRouting.js`, `DeletedUserService.js`, `PersonStateService.js`,
`RoleResolverService.js`, `RoleGuard.js` are all present, and `default-api`
(pid 3205044, 3 h uptime) started **after** every one of them (18 Sep 13:37,
11 Sep 07:02, 3 Sep 11:51), so they are in the running process. Left for the
Auditor rather than edited: it is not this lane's document.

---

## What I did not do, and why

- **Did not reorder `UserController.delete`.** It is the biggest single defect
  in this area and it belongs to lane J's `personRemovalPlan`. Two lanes in one
  function is how this project loses work.
- **Did not write the transfer endpoint.** Building a write path for a verb the
  product has never had, without a disposable tenant to prove it against and
  without lane B's review of the `sites` side, would be a claim rather than a
  build. The plan, the tests and the honest screen are what can be proved today.
- **Did not touch role assignments, and did not weaken `decideRoleChange`.**
  Verified it: only ADMIN grants ADMIN, and any ADMIN is refused delete and
  suspend.
- **Deployed nothing, restarted nothing, executed no migration**, and removed,
  suspended or transferred no real person.

**Status: CLAIMED / TESTED. The Auditor decides whether any of it is CONFIRMED.**
