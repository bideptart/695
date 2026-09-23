# Lane H — the read-only lock, and CRM integrations made private

**20 September 2026. Builder: Full-Stack Engineer. Status of everything here:
TESTED at most. Nothing is CONFIRMED, nothing is deployed, nothing was written
on 181, and no call was placed.**

Every piece of evidence names its host. **`104.194.8.181` ("181", hostname
`reliablesite`) is the runtime.** `134.119.214.215` ("215") holds source.
`142.93.121.121` is retired and was not touched — nothing here is evidenced
against it.

Branch: `build/lane-h-apply-and-crm-20260920`, based on `eb3bc38`.

---

## The short answer

| | |
|---|---|
| **D-1** | **Reversed mid-lane by the owner. I built the overwrite, then did not ship it.** The read-only lock is what shipped. |
| **D-2** | **One hole, and it is worse than "a colleague can see it".** `POST /api/crm/settings` lets any signed-in caller overwrite any integration in any company. Patched, idempotent, rollback proven. |
| **Greetings** | **Not covered by `apply`, and this does not fix it.** Proven with a control. It stays a separate defect. |
| **Gates** | `test:core` **0**, `tsc -b` **0**, `vite build` **0**. Each measured on its own, no pipe. |

---

## 1. What changed under me, and what I did about it

This lane was re-briefed twice while it was being built. Recording it, because
the final shape only makes sense with the history.

| # | Instruction | What I did |
|---|---|---|
| 1 | Owner decision D-1: "apply to everyone" must overwrite people who already chose. Build the write-time push. | Built `src/lib/company-apply-push.ts` — dry run, safe full-record echo, undo, recording audit. |
| 2 | HOLD. Research suggests D-1 diverges from the reference product. Keep the mechanism, do not finalise which value wins. | Restructured so the winning-value rule is ONE named switch, defaulting to today's behaviour. |
| 3 | DECIDED: D-1 is **reversed**. Today's behaviour was already correct. Build the read-only lock instead. | Built `src/lib/settings-lock.ts`. Left the push module in the tree, unwired, as instructed. |
| 4 | CORRECTION: a lock is not a value. And do not encode one global precedence rule — establish it per feature. | Separated the three concepts, tested the lock-with-no-value case, and replaced the global precedence claim with a per-field evidence record. |

**The bulk-overwrite machinery still exists and is not wired to anything.**
`src/lib/company-apply-push.ts`, 112 assertions, imported by no screen. Its
header says in full why it is there and why it must not become the platform's
behaviour by accident. Its one behavioural switch, `OwnChoiceRule`, defaults to
`'keep'` — the correct behaviour — so even a careless caller changes nothing.
Reaching the overwrite requires someone to type `ownChoiceRule: 'overwrite'`.

**Do not delete it without reading the board.** A genuine one-off migration is a
real job, and deleting a tested safe bulk-write planner so that the next person
writes an untested unsafe one is not caution.

---

## 2. D-1: what I found before building, and why it matters more than the build

### 2.1 The lock is already built, already wired, and configured to enforce

This is the correction that reshaped the lane. I expected the lock to be the
gap. Most of it is not.

| Layer | State on 181, 20 Sep 2026 | Evidence |
|---|---|---|
| **The switch** | Resolves company → office → user with a lock that outranks | `resolve_policy_node`, `/opt/fs-xml-api-1.2.5/dialplan_service.py:1958` |
| **The API** | Enforces **both tiers**, refuses **403** with a `locked_fields` list | `dist/middlewares/CompanyPolicyLock.js:82-98`, wired at `dist/routers/userRoute.js:52` on `POST /update/:uuid?` |
| **Company mode** | `enforce` | `/var/www/prod/default-api/.env:74` — `COMPANY_POLICY_LOCK=enforce` |
| **Office mode** | `enforce` by default, no `.env` entry | `CompanyPolicyLock.js:87` — `process.env.OFFICE_POLICY_LOCK \|\| "enforce"` |
| **The screen** | Company tier only | `src/lib/company-policy.ts` |

**A naming false negative nearly cost me this.** My first search for the route
wiring looked in `dist/routes/` and found nothing — and my control (`AuthMiddleware`)
also found nothing there, which is what saved it. The directory is `dist/routers/`.
That is the fourth time this project has been bitten by this exact class
(`closed_hour_action`/`AfterHourAction`, `fs-configuration-manager`/`-api`,
`routes`/`routers`). **The control is the only reason this was caught.**

