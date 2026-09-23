# Audit — account & people truth lane (MA-1, MA-3, MA-5, MA-6, PE-4, PE-7)

**Auditor.** Independent. Built nothing, changed no product code, no patch and no
config. Nothing in this lane is deployed and nothing was written to any host.

**Subject.** `build/account-people-truth-20260921`, tip `585f3bcb`, diffed against
merge-base `c310d42d` (39 files, +7211/−156, 7 commits).

**Freshness cutoff: 2026-09-21 10:10 UTC.** Every reading below was taken
between 09:40 and 10:10 UTC on 21 September 2026. Nothing is reported at a state
it held earlier. Anything read after this line goes in a needs-retest bucket.

**Hosts.**
* `215` (`134.119.214.215`) — this machine, the frontend source, all builds and
  all patcher exercises.
* `181` (`104.194.8.181`, `hostname` = `reliablesite`, `hostname -I` confirms
  the address) — live API. **Read-only throughout**: `cat`, `grep`, `md5sum`,
  `sed`, `SELECT`/`SHOW`, and two scripts piped over stdin. No file was created,
  no service touched, nothing left behind.
* Running process under audit: `default-api` **pid 3205044**, started
  **Sun 20 Sep 2026 07:46:18 UTC**.

---

## 1. The one sentence worth reading first

**The builder corrected an honesty label on three screens and overshot in the
opposite direction.** PE-7 exists because three screens said the opposite of the
server. Two of those sentences are now right. The third — the one on Roles and
on the capability matrix — now claims enforcement across seven named areas, and
**five of the seven do not refuse anybody today**. On the live host, **100 of 120
permission call sites never refuse**, and **37 of 44 permission keys have no
enforcing call site at all**. A screen that overstates a lock is the exact defect
PE-7 was opened to close, so PE-7 goes back to the builder.

This is not a pattern across the lane. It is one measurement, reused in one
sentence, and everything downstream of it inherits the error.

---

## 2. Summary

| Claim | State | Why |
|---|---|---|
| MA-1 notification writes take the person from the token | **CONFIRMED** | Re-derived on the live bytes, with the control the builder named and a second writer they did not |
| MA-3 one URL tree, twins redirect, Video has a menu row | **OPEN** | The Video menu row is gated on a different object from its route; for a non-admin the row can be hidden on a screen the route admits |
| MA-5 rebased save, two tabs both survive | **OPEN** | The documented case works. Two adversarial cases lose the other tab's change silently — array reorder, and a normalised untouched key |
| MA-6 pronouns real, shown only when set | **OPEN** | Column, escaping, length and two of three surfaces confirmed. The card does not render them |
| PE-4 invites, badge, role refusal, honest Revoke | **OPEN** | Report numbers all re-derived and exact; token invalidation is genuinely real. The flip instruction points at a package that does not exist |
| PE-7 three screens corrected against the server | **OPEN** | The Roles sentence overstates enforcement for five of the seven areas it names |
| Patcher (`apply-dist.sh`) | **CONFIRMED with one defect** | Passed every probe including the wrong-block reproduction. `--rollback` restores partially before refusing |

Gates, all run on 215 in this worktree with a real `node_modules`
(symlink to `/home/ucaas/mycountrymobile-web/node_modules`, `tsc` 5.8.3 local):

| Command | Exit |
|---|---|
| `npm run test:core` | **0** |
| `./node_modules/.bin/tsc -b --force` | **0** (zero bytes of output) |
| `./node_modules/.bin/vite build --mode unified --outDir <scratch>` | **0** (`✓ built in 46.84s`) |

**Control for `tsc`** — the brief warns that a fetched `tsc` exits 0 against
nothing. `./node_modules/.bin/tsc --noEmit --strict <scratch>/bad.ts` on a file
holding `const n: number = 'not a number';` returned
`error TS2322: Type 'string' is not assignable to type 'number'.`, **exit 2**.
The compiler that returned 0 is the compiler that catches errors.

---

## 3. The fixtures are the live bytes — the control under everything else

Before anything else, on 181:

```
md5sum /var/www/prod/default-api/dist/controllers/UserController.js \
       /var/www/prod/default-api/dist/routers/{authRoute,inviteRoute,userRoute}.js
```

