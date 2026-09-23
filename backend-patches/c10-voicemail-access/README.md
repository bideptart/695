# C10 piece 4 — voicemail access: configure vs listen, enforced

**NOT DEPLOYED. NOT MERGED. NOT APPLIED ANYWHERE.** Nothing in this directory
has been installed, restarted or run on any live host. 104.194.8.181 was
read-only throughout: files, logs and `SELECT` only, no write of any kind, no
temporary file left behind. Status: **TESTED**. Nobody here writes CONFIRMED.

Branch `security/voicemail-access-20260921`, based on
`build/c10-voicemail-levels-20260921` (`7ef90b1d`) merged with
`security/c2-recordings-wiring-20260921` (`ef0041bc`).

---

## 1 · What was open, measured on 104.194.8.181 on 21 September 2026

`backend-patches/c10-voicemail-levels/README.md` recorded the per-mailbox
"who may listen" list as **RECORDED but NOT ENFORCED**, and tabled five tenant
routes that ask for no key. Everything below was re-read on 181 before a line
was written.

### Every endpoint that reaches a voicemail message

Read from the live dist. `md5` of every file is in `live-bytes/MD5SUMS`, and the
local copies there are byte-identical to 181.

| # | What it does | Live file:line (host 181) | What it checked before | This package |
|---|---|---|---|---|
| 1 | play / download a message | `default-api/dist/routers/mediaRoute.js:27` | **company only.** The key on that line is `reports.action.call_recording_listen` with `when: type === "recording"`, so voicemail takes the short-circuit at `PermissionGuard.js:129-130` and **no key is evaluated at all** | guard, before the handler |
| 2 | …its handler | `MediaController.js:223`, check at `:244`, **redirect at `:261`** | company equality, then a signed URL is minted | unchanged — the guard is in front |
| 3 | delete a media file | `mediaRoute.js:68` | `fileBelongsToCaller`, no role check | guard, action `delete` |
| 4 | list call rows incl. voicemail | `default-api/dist/routers/tenantRoute.js:34` → tenant-api `CallListRepository.js:286` | `resolveCallLogScope` → `all` or `own`; **no mailbox tier** | narrowed **in the query**, tenant-api |
| 5 | the local call list | `tenantRoute.js:33` → `CallListRepository.js:655` | same | narrowed **in the query**, tenant-api |
| 6 | one call row, with its file name | `tenantRoute.js:46` → `CallListRepository.js:2778` | **nothing.** `authUser` is passed and never read. `WHERE sipcall_id = :uuid` | guard + tenant-api row check |
| 7 | delete a call row | `tenantRoute.js:45` → `CallListRepository.js:3107` | **nothing.** `findOne({where:{sipcall_id}})` then `is_deleted='Y'` | guard + tenant-api row check |
| 8 | read the workflow on a message | `tenantRoute.js:71` → tenant-api `VoicemailController.js:17` | **nothing** | guard + tenant-api row check |
| 9 | assign / resolve / note a message (mark-read) | `tenantRoute.js:70` → `VoicemailController.js:65` | **nothing** | guard + tenant-api row check |
| 10 | list the workflow for a page | `tenantRoute.js:72` → `VoicemailController.js:39` | **nothing** | **NOT closed** — see §7 |
| 11 | mark a message seen | `internalRoute.js:27` → `VoicemailProcess/index.js:161` | `PrivateCallAuth` — the switch's shared secret, no customer session | **left alone.** Not a customer endpoint |
| 12 | transcribe | `internalRoute.js:37` | `PrivateCallAuth` | **left alone.** Same reason |
| 13 | voicemail-to-email | `smsV1Route.js:41` webhook | no auth; it is a webhook the switch posts to | **left alone**, and flagged in §7 |

**Mobile endpoints: there are none of its own.** `default-api/dist/app.js:181-236`
mounts 44 routers and not one is mobile-specific; the only file in
`dist/routers/` matching `mobile` is `scimRoute.js` (a field name). The mobile
app uses the same `/api/...` surface as the browser, so rows 1–10 are the mobile
surface too. **Positive control for that search:** the same sweep across all 23
services under `/var/www/prod` found `tenant-api/dist/controllers/VoicemailController.js`
and `default-api/dist/routers/mediaRoute.js`, which are known to be there.