### 2.2 The gap, stated with its control

`src/lib/company-policy.ts` mentions site or office **0** times, against a
control of **4** `readRuleFlags` calls in the same file.

So: **an office-level lock is honoured by the switch, refused by the API with a
403, and drawn on the person's settings page as a control they may edit.** They
type a change, it looks accepted, and the server rejects it.

That is the programme's defect in its second form. An inert control saves and is
ignored; this one accepts and is then refused. Both lie at the moment somebody
acts.

### 2.3 Has the lock ever actually run?

**No, and I am not going to dress that up.** In the live pm2 error log
(`/root/.pm2/logs/default-api-error-23.log`, 58 MB):

| Search | Count |
|---|---|
| `companyPolicyLock` | **0** |
| `has locked these settings` | **0** |
| **CONTROL** `MFA_REQUIRED` | **991** |
| **CONTROL** invented marker | **0** |

The control proves the log is readable and that this grep returns real zeros. So
the lock has never refused and never reported, in the life of that log. That is
**not** proof it is broken — on a staging platform with few users, no non-admin
may ever have tried to save a locked setting. It is proof that **nobody has ever
seen it work**, which is a different and weaker claim, and it is the one I am
making.

*(First check used `journalctl`, which returned 1 line total — the services run
under pm2, not systemd. The control caught that too.)*

### 2.4 A lock is not a value. Three things, not one

Flagged by the coordinator mid-build and it is the most important thing in this
document for whoever writes the admin screen:

```
default          "use this unless an allowed exception exists"
lock             "the person cannot change this"
required value   "recording must be ON"
```

**Locking alone turns nothing on.** A lock freezes whatever value is already in
force. An admin who wants everyone recorded needs **two** instructions: a value
at company or office level, **and** a lock preventing exceptions.

On 181 that matters enormously: **4,162 of 4,166 people have automatic recording
switched off**. A lock with no value behind it leaves every one of them off and
simply stops them changing it. An admin who set only the lock would believe they
had turned recording on for the company. They would be wrong, and every screen
would agree with them.

Tested explicitly — `tests/settings-lock-test.cjs`, group 2b:

- a lock with no value still locks, and the person's own value stays in force
- the same lock on two people with opposite values freezes them at **opposite**
  values
- a value with no lock reaches people who never chose, and **not** people who did
- value **and** lock together is what "everyone must record" actually requires

### 2.5 ⚠️ What I verified about precedence, and what I did not

**Verified, by reading code running on 181:** all seven governed settings use
ONE precedence — company lock outranks office lock, otherwise user > office >
company. Named in `resolve_policy_node` (dialplan_service.py:1958),
`settingsHierarchy.js:22-49` and `CompanyPolicyLock.js:82-98`. `settings-lock.ts`
reproduces it by *calling* the existing mirror in `src/lib/recording-policy.ts`
rather than writing a second copy.

**NOT verified, and not claimed:** that the reference product uses one precedence
for every feature. **It does not** — it allows administrator-assigned user-level
policies to override office and company policies, and the rules differ per
feature. Nobody has checked what it does for recording, transcription,
display number, voicemail, business hours, regional or AI call monitoring
*specifically*.

So `FIELD_PRECEDENCE_EVIDENCE` in `settings-lock.ts` records, per field, two
separate flags:

| Field | platform | reference |
|---|---|---|
| voicemail, recording, transcription, ai_call_monitoring, display_number, business_hours, regional | `deployed-verified` | **`reference-unverified`** |
| role | `assumed` (not resolved by this cascade) | `reference-unverified` |

A test asserts that **zero** fields claim `reference: 'verified'`, so the file
cannot start overstating itself without a test failing.

**This module encodes no role list.** The reference role model is larger than
this project's notes said — it includes a distinct **Contact Center Admin**
alongside Company, Regional, Office and Department Admin, Supervisor and User.
That belongs to the roles lane and is noted in the code, not encoded here.

### 2.6 Does the push cover greetings? **No, and that is proven, not assumed**

Read from the **running** helper on 181,
`/var/www/prod/default-api/dist/helpers/companyRuleFlags.js`:

| Search in that file | Count |
|---|---|
| `greetings` | **0** |
| **CONTROL** `recording` | **4** |
| `APPLY_FIELDS` members | **7**, none of them greetings |