| file | 181 today | `tests/fixtures/MD5SUMS` |
|---|---|---|
| `controllers/UserController.js` | `b346ec06…8aa4d` | same |
| `routers/authRoute.js` | `278d6d8d…d40c8` | same |
| `routers/inviteRoute.js` | `02c5e801…9c1189f` | same |
| `routers/userRoute.js` | `ac41dd7e…a952` | same |

`md5sum -c MD5SUMS` in the fixture directory: 4 × `OK`, **exit 0**. So every
reading taken from a fixture below is a reading of 181's running bytes.

---

## 4. MA-1 — **CONFIRMED**

**Host: 181.** `dist/controllers/AuthController.js`, read live.

`updateUserSetting` opens at **:4048**. The person is taken once, at **:4057**,
`const user = req?.auth`. All three writes use it and nothing else:

* **:4078** `User.update({ notification_settings: flat }, { where: { uuid: user?.uuid } })`
* **:4088–4094** `User.update({ caller_id: … }, { where: { uuid: user?.uuid } })`
* **:4096–4102** `User.update({ [key]: requestData.value }, { where: { uuid: user?.uuid } })`

**Control, the builder's.** `AuthController.logOutUser` at **:4110**, thirty
lines down the same file, destructures `user_uuid` **out of the body** (:4112)
and builds `whereCond = { user_uuid: normalizedUserUuid }` (:4114). A
body-trusting handler in this file looks like that and `updateUserSetting` does
not, so the finding is a real finding and not a grep that missed something.

**The question the brief asked that the builder did not: are there other
notification-preference writers?** I surveyed every service under
`/var/www/prod/*/dist` for `notification_settings`. **Control for the survey**:
the identical loop counting `require` returned 56–1369 per file, so the scope and
the reader both work. Result — one further writer, and it is safe:

* `UserController.upateNotificationSettings`, routed as
  `PUT /api/user/update-settings/` (`routers/userRoute.js:50`, `AuthMiddleware`
  only). It takes `const { uuid } = req.auth` and writes `where: { uuid }`.
  The body never chooses the row.
* `UserController.update` (`POST /api/user/update/:uuid?`) writes the column but
  copies the target's existing value, scoped `where: { uuid, company_uuid: userData?.company_uuid }`.
* `tenant-api/dist/helpers/notificationSettings.js` is a 199-line shaping helper.
  `chat-api`, `sms-api`, `notification-api`, `security-api` reference the column;
  none writes it from a body-supplied identifier.

No backend change was needed for MA-1 and none was made. The wiring on the screen
(`src/pages/settings/notification/index.tsx`) now sends through `useRebasedSave`
and `checkPersonScope` runs on the built body every attempt.

---

## 5. MA-3 — **OPEN**

Verified by walking the router source on 215, not by trusting the table.

**What holds.**
* `/admin-settings/account/*` is canonical; `src/router/index.tsx:840–920` renders
  `profile`, `preferences`, `phone`, `notifications`, `video`, `greetings`,
  `media/*`, `security`.
* Every `/settings/*` twin is generated from one table
  (`ACCOUNT_URL_TWINS`, 11 rows) so a screen cannot be added to one tree and
  forgotten in the other; `tests/account-url-tree-test.cjs` reads the router
  source and is in `npm run test:core`.
* `LegacyRedirect` carries `search` and `hash` across (`src/router/legacy-redirect.tsx`),
  which plain `<Navigate to="/fixed/string">` did not.
* `{ path: '*', element: <LegacyRedirect to={ACCOUNT_TREE_FALLBACK}/> }` catches
  anything unlisted → Profile, instead of the old out-of-shell "not found".
* **No redirect loop and no bounce into a guarded page for the open screens.**
  `/admin-settings` itself has no guard (`src/router/index.tsx:634–637`,
  `element: <AdminSettings />`, no `ProtectedRoute`), so Profile, Preferences,
  My Phone, Notifications and Security are reachable by every signed-in person
  exactly as intended. Every redirect chain I followed terminates on a rendered
  screen: `/settings/media/type-prompt` → `/admin-settings/phone/media/prompts`,
  which exists at `src/router/index.tsx:1342–1352`.

**Defect MA-3-a — the Video menu row is gated on a different object from its
route.** `src/pages/admin-settings/sidebar/index.tsx:134–136`:

```
visible:
  Boolean(features?.plan_features?.video?.IS_SHOW) &&
  Boolean(features?.plan_features?.video?.action?.view),
```