### How guessable is a voicemail file name?

Measured in the tenant schema holding the most messages (`mcm_1789455782231`,
138 voicemails): every name is `msg_<uuid>.wav`, 40–44 characters, uuid-shaped
after the `msg_` prefix. So a name is **not** brute-forceable — but those 138
messages sit in only **4 distinct mailboxes**, and rows 4, 5 and 6 hand the names
out. That is why the check binds the **row and its mailbox**, never the name.

### Which column actually binds a message to a mailbox

| | Across all 83 tenant schemas | Control |
|---|---|---|
| voicemail messages live right now | **798** in 24 schemas | — |
| …with a recording file | **798** | — |
| …with `vm_target_extension` | **654** | — |
| …with `forward_value` | **165** | — |
| …with `members` | **0** | `recording_file` 798, so the query works |
| `call_history` schemas having `vm_target_extension` | **83** | `members` 83, `seen_at` 83, `zzqqnothere` **0** |

So the binding order is `vm_target_extension` → `forward_value` (only when it
looks like an extension, not a 24-hex queue id) → `extension`, and **a row
satisfying none of the three is UNRESOLVED and refused**. 144 of the 798 live
messages are in that state.

`members` being empty on every voicemail is why this lane does not reuse the
recordings lane's `isOwnCallRow`.

---

## 2 · The rule

```
install/default-api/voicemailScope.js          the pure decision
install/default-api/VoicemailScopeService.js   the six server-side lookups
install/default-api/VoicemailScopeGuard.js     the express guard
install/tenant-api/tenantVoicemailScope.js     the query filter + row check
live-bytes/                                    the real dist bytes, with MD5SUMS
patch_default_api_voicemail_access.py
patch_tenant_api_voicemail_access.py
rollback-default-api-voicemail-access.sh
rollback-tenant-api-voicemail-access.sh
```

- **Your OWN mailbox is always yours**, whatever your role, with no grant.
- **A GROUP mailbox** (department, contact centre, office main line, an
  extension nobody owns) is reachable by the per-mailbox **listen list** from
  C10, **or** by holding the listen grant **and** membership reach that covers
  that group. Reach is resolved from `ring_groups.members`/`.manager` on the
  server; nothing reads a group list out of a request.
- **`configure` alone never grants listening.** It gets its own refusal reason
  and its own sentence, because it is the most common over-grant in this area.
- **Account owner / company administrator** reach every mailbox in their own
  company.
- **An office-scoped administrator** reaches mailboxes at **their** offices only,
  and still needs the listen grant to use that reach.
- **Delete = listening access AND an explicit delete permission**, audited.
- **A legal hold beats everyone, including the account owner** — `409`, naming
  the hold. Checked first, so the answer does not depend on who is asking.
- **Lists are narrowed in the WHERE**, before `findAndCountAll`. `[]` narrows to
  nothing; only a company-wide reach gets `null`.
- **Every "we could not tell" fails closed** and says which lookup failed, so it
  is never mistaken for "belongs to nobody".

### The two key spellings, and why both are accepted

Neither key exists in any role tree on 181. Two lanes spelled them differently:

| | listen | configure |
|---|---|---|
| c10-voicemail-levels | `voicemail.action.mailbox_listen` | `voicemail.action.mailbox_configure` |
| c2-recordings-scope | `voicemail.action.listen` | `voicemail.action.configure` |

Both are valid `permissionTree.js` paths. This module accepts **either** as the
same grant, so whichever the role migration mints, the guard agrees with it.
That is not a weakening — the two strings name one right — but **somebody must
pick one**, and until they do this is the only way the guard cannot be wrong.

`voicemail.action.mailbox_delete` / `voicemail.action.delete` is a **third key
that no lane has minted at all**. See §6.

### The switch

One variable, `VOICEMAIL_SCOPE_ENFORCE`, default **`report`** — the same
semantics as `RECORDING_SCOPE_ENFORCE`, deliberately, because two switches that
behave differently is how somebody flips the wrong one.

| Value | Behaviour |
|---|---|
| unset, or anything but the exact word | **report**: logs `would have refused` with the reason and the caller, request goes through |
| `enforce` | refuses (403, or 409 for a legal hold) and records the refusal |