The zero is real and it is not a data problem: **24 of 82 tenants store a
`greetings` company section**, with its own per-slot `override` flags
(`welcome_greeting`, `voicemail`, `on_hold_music`, `ring_tone`). The section
exists and is simply never read by the apply path. In the same platform-wide
scan, `operational_hours` had `apply: true` on 8 tenants and `greetings` had a
top-level apply flag on **0** — another real zero beside a real non-zero.

**So "Give this greeting to everyone" copies it to nobody, and this work does
not fix it.** It stays a separate defect, deliberately:

- a greeting is a media file with its own upload, its own storage and its own
  four per-slot flags;
- `company-policy.ts` already reads those flags for LOCKING greetings
  (`allowsGreeting`), so the lock half exists and the apply half does not;
- wiring it in here would mean inventing a policy field, a material comparison
  and a media-copy step inside a change whose job is to make an existing flag
  honest.

**Recommendation:** raise it as its own row, sized S, scoped to the apply half
only.

---

## 3. What a bulk write would have done, measured on real data

This is the strongest evidence in the lane and it survives D-1's reversal,
because it is what makes the *preview* worth having under any model.

Read-only across `mycountrymobile_db.users` on 181, 4,166 people carrying settings:

| | Count |
|---|---|
| People with their own `operational_hours.closed_hour_action.value` | **4,165** |
| Distinct values of it | **2,260** |
| People with `recording.automatic.enabled = false` (an opt-out) | **4,162** |
| People with `recording.automatic.enabled = true` | **2** |
| People with personal holidays | 6 |

And every company that has `operational_hours.apply` on stores a
`closed_hour_action` of `{ type: "", value: "", enabled: false }` — **blank,
because the company page has no field for it.**

A naive push of the company's `operational_hours` node would therefore have
replaced people's working, enabled, personal after-hours destination with an
empty disabled one. Scanning the 82 tenant databases for what is set **today**:

| Tenant (db) | Rule | People | Would lose their own after-hours destination |
|---|---|---|---|
| mcm_1787814329776 | operational_hours | 18 | **18** (+2 lose personal holidays) |
| mcm_1787817157170 | operational_hours | 14 | **14** |
| mcm_1788249250757 | operational_hours | 2 | **2** |
| five more tenants | operational_hours | 1 each | **5** |
| **Total** | | | **39 people, across 8 companies** |

and for recording:

| Tenant | People | Recording opt-outs that would be overwritten |
|---|---|---|
| mcm_1787817157170 | 14 | **14** |
| mcm_1788249250757 | 2 | **2** |
| mcm_1789455322760 | 1 | **1** |
| mcm_1789462736970 | 1 | **1** |
| **Total** | | **18 people, across 4 companies** |

Everyone's evening calls would have gone to one shared destination, and every
screen would have looked correct.

**The safety rule that came out of this is in the code and is the thing to keep
if anything here is reused:** *a blank is not a rule*. A company leaf that is
empty is an unanswered question, not an instruction, and does not travel. An
explicit `false` at leaf level **is** an answer and does. And a company *block*
with nothing filled in is skipped entirely, so its default `enabled: false`
cannot switch off something a person set — that distinction was a real bug caught
by assertion `D-LOSS 2`, not by review.

**A lock has none of this risk**, which is the quiet argument for the reference
model: a lock writes to nobody, so it cannot lose data, and unlocking restores
everyone because nobody was ever overwritten. That property is asserted, not
assumed (`tests/settings-lock-test.cjs`, group 3).

---

## 4. D-2: CRM integrations private to their owner

### 4.1 The read paths were already private. There is one hole and it is a write

Read from the running bundle on 181,
`/var/www/prod/crm-integration-api/dist/src/index.js`, md5
`7039913a66eff03573243950c20b8c16`:

| Function | Scope today | Verdict |
|---|---|---|
| `isConnected` | `$match: { userId }` | already private |
| `settingsGet` | `{ companyId, createdById, type }` | already private |
| `settingsGetAll` | `{ companyId, createdById }` | already private |
| `disconnect` | `{ companyId, userId, type }` | already private |
| **`settings`** (update branch) | **`{ _id, type }` and nothing else** | **the hole** |

```js
static async settings(requestData, userData) {
    const { settings, type, id } = requestData;
    if (id) {
        const crmSettingsExist = await CRMModel.findOne({
            _id: new mongoose.Types.ObjectId(id),
            type,                                     // <-- and NOTHING else
        });
```