The route reads the plan gate from a different place —
`src/router/protected-route.tsx`: `resolve(companyFeatures.plan_features, guard?.feature)`
for `video.IS_SHOW`, and `resolve(features.plan_features, guard?.permission)`
for `video.action.view`. And in `src/hooks/rbac.tsx:65–69` those two objects are
**not the same for a non-administrator**:

```
const planFeatures = IS_ADMIN ? companyPlanFeatures : rolePlanFeatures;
features:        { plan_features: planFeatures }        // role tree for non-admins
companyFeatures: { plan_features: companyPlanFeatures } // always the company plan
```

So for a non-admin whose role tree grants `video.action.view` but carries no
`IS_SHOW` key, the route admits them and **the menu row is hidden** — a routed,
unreachable-by-clicking Video screen, which is the precise fault MA-3 was opened
to fix, surviving for the population most likely to hit it. It fails in the safe
direction (no row that opens a refusal), which is why this is a bounce and not an
alarm. Severity **medium**. Reproduce: sign in as a non-admin on a
`video.IS_SHOW` plan with `video.action.view` in the role tree; open
`/admin-settings/account/video` directly — it renders — then look at the My
Account menu — no Video row. `sidebar/index.tsx` is only ever handed `features`
(`admin-home/index.tsx:40`, `sidebar/index.tsx:464`), so closing this needs the
call signature, not a one-word change.

**MA-3-b (low).** `LegacyRedirect` preserves query and hash but not sub-path. It
does not bite today — the only twins with depth are the three `media/type-*`
rows, all enumerated. Any nested account path added later under the canonical
tree will silently land on Profile from the legacy tree.

---

## 6. MA-5 — **OPEN**

Verified by driving the builder's own module. I bundled
`src/lib/account-concurrency.ts` with the project's `esbuild` (the same flags
`scripts/test-core-regressions.mjs:53–58` uses) and ran an adversarial harness
against it: **12 passed, 2 failed, exit 1**.

**Control first (it passes, so the harness works).** Two tabs, different keys:
tab B sets `voicemail_pin` to `9999`, tab A turns `transcription` off.
`planColumnSave` returns `voicemail_pin: "9999"` **and** `transcription: false`.
Both survive. The honest limit the builder states — same key, last writer wins —
is real and correctly documented.

**Also confirmed by attack:** a `null` the other tab deliberately wrote is **not**
resurrected; a key the other tab **deleted entirely** stays absent; the 409 retry
is bounded at two sends total (`decideRetry` for attempts 1..6 →
`[true,false,false,false,false,false]`, `CONFLICT_RETRY_LIMIT` = 1) so there is
no retry loop; a 422 and a 500 are never retried; `readRecordVersion` returns
`null` on today's live `/api/user/info` shape and the timestamp on the patched
shape.

**Defect MA-5-a — an array-valued key reordered loses the other tab's change.**
`src/lib/account-concurrency.ts:editedOwnedKeys` decides "edited" by
`!deepEqual(before[key], proposed[key])`, and `deepEqual` is canonical JSON with
**object** keys sorted — array order is meaning. Reproduction:

```
loaded   international_calling = ["GB","US"]
fresh    international_calling = ["GB","US","IN"]   // the other tab added IN
proposed international_calling = ["US","GB"]        // this tab only reordered
→ edited = ["international_calling"], value = ["US","GB"]   // IN is gone
```

**Defect MA-5-b — a normalised untouched key clobbers the other tab, silently.**
The module's own `IsolationReport` comment concedes "a payload builder may
legitimately normalise a stored shape on its way past", yet `editedOwnedKeys`
counts normalisation as an edit. Reproduction:

```
loaded   transcription = "true"   (stored as text on the row)
fresh    transcription = "false"  // the other tab genuinely turned it off
proposed transcription = true     // this tab never touched it; the form rehydrated it
→ edited = ["transcription","dnd"], changedElsewhere = []
→ value.transcription = true      // the other tab's change is overwritten
```

`changedElsewhere` is empty because `transcription` is one of this screen's own
keys, so the person is told nothing at all. That is the MA-5 bug surviving inside
the MA-5 fix. Severity **medium**: it needs a payload builder that normalises,
and on today's Notifications screen the one hard-coded block (`forgot_password`)
is identical in both tabs so nothing diverges — but Preferences owns eight keys
and the guarantee is stated without this caveat.