`scopeMode` accepts only the exact string, so `enforced`, `true` and `1` all
still report. Asserted in §4 of the harness.

**Both switches, together:**

```
RECORDING_SCOPE_ENFORCE=report    call recordings   (c2-recordings-scope)
VOICEMAIL_SCOPE_ENFORCE=report    voicemail         (this package)
```

They are independent on purpose. Voicemail can be enforced while recordings are
still being watched, or the reverse.

### The audit trail

A refusal in enforce mode goes to `AuditLogService.record` with
`outcome: "failure"`. That is C9's shape. **C9 is not on this branch**, so the
call is made through a seam: if the service is absent the guard still writes the
one-line refusal to the log and carries on.

**An auditor must know:** the live `company_audit_logs` table has **no `outcome`
column** until C9 is deployed. Until then the `pm2` log line is the whole trail.
Do not read an empty `WHERE outcome='failure'` as "no refusals" — read it as
"that column does not exist yet".

---

## 3 · THE MD5 CHAIN — read this before applying anything

**Several packages in this release patch the same live files and each one pinned
that file's ORIGINAL md5. The second to apply refuses.** This is reproduced, not
asserted: `tests/voicemail-access-test.cjs` §7.4.

### Who patches what

| Live file | Packages that patch it, unapplied | Pins an md5? |
|---|---|---|
| `default-api/dist/routers/mediaRoute.js` | **c2-recordings-scope**, **c10-voicemail-levels**, this one | all three |
| `default-api/dist/routers/tenantRoute.js` | **contact-center-authz**, this one | contact-center-authz does **not** |
| `default-api/dist/controllers/SitePolicyController.js` | this one only | — |
| `tenant-api/dist/repositories/CallListRepository.js` | **c2-recordings-scope**, this one | both |
| `tenant-api/dist/controllers/VoicemailController.js` | this one only | — |

`c1-guard-dist` touches **none** of these five. Verified with a control: a search
of that package for these file names returns nothing, while the same search finds
`AuthController.js`, which it does patch.

### The collision, reproduced

```
c2-recordings-scope --apply on the live mediaRoute.js   -> exit 0
c10-voicemail-levels listen-grant, same file after that -> exit 3, REFUSED
   "this file's md5 is b00e289384dc91dd1a5027e4e495b90c,
    not the 460c4100ae346bbf650509a31f8d818e this patcher was written for"
CONTROL: the same c10 patcher on UNPATCHED live bytes   -> exit 0
```

**As the release candidate stands, `mediaRoute.js` can take c2 OR c10, not
both.** Whichever goes second has to have its anchors re-cut. That is a
release-candidate blocker and it is **not fixed here** — it is another lane's
file, and re-cutting somebody else's anchors without their tests is how a guard
gets lost.

### Where this package sits, and what it accepts

This package goes **last** of the three on `mediaRoute.js`, and it is built to.
Its anchors are the **handler calls themselves** (`catchErrors)(getMediaFile));`
and friends), and it inserts immediately **before** them. Every predecessor also
inserts before that same call, so the anchor survives every position — and the
ordering guarantee comes out right in all of them, which is the point, because
`MediaController.js:261` redirects to a signed URL.

Each accepted md5 was **produced by running that predecessor against a local
copy of the live bytes**. None is guessed. There is no blanket override: an md5
in no set is refused with **exit 3**.

| File | Accepted md5 | Position |
|---|---|---|
| `routers/mediaRoute.js` | `460c4100ae346bbf650509a31f8d818e` | live on 181, nothing applied |
| | `b00e289384dc91dd1a5027e4e495b90c` | after c2-recordings-scope |
| | `85e0829f42d82e4cc883dd1b69b4cd83` | after c10-voicemail-levels listen-grant |
| `routers/tenantRoute.js` | `37524bfa48a28e9d5a3dd9634c81bb16` | live on 181 |
| | `2d69373d699ab361d8b8488e4eabc4c8` | after contact-center-authz |
| `controllers/SitePolicyController.js` | `e06238327f75d76063d294954c2acd57` | live on 181 |
| `repositories/CallListRepository.js` | `018c9bfc17970ce8bdbe86dd783aca03` | live on 181 |
| | `a9e890a5881c1315c8e3dd556f8ee7bb` | after c2-recordings-scope |
| `controllers/VoicemailController.js` | `47e337e9b256a24105a6a78e4f5a6f18` | live on 181 |