`POST /api/crm/settings` (routes `api.ts:180`, behind `CRMAuth`) therefore lets
**any signed-in caller overwrite the settings of any integration whose `_id`
they hold — in any company**, because neither `companyId` nor `createdById` is in
either filter. The frontend hands that id straight back:
`src/pages/integration/crm/configration/index.tsx:103` posts
`id: getCRMSettingData?.crmSettings?._id`.

**This is wider than the owner's question.** The owner asked whether a colleague
may see another person's integration; the answer required is "no", and it turns
out the same defect also crosses tenants. Lane E's sheet recorded the ownership
inconsistency as an open product question and correctly left it alone; the
cross-company write is a separate, sharper finding.

Live registry on 181: 10 `crm_integrations` rows across 3 companies, and company
`comp-test-1` alone has 4 rows created by **2 different people** — so the
cross-person case is real on this platform, not hypothetical.

### 4.2 The fix

Put the owner back into **both** filters:

```
companyId:   userData.companyUuid
createdById: userData.userUuid
```

Someone else's integration is then simply not found and the method's **own
existing 404** — *"CRM settings record not found with given id."* — answers. No
new error path, no new status code, and no way for a caller to distinguish "not
yours" from "not there", which is the answer you want to give anyway.

These are the **same two keys** `settingsGet` already filters on four lines
below, so nobody loses access to anything they can already see.

Both filters are scoped, not just the first: they run as **separate queries with
no transaction between them**, so a scope on the `findOne` alone is not a scope.

### 4.3 It does not fight lane E

Lane E's `patch_integration_health.py` adds `expires_at`, `last_synced_at` and
`token_expired` to the `$project` inside **`isConnected`**. Mine changes
**`settings`**. Different functions, no textual overlap, both idempotent with
their own anchors and markers, so they apply in **either order** and either can
be re-run.

I deliberately did **not** touch `isConnected`'s `$match` on `userId`, for the
same reason lane E did not: `is_connected` has a second reader in
`src/pages/admin-settings/knowledge-base/crm-options.ts:35`, which filters the AI
knowledge-base source list. AI is someone else's lane.

### 4.4 Proven, on a byte-identical copy of the live file

The local copy and 181 have the same md5 (`7039913a…`), so the patch was
exercised against the exact live bytes.

| Step | Result |
|---|---|
| `--check` (the default, no flag) | control 1, anchors 1 and 1, "would add 256 bytes". **Nothing written.** |
| `--apply` | backup taken in the same operation, `node --check` OK, md5 `7039913a…` → `19220599…` |
| `--apply` again | **ALREADY APPLIED**, md5 **unchanged** at `19220599…` |
| `rollback --check` | reports the backup, verifies it parses, writes nothing |
| `rollback --apply` | 3 proofs pass; restored file **byte-identical** to the original, md5 back to `7039913a…` |

The decoded result, read back out of the bundle:

```js
const crmSettingsExist = await CRMModel_1.CRMModel.findOne({
    _id: new mongoose_1.default.Types.ObjectId(id),
    type,
    companyId: userData.companyUuid, /* MCM_CRM_OWNER_SCOPE_V1 */
    createdById: userData.userUuid,
});
```

**One honest note on the process.** The first `--apply` attempt **failed and
refused to write**, because my temporary file was named `.mcm-tmp` and
`node --check` resolves module format from the extension. The safety net did
exactly its job — the live file was untouched and the backup was reported. Fixed
(`.mcm-tmp.js`) and noted in the script so the next person does not rediscover it.

---

## 5. DEPLOY HANDOVER

**For a developer who was not in this conversation. Nothing below has been run
against 181's live files. Read-only checks were.**

### 5.1 Before you start

- **Nothing here is approved for deploy.** The owner must approve, and no other
  agent may be deploying.
- The frontend changes and the backend patch are **independent**. Ship either
  first. Neither needs the other.
- `142.93.121.121` is retired. If you find yourself on it, stop.

### 5.2 The backend patch (D-2), on 181

```bash
# 1. Baseline, read-only. Run this BEFORE anything.
ssh root@104.194.8.181 'mkdir -p /tmp/crm-verify'
scp backend-patches/crm-integration-api/tests/verify-crm-owner-scope.sh \
    backend-patches/crm-integration-api/tests/show-settings-filter.cjs \
    root@104.194.8.181:/tmp/crm-verify/
ssh root@104.194.8.181 'bash /tmp/crm-verify/verify-crm-owner-scope.sh'
```