**Server half — `if_updated_at`.** Additive as claimed:
`IfUpdatedAt.js` returns `next()` on a body with no `if_updated_at`, so every
existing caller is untouched. `sameVersion` compares to the second and
**allows** when either side is unparseable — fail-open, which is the right
direction for a concurrency check and the opposite of the deliberately
fail-closed `PermissionGuard`. The declared precision limit is real and I
confirmed the column on 181: `SHOW COLUMNS FROM users LIKE 'updated_at'` →
`datetime`, `DEFAULT_GENERATED on update CURRENT_TIMESTAMP` — **no fractional
seconds**, so two writes in the same second are indistinguishable and the second
is not refused. `profile_version` is `bigint unsigned NOT NULL DEFAULT 1` and
exists, as claimed. Nothing on screen calls this a lock.

**Defect MA-5-c (HIGH) — how dangerous the missed hand step is.** The builder
declares hand step 3 (the joi key) and step 4 (the route lines). I judge step 3
**worse than the README says**, in two ways.

*It is not a 400, it is a 422*, and the browser does not recognise it.
`dist/middlewares/validator.js` on 181 answers `res.status(422)` on a schema
error. `src/lib/account-concurrency.ts:isVersionConflict` treats **only 409** as a
conflict, so a 422 surfaces as a generic error toast and the save is lost.

*It does not need hand step 4 to fire.* The live route is
`authRoute.post("/update-user-setting", validate(updateUserSettingValidation), AuthMiddleware, …)`
— **the validator runs first**, before anything the patcher would mount. And
`exports.updateUserSettingValidation` (`dist/validators/AuthValidator.js:206–216`)
is a bare `joi.object({ key, value })`; joi's default is `allowUnknown: false`
and there is no `allowUnknown` anywhere in that file. So applying the patcher's
`version` step **alone** — which adds `"updated_at"` to `/api/user/info` — is
enough: the browser starts finding a version, starts sending `if_updated_at`, and
every opted-in save 422s at the validator.

Blast radius, measured: three call sites send it, all to
`/api/update-user-setting` — `src/pages/settings/general/index.tsx:112` (Preferences
save), `:134` (the Preferences voicemail-PIN save), and
`src/pages/settings/notification/index.tsx:64` (Notifications save). **Every
user, both screens, all saving.** It fails loudly and immediately rather than
silently, and `--rollback` undoes it cleanly, which is what keeps this at high
and not critical. The patcher prints the warning after the fact; it does not
refuse. A `version` step that grepped `AuthValidator.js` for `if_updated_at`
before inserting the attribute would close this — I have not made that change.

---

## 7. MA-6 — **OPEN**

**Host: 181, `mycountrymobile_db` on `127.0.0.1:3306`, SELECT/SHOW only.**

* `SHOW COLUMNS FROM users LIKE 'pronouns'` → `pronouns varchar(40) YES NULL`.
  **Control**: the same query for `job_title` → `job_title varchar(30)`; for
  `definitely_not_a_column` → nothing. The column is really there and the reader
  really discriminates.
* 6 rows carry a value: `He` ×3, `he/him` ×2, `zxsx` ×1.
* **Length.** Capped in the browser at `PRONOUNS_MAX` via yup
  (`src/pages/settings/basic-info/index.tsx:51–54`), and the comment names
  `varchar(40)` as the reason. Matches the column.
* **XSS.** `src/pages/directory/people.tsx:930` and `:1314` render
  `{row.pronouns}` / `{open.pronouns}` as React text children. No
  `dangerouslySetInnerHTML` anywhere near them. The junk value `zxsx` on 181
  would render as text. Safe.