**There is deliberately no "after c2 AND after c10" md5 for `mediaRoute.js`,
because that state cannot be reached today.** When somebody re-cuts one of those
two patchers, the new position must be added here **by name** — not by widening
the check.

---

## 4 · Deploy ORDER — a procedure, not permission

**Nothing below is approved. DEPLOY IS NOT APPROVED for this programme.**

| # | What | Why here |
|---|---|---|
| **0** | **Mint the keys.** `voicemail.action.mailbox_listen`, `…mailbox_configure` and `…mailbox_delete` in the role trees (`c1-role-model` migrations, **sandbox database only**). | Without them every grant reads false. In **report** mode that is only noise; in **enforce** mode it refuses every group-mailbox playback and **every voicemail delete** for everyone who is not an owner or company admin. **Do not flip to enforce before this.** |
| **1** | `c2-recordings-scope` in full (its own §4). | It patches `mediaRoute.js`, `CallListRepository.js` and `routers/api.js` first, and this package's pins expect either position. |
| **2** | `c1-guard-dist`. | Touches none of these files; it is in the order only so nobody has to work out whether it does. |
| **3** | `c10-voicemail-levels` steps 4, 5, 7 — **but NOT step 6** (`patch_default_api_voicemail_listen_grant.py`). | Step 6 patches `mediaRoute.js` and **will refuse** after step 1 (§3). Its job — a key on voicemail audio — is done by this package with the mailbox bound as well, so it is superseded rather than skipped. **If somebody re-cuts step 6 instead, add its new md5 to §3 by name first.** |
| **4** | **tenant-api first:** `python3 patch_tenant_api_voicemail_access.py` (dry run), read it, then `--apply`. Restart tenant-api. Watch 60 seconds. | default-api's guard and tenant-api's filter are two locks on one door. tenant-api before default-api, always. |
| **5** | `python3 patch_default_api_voicemail_access.py` (dry run), then `--apply`. Restart default-api. Watch 60 seconds. | A module-load throw shows in `pm2 logs` and nowhere else. If the API does not come up, go straight to rollback. |
| **6** | Leave `VOICEMAIL_SCOPE_ENFORCE` unset. Watch `grep 'voicemailScope: report mode'` under real traffic for a full working day. | This is the whole point of report mode. A jump means somebody's real job is wider than their membership says, and that must be seen before it refuses them. **Expect noise from the 144 messages that bind to no mailbox.** |
| **7** | Only then: `VOICEMAIL_SCOPE_ENFORCE=enforce`, restart both, run every pair in §5. | This is the step that closes C10 piece 4 — and the step that makes the "Who may listen" list true on screen. |

### Rollback

1. `VOICEMAIL_SCOPE_ENFORCE=report` (or unset it), restart. **Touches no file.**
   Undoes step 7 completely, and takes the capability off the catalogue, so the
   screen goes back to its honest read-only label by itself.
2. `bash rollback-default-api-voicemail-access.sh` then
   `bash rollback-tenant-api-voicemail-access.sh` — default-api first, the
   reverse of the apply order. Restart both.
3. Nothing here drops a column, deletes a row or rewrites history. There is no
   database restore to plan for.

**A rolled-back file still runs the patched code until the process is
restarted.** A patch on disk is not a patch in the running process.

### What the rollback guarantees

| | |
|---|---|
| `--check` is the **default** | it reads and reports; **no file appears anywhere under the target root**. `PYTHONDONTWRITEBYTECODE` is set and `node --check` writes into a temporary directory, so a stray `__pycache__` beside a live service cannot happen. Asserted, not promised: harness §0.3 |
| `--apply` | writes the backup **in the same operation, before** the change, and `node --check`s the result before it replaces anything |
| a foreign tree | **exit code 3**, not 1 — "this is not what I was written for" is a different answer from "I broke", and a deploy script has to tell them apart without reading English |
| idempotence | a second `--apply` changes nothing and writes no second backup — **and carries the first run's manifest forward** (see below) |
| `--rollback` | **two phases, both checked**: the BACKUP's md5 against the bytes this patcher replaced, before anything moves; then the RESTORED file's md5, plus the marker proven gone |
| by manifest | it removes **only** the files it recorded installing, and only if they are still the bytes it installed. A file somebody else replaced is KEPT and reported |
| no manifest | **refuses.** It will not guess which files are its own |
| no hand steps | nothing in this package asks anybody to edit a file, copy a line or run a command that is not in a patcher |