**Read section 5 of its output.** It decodes the method out of the webpack bundle
and prints it. Both filters must show `_id` and `type` **only**. If they already
show `companyId`, somebody has applied this — stop and find out who.

Expected baseline: md5 `7039913a66eff03573243950c20b8c16`, marker **0**,
`companyId` **23**, `createdById` **6**. **If the md5 differs the bundle has been
rebuilt since 20 Sep 2026** — re-read the method by hand before trusting any of
this.

```bash
# 2. Dry run. --check is the DEFAULT; this writes nothing.
scp backend-patches/crm-integration-api/patch_crm_owner_scope.py \
    root@104.194.8.181:/tmp/
ssh root@104.194.8.181 'python3 /tmp/patch_crm_owner_scope.py'
```

Expect: `control: 1`, `anchor findOne: 1`, `anchor findOneAndUpdate: 1`,
`would add: 256 bytes`. **Any other numbers: stop.** The script refuses on its
own if the control is missing or an anchor is not found exactly once.

```bash
# 3. Apply. Backs up in the same operation and runs node --check before replacing.
ssh root@104.194.8.181 'python3 /tmp/patch_crm_owner_scope.py --apply'

# 4. Prove idempotency, as the board requires.
ssh root@104.194.8.181 'md5sum /var/www/prod/crm-integration-api/dist/src/index.js; \
  python3 /tmp/patch_crm_owner_scope.py --apply; \
  md5sum /var/www/prod/crm-integration-api/dist/src/index.js'
```

The second run must print **ALREADY APPLIED** and the two md5s must be **equal**.

```bash
# 5. Restart. A patch on disk is not a patch in the running process.
ssh root@104.194.8.181 'pm2 restart crm-integration-api'

# 6. Re-verify, and check the process is NEWER than the file.
ssh root@104.194.8.181 'bash /tmp/crm-verify/verify-crm-owner-scope.sh'
```

Section 2 prints the process start time and the file mtime. **The process must be
newer.** Section 4 must now read `companyId` **25**, `createdById` **8**.

### 5.3 Live-verify it behaviourally, which is the only thing that counts

Sections 1–6 prove the bytes. They do not prove the behaviour. With two accounts
in the same company, A and B, where A owns a CRM integration:

1. as **A**, open Integrations → the CRM → Configuration, save a setting. It must
   still save. **If this fails, roll back immediately** — you have locked someone
   out of their own integration.
2. as **B**, `POST /api/crm/settings` with A's integration `_id`. It must answer
   **404**, "CRM settings record not found with given id."
3. confirm A's settings are **unchanged** after step 2.

Step 1 is the one that matters. The risk in this patch is not that it fails to
block; it is that it blocks too much.

### 5.4 Rollback

```bash
scp backend-patches/crm-integration-api/rollback-crm-owner-scope.sh root@104.194.8.181:/tmp/
ssh root@104.194.8.181 'bash /tmp/rollback-crm-owner-scope.sh'          # check only
ssh root@104.194.8.181 'bash /tmp/rollback-crm-owner-scope.sh --apply'  # roll back
ssh root@104.194.8.181 'pm2 restart crm-integration-api'
```

It restores the newest `.bak-crmownerscope-*`, keeps the patched file at
`.pre-rollback-*` so the rollback is itself reversible, and then **proves** three
things or fails loudly: md5 matches the backup, the marker is gone, and the
control string is still present.

### 5.5 The source twin — do not skip this

`backend-patches/crm-integration-api/src/repositories/CRMRepository.settings-owner-scope.patch`

The real source is on **215**, at
`/home/ucaas/UCAAS/mcm-repos/crm-integration-api`, remote **Bitbucket, not
GitHub** (board P0-16), HEAD `76ddf9c`. I confirmed the 215 source carries the
**same defect** as the deployed bundle, so the diff and the dist patch are two
spellings of one change.

It is a **unified diff of one method**, not a copy of the file, on purpose: lane
E carries a twin of `isConnected` in the same file on its own branch, and two
partial copies of one 1,800-line file written on two branches do not merge — git
would take one and silently drop the other. That is the loss the twin rule exists
to prevent.

**A dist patch with no source twin is how this project lost its source. Apply the
diff to 215 and push it to Bitbucket in the same session as the deploy.**

### 5.6 The frontend (the lock)

No patch and no special procedure — ordinary build and deploy from
`build/lane-h-apply-and-crm-20260920`.