* **Only when set.** Both sites are `row.pronouns ? … : null` — no empty
  brackets, no dash. Correct, and the drawer comment gives the right reason
  (pronouns are the person's own, so "none" is a complete answer).
* **`/api/user/list` does not select it until the patch.** Confirmed: the
  `pronouns` attribute insertion is the patcher's `pronouns` step and is not
  applied. `people-rows.ts:144` says so in place. Until then every row is empty
  and nothing is drawn, which is honest.

**Defect MA-6-a — the card does not show pronouns.** The claim is row, card and
drawer. Row (`people.tsx:926–932`) and drawer (`people.tsx:1311–1316`) are there.
`src/pages/directory/favourites.tsx:80–100` builds its rows from the same
`PersonRow` and carries `name`, `jobTitle`, `department`, `extension`, `phone`,
`email`, `presence` — and no `pronouns`. **Control**: `jobTitle`, which lives on
the same `PersonRow`, *is* mapped there at `:91`, so the search scope is right
and the absence is real. `grep -rn pronouns src/pages/directory/people.tsx`
returns exactly the four lines above and nothing else. Severity **low**.

---

## 8. PE-4 — **OPEN**

**The numbers: re-derived, not accepted.** I piped
`scripts/report-invited-but-active.cjs` to `node -` on 181 from
`/var/www/prod/default-api` (so `mysql2` resolves) with
`--env /var/www/prod/default-api/.env`. It printed
`Read at 2026-09-21T10:07:35.200Z. NOTHING WAS WRITTEN.`

| figure | builder | my run | my own independent `SELECT` |
|---|---|---|---|
| users | 4189 | **4189** | 4189 |
| user_invites | 58 | **58** | 58 |
| ACTIVE, never signed in | 39 | **39** | — |
| Active with unaccepted invite | 2 | **2** | — |
| CONTROL: same join, accepted | 8 | **8** | — |
| already PENDING | 2 | **2** | — |

Every figure matches. The control returns 8, so the 2 is a real 2 and not a
broken join. The script refuses `--apply/--fix/--migrate/--write/--update` with
exit 2 by construction and has no write path.

**Revoke is genuinely absent, with its control.** Live
`dist/routers/inviteRoute.js` (md5-verified above) mounts exactly four:
`inspect`, `accept` (public, `RateLimit`), `resend` and `pending` (both
`AuthMiddleware` + `RequireAdminRole`). **`resend` IS there** — so the zero for
`revoke` is a real zero.

**Token invalidation is real — this is the strongest part of the package.** The
revoke write is `UserInvite.update({ expires_at: now }, { where: { user_uuid, accepted_at: null, expires_at: { [Op.gt]: now } } })`,
every unaccepted row and not just the newest. On live 181
`dist/services/UserInviteService.js`, the accept path honours that in two
independent places:
* `:177` `if (isInviteExpired(invite.expires_at))` — refuses up front;
* `:212` the claim is `UPDATE … SET accepted_at = now WHERE token_hash = ? AND accepted_at IS NULL AND expires_at > now` — an expired row cannot be claimed even in a race.

**Control**: `:83`, `createInvite` already expires the previous link with the
identical `expires_at = now` pattern, and resend works today. So this is not a
status flip the accept path ignores.

**Idempotent**: a second revoke matches no row (`expires_at > now` is false),
`changed = 0`, decision still `{ ok: true }`, reply "There was no live link to
take back. Nothing changed." Correct.

**Rename of an invited person still works** — the control the brief named, and
it is built in deliberately. `PendingRoleGuard.wouldChangeRole` returns `false`
when the body carries the role the person already holds, with the reason stated
at `:78–82`: every caller of `/api/user/update` posts the whole record, so the
role field is present on a save that only renamed somebody.

**Badge and refusals on screen**: `inviteBadgeText` gives "Invited 3 Sep" /
"Invite expired · sent 3 Sep" and never invents a date from the expiry;
`canChangeRole` gates the row menu and now pre-filters the bulk call
(`people-screen.tsx:270–279`) so one invited person no longer takes the whole
batch down. Revoke is drawn **disabled**, and the reason is on the page as a
banner above the table, not only in a tooltip — `people-screen.tsx:398–407`,
with the stated reason that a tooltip needs a pointer and is gone on a phone.
That is an honest label done properly.

**Defect PE-4-a — the flip instruction points at a package that does not exist.**
`src/lib/invite-revoke.ts` tells the next person to apply
`backend-patches/invite-revoke/` before setting `INVITE_REVOKE_LIVE = true`.
There is no such directory. Nor is there `backend-patches/invite-pending-role/`
(`src/lib/people-screen.ts`), `backend-patches/person-pronouns-visibility/`
(`src/pages/directory/people-rows.ts:144`) or `backend-patches/account-concurrency/`
(`src/pages/settings/notification/index.tsx:63`, `src/lib/account-concurrency.ts:51`).
All four are this lane's own package under its real name,
`backend-patches/account-people-truth/`. **Control**: the same loop over every
`backend-patches/<dir>` path referenced from `src/` finds 13 that do exist
(`invites`, `role-model`, `switch`, `default-api`, …), so the misses are real
misses. Severity **medium** — this one sits on the honesty flag, and it is the
instruction an auditor or a deployer follows next.

**Defect PE-4-b (low) — revoke ships with no scope check.** The inserted route is
`AuthMiddleware + RequireAdminRole`, company-scoped inside `revokeInvite`. Its
nearest analogue in `userRoute.js` (`/restore/:uuid`) additionally carries
`RequireInScope`. So a Location admin may revoke an invite for somebody outside
their location. Today that is true of every people verb —
`ADMIN_SCOPE_ENFORCE=report` refuses nobody — so this is a gap being inherited
rather than opened, but it should be named before the scope switch moves.

**375px, by CSS reading** (`people-screen.tsx`, no browser used): the table box
gains `overflow-x-auto` so the table scrolls sideways inside itself rather than
widening the page; `Person` gains `min-w-[11rem]`; the badge is `inline-block`
with no `whitespace-nowrap`, so "Invited 3 Sep" wraps rather than truncating; the
Actions cell becomes `inline-flex flex-wrap`, so Resend and the disabled Revoke
stack instead of forcing the row wider. At 375px, minus `px-3` either side,
351px are available and `Person` alone claims 176px — so the table does overflow,
into its own scroller, which is the stated intent. Consistent with the claim. I
did not open a browser, so this is a source reading and not a live check.

---

## 9. PE-7 — **OPEN**. The measurement does not support the sentence.

### What is true

**Host: 181.** `.env` line **104** `PERMISSION_ENFORCE=enforce`, line **113**
`ADMIN_SCOPE_ENFORCE=report` — both exactly where the module says.
`.env` mtime **2026-09-20 07:45:57**, process pid 3205044 started
**2026-09-20 07:46:18** — the process is **21 seconds newer than the file**, so
the running service read this `.env`. That check is correct and I reproduce it.

`ADMIN_SCOPE_RECORDED_NOTE` is **accurate**. `scopeMode` reads
`ADMIN_SCOPE_ENFORCE` first and only falls back to `PERMISSION_ENFORCE` when it
is unset (`PermissionGuard.js`, the `scopeMode` const). `checkScope` genuinely
runs, genuinely decides via `AdminScopeService.decide`, and in report mode writes
`"permissionGuard: report mode, would have refused"` with `reason: "scope"` and
the target — then lets the request through. *(I initially read this function
through a truncated `sed` range and took it for a stub returning `null`; that was
my error, and I record it because a right conclusion from a bad read is worse
than a wrong one.)* `ScopeListFilter` is passed `{ label: "people", mode: "report" }`
explicitly at `userRoute.js:39`, so "lists and reports do not filter by scope at
all" is right too.

`INVITE_RESEND_WHERE` is accurate: the Resend button is on the Pending tab
(`people-screen.tsx:465`), and it declines to promise Revoke.

### What is not

`PERMISSIONS_ARE_CHECKED_NOTE`, rendered on two screens
(`roles/capability-matrix/index.tsx:103`, `roles/default-permissions/index.tsx:150`):

> "on 21 September 2026 it was set to refuse, and **51 permissions across 22
> areas — people, numbers, campaigns, recordings, messaging, video, billing —
> were being checked that way**."

I measured this myself on 181 with a balanced-paren parser piped to `node -` over
stdin, walking `/var/www/prod/default-api/dist/routers` recursively and excluding
`.bak` and `.candidate`. **Control**: the same parser for a guard name that does
not exist returns 0, and for `RequireInScope` / `RequireWorkdayPermission`
returns 4 / 2 — so the parser finds what is there and not what is not.

| | builder | measured on 181 today |
|---|---|---|
| live router files | 22 | **21** |
| distinct permission keys | 51 | **44** |
| `RequirePermission` call sites | — | **120** |
| …effectively **report** (never refuse) | — | **100** |
| …effectively **enforce** (refuse today) | — | **20** |
| keys with ≥1 enforcing call site | — | **7** |
| keys that never refuse anywhere | — | **37** |

**I got this wrong on my first pass too**, and the correction is the point.
`const mode = options.mode || mcmPermissionModeStrict(process.env.PERMISSION_ENFORCE);`
— **a per-route `options.mode` is read before the environment**. My first regex
looked for a literal `mode: "report"` inside the call and found 30. But most
routers carry a file-level `const mcmShadow = { mode: "report" }` and pass the
variable, which a literal search cannot see. Counting the variable too gives
**100 of 120**. This is the same fact the parallel lane reports
(`origin/security/api-guard-truth-20260921`, "86 of 100 on mounted routers") —
their scope excludes `TenantRouter/*` and `tenantRoute.js`; the shape is
identical and the two lanes now agree.

Per file, live, report/total: `didRoute` **11/11** · `siteRoute` **12/12** ·
`contactRoute` **5/5** · `campaignRoute` **19/19** · `crmRoute` **11/11** ·
`smsV1Route` **9/9** · `omniRoute` **7/7** · `tenantRoute` **7/7** ·
`planRoute` **4/4** · `paymentRoute` **3/3** · `faxRoute` **4/4** ·
`callQueueRoute` **4/4**. Enforcing: `userRoute` 5/5 · `sipDeviceRoute` 8/8 ·
`auditRoute` 2/2 · `mediaRoute` 1/1 · three `TenantRouter` files 4/4.
The count of hard-coded `mode: "enforce"` across the whole live tree is **zero**.

**Area by area, against the seven the sentence names:**

| area named | refuses today? | evidence |
|---|---|---|
| people | **YES** | `userRoute` 5/5 and `sipDeviceRoute` 8/8 enforce on `account_setting.access.USER.action.*` |
| recordings | **YES** | `reports.action.call_recording_listen`, `mediaRoute`, enforce |
| numbers | **NO** | `didRoute` 11/11 report; every `virtual_numbers.*` key report-only |
| campaigns | **NO** | `campaignRoute` 19/19 report |
| messaging | **NO** | `smsV1Route` 9/9 report; `messages.action.send_message` report |
| video | **NO** | `video.action.create/invite/delete`, `smsV1Route`, report |
| billing | **NO** | `planRoute` 4/4 and `paymentRoute` 3/3 report; `billing.action.change_plan` report |

**Five of seven are false.** And `account_setting.access.SITE.action.*` — the
Sites screens those same Roles pages govern — is report-only across all 12
`siteRoute` call sites.

**Defect PE-7-a (HIGH).** `src/lib/server-enforcement-truth.ts:70–71`
(`ENFORCED_PERMISSION_ROUTERS = 22`, `ENFORCED_PERMISSION_KEYS = 51`) and the
sentence built from them at `:84`. The two numbers are wrong (21 and 44), and
far more seriously the sentence attributes refusal to five areas that refuse
nobody. An administrator reading it will believe a permission they set on
Numbers, Campaigns, Messaging, Video or Billing is enforced by the server. It is
not. For 83% of guarded routes the **withdrawn** sentence — kept in the file as
`WITHDRAWN_APP_ONLY_CLAIM` — was closer to the truth than its replacement.

The module's own design is right and should survive the fix: one measured,
dated place, and dated readings rather than a bare "is enforced". What is needed
is the per-route mode in the measurement, and a sentence that names only the
areas that actually refuse. The builder's method was sound; the count was taken
one level too high.

---

## 10. The patcher — **CONFIRMED, with one defect**

Exercised on 215 only, against byte-identical local copies of the four live files
(md5s re-verified at the start of the run). **181 was never a target.**

| probe | result |
|---|---|
| default mode (`--check`) | exit 0; tree md5 identical before and after; "6 change(s) to make. Nothing was written." |
| `--apply` all steps | exit 0 |
| `node --check` on all 7 touched/created files | 0, 0, 0, 0, 0, 0, 0 |
| block scoping | `"updated_at",` at line 146, inside the `info` block at 126 — **1 occurrence**; `"pronouns",` at line 668, inside the list block at 656 — **1 occurrence** |
| re-apply (idempotency) | exit 0, md5 unchanged (`17caa17d…506a`) |
| `--rollback` | exit 0; all four files restored to the **live 181 md5s byte-for-byte**; all three new files removed |
| tampered backup | **exit 1**, `REFUSED: backup copy of controllers/UserController.js has md5 9f2459b5… manifest says b346ec06…` |
| foreign file | **exit 1**, `REFUSED: … does not contain the anchor [inviteRoute.post("/resend")] — these are not the bytes this patcher was written for`; the foreign file was not modified |
| `--only <step>` × 4 | each exit 0, `node --check` 0 |
| unknown argument | exit 2 |
| not a default-api | exit 1, `REFUSED: no dist at …` |

**The builder's own wrong-block bug: reproduction attempted, and it is fixed.**
`"job_title",` appears **twice** in the live `UserController.js` — the exact
ambiguity that once put the pronoun in `info` instead of the people list. The
block strings appear exactly once each, and the anchor is resolved inside the
block. I then injected a **second** copy of
`const users = yield User_1.default.findAndCountAll({` and re-ran `--only pronouns --apply`:

```
DUP_BLOCK_EXIT=1
REFUSED: controllers/UserController.js has 2 copies of the block
[const users = yield User_1.default.findAndCountAll({] — this patcher expects
exactly 1 and will not guess which
```

It refuses rather than guesses. The guard fires.

**Defect PATCH-a (medium) — `--rollback` restores partially before it refuses.**
The md5 gate is checked per file *during* restoration, not against the whole
manifest first. In the tampered-backup probe the script restored
`routers/inviteRoute.js`, then hit the bad `UserController.js` and exited 1 —
leaving the tree **half rolled back**: one file original, the rest patched. The
message names the bad file but does not say a file was already put back. This
matters precisely because rollback runs when something is already wrong.
Reproduce: `--apply`, append a byte to any file in the newest backup directory,
`--rollback`. Fix shape (not made): verify every manifest entry before copying
any of them.

**Also noted.** The README and the `--apply` epilogue both say a missing joi key
turns an opted-in save into a **400**. `dist/middlewares/validator.js` on 181
answers **422**. Small, but it is the string a deployer will grep the logs for.

---

## 11. Declared gaps — confirmed, and how dangerous

| gap the builder declared | confirmed | my judgement |
|---|---|---|
| no source bundle / `.patch` for the backend package | yes — `backend-patches/account-people-truth/` holds dist JS, the patcher, tests and fixtures, and no `.bundle`/`.patch` | Earlier lanes shipped both. Without a source commit these three files exist only as compiled output, and the next `default-api` rebuild drops them silently. **Medium.** |
| deploy step 3 (joi `if_updated_at`) is by hand | yes | **HIGH — worse than stated.** It is 422 not 400, the browser does not recognise 422, and the patcher's `version` step alone is enough to trigger it. See §6, MA-5-c. |
| deploy step 4 (two guards on three route lines) is by hand | yes | **Low.** Skipping it leaves the new middlewares inert — the pre-fix behaviour. The reasoning for not automating it (long lines carrying live permission guards) is sound. |
| middlewares never mounted on a running Express | yes | Real limit. `tests/decisions.test.cjs` drives the pure decisions only. Everything about ordering, `req.auth` population and error propagation is untested until a deploy. |
| My Phone and Greetings untouched | yes | Correct; other lane. |

---

## 12. Scope

No scope drift. I ran nothing that wrote, on 181 or anywhere. Every file I
created is under the session scratchpad, except this document. No product source,
patch, config or test was edited. I fixed none of the defects above, including
the four one-word dangling paths in §8, which were the most tempting.

---

## 13. What the builder should do next

1. **PE-7-a.** Re-measure with `options.mode` included and rewrite the sentence
   to name only people and recordings, or to say plainly that most areas record
   rather than refuse. This is the whole point of the item.
2. **MA-5-c.** Make the patcher's `version` step refuse unless `if_updated_at` is
   already in `AuthValidator.js`, and correct 400 → 422.
3. **MA-5-a / MA-5-b.** Either handle array and normalisation cases, or state
   them in the module beside the same-key limit, which is stated well.
4. **MA-3-a.** Gate the Video menu row on the same objects the route uses.
5. **PE-4-a.** Point the four `backend-patches/…` references at
   `account-people-truth`.
6. **PATCH-a.** Verify the whole manifest before restoring any of it.
7. **MA-6-a.** Carry `pronouns` into the favourites card, or narrow the claim.

## 14. What an auditor must still run after a deploy

None of this was possible from here; all of it needs the owner's approval first.
The builder's six live checks in their README are the right ones and each has a
control. Add three:

8. `POST /api/update-user-setting` with `if_updated_at` **immediately after**
   applying the `version` step — before anything else. A 422 means hand step 3
   was missed. *Control: the same body without `if_updated_at` → 200.*
9. Revoke an invite that was **resent twice**, then try all three links. All
   three must fail. *Control: a fourth person's untouched link still works.*
10. A non-administrator with `video.action.view` on a `video.IS_SHOW` plan:
    the My Account menu must show Video. *Control: an administrator sees it today.*