**One defect this exercise found in this very patcher, and fixed:** the first
version's second `--apply` rewrote the manifest with an empty `edited` list, so
the rollback afterwards removed the three modules, restored **nothing**, and
reported success. It was caught by running apply → re-apply → rollback and
checking the md5s, which is why that sequence is in the harness and not just in
this paragraph.

---

## 5 · The live pairs an auditor should run after deploy — NOT run here

Two handsets and a disposable company were not approved, so **no live pair was
fired**. Nothing in this package claims a live result.

Use **disposable test accounts in a disposable company** and delete them
afterwards. Never change a real customer's role, PIN or credentials to run a
proof.

**Set up.** One company. A department **SUPPORT** with extension 7001, a mailbox
and `settings.voicemail_pin.listeners = [AMARA]`. A department **SALES** with
extension 7002. **B** is an ordinary person, extension 3002. **G** is an ordinary
person, extension 2009, holding `mailbox_configure` and **not** `mailbox_listen`.
**S** is a member of SUPPORT and not SALES, holding `mailbox_listen`. **OA**
administers office-1 only. **O** is the account owner. Leave one message in each
of B's, G's, SUPPORT's and SALES' mailboxes and note the file names from the
call list.

### Run every CONTROL first, BEFORE deploying

Each must already return 200/302. **If a control fails before the change, the
change is not what produced the 403.**

| # | Call | Expect |
|---|---|---|
| 1 | as **B**: `GET /api/media/<company>/voicemail/<G's message>` | **403** "You can only open messages in a mailbox you are named on." |
| 2 | **CONTROL** as **B**: the same for B's OWN message | **200/302** |
| 3 | **CONTROL** as **AMARA**: `GET /api/media/<company>/voicemail/<SUPPORT's message>` | **200/302** — named on the list |
| 4 | as **G** (configure, not listen): the same SUPPORT message | **403**, reason `configure_not_listen` |
| 5 | **CONTROL** as **S** (listen + member of SUPPORT): the same message | **200/302** |
| 6 | as **S**: `GET /api/media/<company>/voicemail/<SALES' message>` | **403** — SALES is not S's group |
| 7 | as **OA**: a mailbox at **office-2** | **403**, reason `not_your_office` |
| 8 | **CONTROL** as **OA**: a mailbox at **office-1** | **200/302** |
| 9 | **CONTROL** as **O**: any of them | **200/302** |
| 10 | as **S**: `POST /api/tenant/report/history/<SALES message's sipcall_id>` | **403** |
| 11 | **CONTROL** as **S**: the same for SUPPORT's | **200** |
| 12 | as **AMARA** (listen, no delete key): `DELETE /api/tenant/report/call-list/delete/<SUPPORT message>` | **403**, reason `delete_needs_grant` |
| 13 | **CONTROL** as **O**: the same call | **200** |
| 14 | as **O**, on a message under a legal hold: the same delete | **409**, and the message **names the hold** |
| 15 | **CONTROL** as **O**: the same delete on an UNHELD message | **200** |
| 16 | as **B**: `POST /api/tenant/report/call-list` with the voicemail filter | a page with B's message and **not** SUPPORT's or G's |
| 17 | **CONTROL** as **O**: the same body | a page with **all** of them |

Then check the screen: with `VOICEMAIL_SCOPE_ENFORCE=enforce`, the
**Who may listen** box in Voicemail Settings is **editable** and the amber
"Available after the next release" label is **gone**. *Control:* set the
variable back to `report`, restart, reload — the label comes **back** and the box
goes read-only. **That pair is the whole UI claim**; a screen that stays editable
in report mode is lying.

### The negative control for the whole exercise

Before step 7, with the switch still on `report`, run #1. It must return
**200/302** and write one `would have refused` line. If it already 403s in report
mode, something other than this guard is refusing.

---

## 6 · What customers will notice, stated before it happens