**What a reviewer should look at, in order:**

1. `src/lib/settings-lock.ts` — the resolver. Note that it does **not**
   reimplement the cascade; it calls `resolvePolicyNode` in
   `src/lib/recording-policy.ts`, which already mirrors the switch and is already
   in the core gate. A second implementation of the rule that decides call
   recording is a second thing to keep in step.
2. `src/lib/company-policy.ts` — now reads office policies for the signed-in
   person's own site and resolves both tiers. The office query fails **open**: a
   failed read falls through to the company answer, because failing closed would
   grey out controls across the product on a transient 500.
3. `src/components/common-settings/index.tsx` — each greyed-out control now shows
   the wording for the tier that actually locked it, and the banner names the
   right menu (Company Rules vs Locations → Policies).

**Live-verify:** set an office policy lock on one location, sign in as somebody
in that office, and open their own Preferences. The control must be greyed out
**before** they click, and must say "Set by your office". Today it is editable
and the save returns 403.

### 5.7 What is NOT built, and should not be assumed

- **No admin screen to SET an office lock from the person's side.** The office
  policy API and screen exist (`site-policy-api.ts`, Locations → Policies); this
  lane only made the lock visible where it is consumed.
- **No preview UI.** `previewLock` and `describeLockPreview` are built and tested
  and no screen calls them. They are what an admin should see before locking a
  setting for a whole company.
- **Greetings apply** — see §2.6.
- **The lock has never been observed to run** — see §2.3.

---

## 6. Files

| Path | What |
|---|---|
| `src/lib/settings-lock.ts` | **new** — the read-only lock across company and office. Pure. |
| `tests/settings-lock-test.cjs` | **new** — 76 assertions, real shapes from 181 |
| `tests/settings-lock.build.cjs` | generated |
| `src/lib/company-apply-push.ts` | **new, UNWIRED** — the bulk push planner. See §1. |
| `tests/company-apply-push-test.cjs` | **new** — 112 assertions, real shapes from 181 |
| `tests/company-apply-push.build.cjs` | generated |
| `src/lib/company-policy.ts` | now cascades company → office; adds `lockedBy` and `lockWording` |
| `src/components/common-settings/index.tsx` | per-tier wording at the control and in the banner |
| `scripts/test-core-regressions.mjs` | both suites wired into the gate |
| `backend-patches/crm-integration-api/patch_crm_owner_scope.py` | **new** — the D-2 dist patch, `--check` by default |
| `backend-patches/crm-integration-api/rollback-crm-owner-scope.sh` | **new** — rollback that proves its own undo |
| `backend-patches/crm-integration-api/tests/verify-crm-owner-scope.sh` | **new** — read-only, every count beside a control |
| `backend-patches/crm-integration-api/tests/show-settings-filter.cjs` | **new** — decodes the method out of the webpack bundle |
| `backend-patches/crm-integration-api/src/repositories/CRMRepository.settings-owner-scope.patch` | **new** — the source twin, for 215/Bitbucket |

### Gates — each exit code measured on its own, no pipe, writable log

| Gate | Exit | Note |
|---|---|---|
| `npm run test:core` | **0** | 188 new assertions; whole gate green |
| `npx tsc -b` | **0** | |
| `npx vite build --outDir <writable>` | **0** | the repo's own `dist/` is root-owned and `EACCES`es |

---

## 7. What I would put in front of the owner, in plain words

**Two things are worth their attention.**

**One.** There is a door open in the CRM part of the system. If somebody knows
the id of another person's connected CRM — even someone at a different company —
they can change its settings. Nobody has to be a colleague. I have written the
fix, tested it on an exact copy of the live file, and proved it can be undone.
It is not installed. **Shall I ask for approval to install it?**

**Two.** The "lock this setting" feature is built and switched on in the API, but
the page a person looks at only knows about company locks, not office ones. So an
office lock looks editable, and the save is refused after they click. I have
fixed the page. Also worth knowing: **locking a setting does not turn it on.** If
an admin wants everyone recorded they have to set the value *and* lock it —
right now 4,162 of 4,166 people have recording switched off, and a lock on its
own would leave every one of them off.

**And one thing I could not fix here.** "Give this greeting to everyone" still
copies it to nobody. I proved that properly this time rather than guessing. It is
a separate, small job.

**Nothing has been installed. Would you like me to ask for approval on the CRM
fix first, since that one is a door rather than a missing feature?**