**Deleting a voicemail becomes a second permission.** Today any signed-in person
can delete any call row in their company, voicemail included, with no check at
all (`CallListRepository.js:3107`). After this, deleting needs
`voicemail.action.mailbox_delete` **as well as** listening access — **including
for a person's own mailbox**.

That is deliberate and it is stricter than today. The account owner and a
company administrator hold every key, so they are unaffected. **Everyone else
will be refused until step 0 mints that key into their role**, which is why
step 0 is step 0 and why the default is report mode.

If the owner would rather ordinary people kept deleting their own messages
without a key, that is a one-line change in `decideVoicemailAccess` (allow
`delete` when `own` is true) and a changed pair in §5. **It is a decision, not an
oversight, and it should be made before step 7, not after.**

---

## 7 · What this package does NOT close

Stated plainly so nobody reads a gap as a fix.

1. **`POST /api/tenant/voicemail/actions`** (row 10) — the bulk workflow lookup —
   is **not narrowed**. It takes a list of `call_uuid`s and returns the assignee,
   resolved flag and note for each. It leaks the *workflow*, not the audio or the
   text. Narrowing it means a row check per uuid inside
   `VoicemailActionRepository.map`, which is a different file and a different
   shape of change. **It is open and it is on the board.**
2. **The voicemail-to-email webhook** (`smsV1Route.js:41`) has no authentication
   at all. It is a webhook the switch posts to. Whether that is reachable from
   outside was **not** measured in this lane, and it should be. **Open.**
3. **tenant-api's half is only as strong as one firewall rule.**
   `TenantAuthMiddleware.js` takes the caller's company, uuid, extension and role
   straight from request headers with no token check, and tenant-api listens on
   `*:3001`. On 181 the `MCM-APP-PORTS` iptables chain DROPs new connections to
   3001 from everything except loopback and the private ranges. **That is why the
   same decision is enforced again in default-api, which is the internet-facing
   service.** The header trust itself is a separate finding and is not fixed here.
   This package adds **no** new trusted header — it resolves membership from
   `ring_groups` in the tenant schema instead.
4. **The legal-hold tables do not exist.** `voicemail_legal_holds` is in **0**
   schemas and `retention_policies` is in **0** (control: `ring_groups` is in
   **83**). So the 409 path is correct code over a table nobody has created yet:
   **no message can be under a hold today**, and the harness proves the rule, not
   a live hold. A missing table reads as no hold; a query that fails for any
   other reason reads as a hold. That is C10's rule and the live
   `RetentionSweepService.legalHoldFor` already works the same way.
5. **A contact centre's queue mailbox** resolves through `ring_groups` only. A
   queue that exists solely in MongoDB with no `ring_groups` row reads as an
   extension nobody owns — which is treated as a **group** mailbox, so it needs
   the grant plus reach, and is refused rather than opened. Fails closed, but it
   is not the same as understanding queues.
6. **`req.auth` does not carry `db_name`.**
   `controllers/Tenant/TenantController.js:51` reads it from the Company row on
   every proxied call. This service therefore looks it up itself and caches it on
   the request. **The c2-recordings-scope lane's `RecordingScopeService` reads
   `req.auth.db_name` directly**, which on 181 will resolve to `""` and make
   every call-row lookup fail closed — refusing the attack and the control alike.
   That is their lane's finding, not mine to fix, and it is reported.
7. **No live result.** Everything above is tested against the real compiled bytes
   in a harness. None of it has been installed anywhere.
8. **The md5 chain collision on `mediaRoute.js` is recorded, not fixed** (§3).

---

## 8 · Every test command and its real exit code

Exit codes were redirected to a file and echoed, never read through a pipe.

```
node tests/voicemail-access-test.cjs                    -> 0    81 checks, 0 failed
                                                                 9 attacks refused,
                                                                 9 controls allowed
MCM_VM_MUTANT=1 node tests/voicemail-access-test.cjs     -> 1    9/9 attacks failed,
                                                                 0/9 controls failed
node tests/patch-marker-rollback-test.cjs                -> 1    5 failures, ALL of them
                                                                 pre-existing: the same 5
                                                                 appear with this package
                                                                 removed (73 checks) as
                                                                 with it (81 checks)
```

The mutant run is the one that matters: with the guard taken out of the chain,
**every ATTACK assertion fails and no CONTROL does**. A suite that cannot tell
the difference proves nothing.
