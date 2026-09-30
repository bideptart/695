# Audit report — 18 September 2026

Auditor pass covering board item **P0-1** (Task A) and the stale CLAIMED rows in
`docs/admin-audit-tracker.md` (Task B, board item P0-6).

**Freshness cutoff: 2026-09-18 18:10 UTC.** Nothing in this report was rechecked
after that timestamp. Everything below was run by me, this session, against the
live targets named. I fixed nothing. I changed no source, no patch, no config, no
customer data, and no row in `docs/PROGRAM-BOARD.md`.

**Hosts reached, and how I established they are the live ones:**

| Host | Why I believe it is production |
|---|---|
| `134.119.214.215` (this box) | `hostname` = `host-134-119-214-215`; holds the canonical repo |
| `104.194.8.181` | Root SSH; `hostname` = `reliablesite`; holds the five consumers on :3031–3035 actually listening, `default-api` serving on :3000, `/opt/fs-xml-api-1.2.5/dialplan_service.py` running as pid 514978, and the `mcm-freeswitch` container up 8 days |

I did **not** reach `142.93.121.121` (`mcm-new`) and did not need to. That matters
— see the recurring pattern below.

---

## The one sentence worth reading

**Every finding in this report has the same shape: a claim that was true of one
machine, one file, or one moment, and is quietly being read as true of all of
them now.**

It shows up three times, in three different disguises:

1. **P0-1 rescued the wrong copy of the running files.** The commit's headline
   properties all hold — but for at least six files the version that is *actually
   running in production* is the uncommitted working-tree copy the commit
   deliberately skipped, and what got committed is the superseded version. The
   commit banks a snapshot that was already stale when it was taken.
2. **Every CLAIMED row in the tracker was evidenced against `mcm-new`
   (142.93.121.121) on 31 Aug / 1 Sep.** Per `backend-patches/HOSTS.md` (17 Sep)
   that box is now *PBX only — a separate product*, and Unified's switch moved to
   `104.194.8.181` around 10 Sep. The evidence was honest when taken and is
   addressed to a machine that is no longer the target. **Every cited grep marker
   in those rows had to be re-established from scratch; two of them no longer
   exist.**
3. **A zero from the wrong path.** I produced three false "absent" results myself
   during this audit and caught all three only because I ran a control. They are
   recorded inline below rather than quietly dropped, because the same three
   traps are what produced the stale rows in the first place.

---

# TASK A — P0-1, commit `30b6d2a` on `rescue/deployed-source`

## What was claimed

200 files / 32,252 lines of deployed-but-uncommitted production source rescued;
~195 MB of build artifacts excluded; the 119 modified working-tree files left
untouched; pushed to `origin`.

## Verdict: **OPEN** — returned to the builder

Claims 1–4 hold, and hold better than the builder proved them. Claim 5 — the one
that determines whether the row's own stated purpose is discharged — fails.

---

### A1. Does the commit contain what it claims? — holds

| Check | Ran | Result |
|---|---|---|
| Totals, computed not trusted | `git diff --numstat 30b6d2a^ 30b6d2a \| awk …` | `files=200 added=32252 deleted=0` — exactly as claimed |
| Composition | `git diff --name-status` | 199 added, 1 modified (`.gitignore`) |
| Byte-identity, **exhaustive** | `git cat-file -p 30b6d2a:$f \| diff -q - $f` over **all 199** added files | 198 match, 1 differs |
| Negative control for the method | Same command diffing `check-rating-evidence.py` against `install-rating-evidence.sh` | Correctly reports DIFFER — the method is not blind |

The one differing file is `docs/PROGRAM-BOARD.md`, and it is innocent: working
copy mtime `17:53:37`, commit time `17:46:12`, and the diff is the programme
lead's own subsequent state edits. Not a commit-integrity failure.

The builder byte-checked 3 files in 1 module. I checked 199 across all of them,
including the six modules named in the brief. **This part of the claim is
stronger than it was presented.**

Worth noting for accuracy, not as a defect: the commit is not purely "deployed
production source". It also carries `docs/PROGRAM-BOARD.md`, seven
`.claude/agents/*` files and two test-book HTML documents. Fine to commit;
just not what the row says it is.

### A2. Are the build artifacts genuinely excluded? — holds, with a discriminating control

My first check was wrong and I am recording it. `find` at the repo root for
`web-dist`, `web-backup*`, `preimages` returned **nothing**, which would have
read as "the dirs don't exist, so 'excluded' is meaningless". They exist, nested
two levels down under `backend-patches/`. A zero from the wrong path.

Corrected, with the real paths:

- **Size:** `du -sch` over the six directories = **193 MB / 1,403 files**. The
  "~195 MB" figure is accurate.
- **Absence:** `git ls-tree -r --name-only 30b6d2a | grep -c "^<path>/"` = **0**
  for all six, checked against the commit's *full tree*, not just its diff.
- **Control, same modules, same method:**
  `backend-patches/dnd-call-verification/` → **18** entries,
  `backend-patches/sheet-remediation-20260918/` → **10**. The search finds what
  is there.
- **Control, file level:** `git cat-file -e 30b6d2a:<path>` returns PRESENT for
  `backend-patches/dnd-call-verification/backend/dialplan_service.py` and ABSENT
  for six artifact files sampled across all six excluded directories.
  *(My first attempt at this control used `dnd-call-verification/README.md` —
  which is not in the commit — and reported the method broken. That is the
  control doing its job.)*
- **Largest blob added by the commit:** 283,909 bytes. No artifact-sized object
  entered the tree.

**One defect inside an otherwise sound exclusion.** The `.gitignore` comment the
commit adds justifies the rule with:

> `# 195 MB across two modules; every byte is reproducible from the source next to it.`

That is false for `preimages/`. Preimages are pre-patch snapshots of live files —
by definition not reproducible from the post-patch source. I hashed all six and
checked each against every blob in repo history:

- 4 of 6 are recoverable from history (`alert.tsx`, `phone.tsx`, `rules.tsx`,
  `package.json` — found at `c803ea5`, `83b6375`, `3d537b0`, `0274094`).
- **1 is not, anywhere:**
  `backend-patches/dnd-call-verification/preimages/dialplan_service.py`
  (283,865 bytes, blob `f6e32008…`, `git cat-file -e` → not in repo). This is
  the rollback baseline for the live switch as it stood before the DND patch.
  277 KB, now excluded by a rule justified on a premise that does not hold for it.

Small, but it is exactly the class of thing P0-1 exists to prevent.

### A3. Is it really off-box? — holds, and I proved more than was claimed

- `git ls-remote origin rescue/deployed-source` →
  `30b6d2a2ee07faad6dd4e28b443928e766f14b85`, matching local HEAD.
- The builder correctly noted this proves only that the ref exists. **I went
  further and proved the blobs are retrievable**, which the builder did not:
  - `git clone --filter=blob:none --depth=1 --branch rescue/deployed-source
    https://github.com/bideptart/mycountrymobile-web.git` into a scratch dir.
  - Pulled seven individual blobs across all six named modules from GitHub on
    demand (`git cat-file -p HEAD:<path>`) and byte-compared each to server 215's
    disk: **7/7 RETRIEVED + MATCH**, including the 283,909-byte
    `dialplan_service.py`.
  - Then resolved **all 199** added paths in GitHub's copy
    (`git cat-file --batch-check`): 199 lines, **0 missing**, and the resulting
    OID+size list is **byte-identical** to the same list computed on 215.
  - Control: corrupting one character of the remote list makes the comparison
    fail, so the comparison discriminates.
  - Control: the artifact path `…/web-dist/packs/js/sdk.js` is ABSENT from
    GitHub's copy too.

A genuine, complete second copy of those 199 blobs exists outside server 215.
**This is the strongest part of the claim.**

### A4. Were the 119 modified files untouched? — holds

- `git status --porcelain` → exactly **119** `M` entries, **0** untracked.
- `comm -12` of the modified list against the commit's 200-file change list →
  **0 overlap**. Control: the same `comm` against the commit list itself → 200.
- **mtime proof, which the builder did not run:** newest mtime among the 119 is
  `2026-09-18 16:06:41`; the commit is `17:46:12`. **Zero** of the 119 have an
  mtime at or after the commit. Nothing rewrote them.
- The 103 entries now ignored are all legitimately ignorable (`dist/`,
  `__pycache__/`, `*.bak-*`, `._*` AppleDouble forks, `node_modules`, logs). No
  real source was swept under the new rules.

### A5. Is the rescued source actually what is deployed and running? — **THIS FAILS**

Nobody asked this. It is the only question that decides whether P0-1's stated
purpose ("if 215 is lost, the source of running services is lost") is discharged.

I compared the **running artifacts on `104.194.8.181`** against the commit.

**Where it works — and it genuinely does, for most of it:**

I sha256'd all 19 `src/*.js` files of the five live consumers on 104 and looked
each hash up in an index of all **3,400** blobs in the commit's tree. 17 of 19
are present in the commit. The live switch dialplan
`/opt/fs-xml-api-1.2.5/dialplan_service.py` hashes to
`89b16f3ee1b23cb907b9c450a9fba0a1be236efd3b122d7f51d47f56c4e136f0` — **byte-identical**
to the committed `backend-patches/dnd-call-verification/backend/dialplan_service.py`.
That is a real rescue of a real running artifact.

**Where it fails.** For these six files, the content running in production is the
**uncommitted working-tree copy** on 215, and the commit captured the older,
superseded version:

| Deployed file on 104 | Deployed sha256 (16) | == worktree on 215 | == committed |
|---|---|---|---|
| `/var/www/prod/video-identity-consumer/src/server.js` | `d71f7af0442ee308` | ✅ `non-ai-propagation/video-consumer/src/server.js` | ❌ (`ace22532…`) |
| `/var/www/prod/campaign-identity-consumer/src/server.js` | `f2a8d159009d63f6` | ✅ `non-ai-propagation/campaign-consumer/src/server.js` | ❌ (`76370c13…`) |
| `…/default-api/dist/services/AuditLogService.js` | `49f09516ba7cf605` | ✅ `default-api/audit-trail/services/AuditLogService.js` | ❌ (`8c08a74f…`) |
| `…/default-api/dist/routers/auditRoute.js` | `de01cde3d7a3145d` | ✅ `default-api/audit-trail/routers/auditRoute.js` | ❌ (`8252e295…`) |
| `…/default-api/dist/middlewares/AuditTrail.js` | `352b39d982f08b60` | ✅ `default-api/audit-trail/middlewares/AuditTrail.js` | ❌ (`62e2a6ec…`) |
| `/opt/usage-meter.py` | `bd151f57979a1451` | ✅ `plans-billing/usage-meter.py` | ❌ (`47da500b…`, the 15 Sep staged patch) |

Byte-level, deployed-to-disk. Not inference.

**And it extends to the compiled TypeScript**, which cannot be hash-matched — so
I used shipping string markers with controls in both directions, against the
running `default-api` dist on 104:

| Marker | Only in the **uncommitted** source | Hits in deployed `dist` |
|---|---|---|
| `"Office policy settings are not valid."` | yes | **2** |
| `validateOfficePolicySettings` | yes | **2** |
| `recordInitialProfile` | yes | **3** |
| `SitePolicyError` *(control — in both)* | — | 25 |
| `site_policy_history` *(control — in both)* | — | 3 |
| `zzz_not_a_real_symbol_zzz` *(control — in neither)* | — | **0** |

The running `default-api` was compiled from source that is **not in the commit**.
The committed `SitePolicyService.ts` has no correlation-id replay protection and
no settings validation; the committed `ProfileSelfService.ts` has no
`recordInitialProfile`. Both of those are live in production right now.

**Why this happened, stated plainly:** "left the 119 modified working-tree files
untouched" was presented as a safety property. It is the cause of the failure.
P0-1's own text says the problem is *"~50 untracked files **plus 23 modified**"*.
The commit rescued the untracked half and skipped the modified half — and the
modified half is the newer, running half. **23 of the 119 modified files are
deployable runtime sources under `backend-patches/`**
(`git diff --name-only | grep '^backend-patches/' | grep -E '\.(js|cjs|py|ts)$' | wc -l` = 23).
I proved 6 of them are live. I did not check the remaining 17 individually.

**Verdict: P0-1 returns to OPEN.** The commit is good work and none of it should
be discarded — but the row cannot be CONFIRMED while the source of running
services still exists only on server 215's disk. What would close it: commit the
23 modified runtime sources (or the subset proven deployed), then re-run the
deployed-hash-to-commit-blob comparison above and show every running artifact
resolving to a committed blob.

**What I could not verify here:** `default-api` ships as `dist/` only — there is
no TypeScript on 104 (`ls -d /var/www/prod/default-api/src` → absent). I cannot
prove byte-correspondence between any committed `.ts` and the compiled output
without rebuilding, and the full `default-api` source tree is not in this repo.
The marker evidence above is strong but is not a byte proof.

---

# TASK B — the CLAIMED rows in `docs/admin-audit-tracker.md`

## The true list — I established it myself

The brief said F3, F5, F6, F7, F11. **That is correct: 5 rows.** For the record,
`grep -c CLAIMED` returns **7**, and the two extra hits are not rows:

- line 27 — the legend table (`| CLAIMED | Agent 1 reports it fixed… |`)
- line 55 — prose inside the *Away dates diversion* HONEST row ("This is
  CLAIMED-but-unconfirmed in …")

Enumerating every `| F<n> |` row and reading its **State cell**: F3, F5, F6, F7,
F11 are CLAIMED. **5 rows, no others**, in this file or under any other casing.

Two rows outside my brief carry non-standard states that the board's own rules do
not allow, and I am flagging them rather than touching them: **F4** is
`**PARTLY DONE — 4 of 11**` (there is no state for "mostly" — that is OPEN), and
**F1**/**F8** use `CORRECTED` and `CLOSED`, which are not in the five-state set.

**The file has not been edited since 16 September** (`stat` → `Sep 16 09:39`),
and all five rows were evidenced **31 Aug / 1 Sep — 18 days ago, against a host
that is no longer the Unified switch.**

---

### F3 — IVR branch — **CONFIRMED as code, cannot be confirmed read-only as behaviour**

*Claimed (observed, not applied, 31 Aug):* the `ivr` branch already exists in the
dialplan at line 1324; row admits it is observation only and "needs a real call".

*Ran, on the live switch `104.194.8.181:/opt/fs-xml-api-1.2.5/dialplan_service.py`:*

```
grep -c 'route_type == "IVR"'    → 2   (lines 5155, 5384)
grep -c '"application": "ivr"'   → 1
control: route_type == "QUEUE"   → 3
control: zzz_bogus_marker        → 0
```

*Found:* the branch is present on the live switch, now in two places, not at the
line number the row cites. The code claim survives the host migration. The row's
own stated retest — a real call to an IVR number — is a live call I am not
permitted to place.

**Verdict: the code observation is CONFIRMED on the correct host. The row stays
CLAIMED until a live call is placed.** *Test that would settle it:* dial an
IVR-routed DID, confirm the menu answers and a digit selection routes; control —
an EXTENSION-routed DID on the same tenant must still ring the desk.

### F5 — business hours — **OPEN. Its own evidence marker no longer exists.**

*Claimed (31 Aug):* clock check landed on mcm-new; evidence cited
`grep -c 'diverting to voicemail'` = 1, file mtime 13:53:54 vs process start
13:53:56, backup `.bak-20260831-135353`.

*Ran, on the live switch:*

```
grep -c 'def business_hours_state'  → 1
grep -c 'diverting to voicemail'    → 0     ← the row's own cited marker
grep -c 'closed_hours'              → 2
control: route_type == "QUEUE"      → 3
control: zzz_bogus_marker           → 0
```

*Found:* **the marker this row hangs its evidence on returns zero on the live
switch**, and the control proves the search works. Every artefact the row cites —
the mtime pair, the backup filename, the process start — belongs to a file on
142.93.121.121 and is unverifiable here.

The *capability* is not gone; it was rebuilt larger. The live file has
`business_hours_state` called from 8 sites (2797, 5023, 5024, 5032, 5040, 5140,
5158), a `closed_hour_action_route()` at 2326, number-level and menu-level
closed-hours routing at 5052/5159, and the EXTENSION→voicemail fallback now
worded *"outside opening hours, no destination set, using voicemail"* (5074).

**Verdict: OPEN.** Not because the feature is broken — it looks better than
claimed — but because **not one line of this row's recorded evidence is true of
the running system**, and a row whose evidence does not hold is OPEN by the
board's own rule 2. It needs re-evidencing against 104 and then a live call.
*Test that would settle it:* an inbound call to a DID with configured hours,
placed outside those hours, reaching the configured closed destination; control —
the same DID inside hours must ring through untouched.

### F6 — voicemail — **the premise is now stale. Voicemail is live and recording.**

*Claimed (investigated, 31 Aug):* `save-voicemail.lua` is a complete
implementation; zero recordings exist because no number has ever routed to
voicemail (23 DIDs: EXTENSION 21, QUEUE 1, AI 1, VOICEMAIL 0); the one real
defect is that the container holds **zero audio files of any format**.

*Ran, in the live `mcm-freeswitch` container on 104 (started 2026-09-10 14:49):*

```
ls /etc/freeswitch/scripts/save-voicemail.lua      → present, 184 bytes
grep -n 'function voicemail_save' functions.lua    → 312   (same line as claimed)
control: find scripts -name '*.lua' | wc -l        → 34    (the row said 56 — different box)
find /usr/share/freeswitch/storage -type f         → 0
find /usr/share/freeswitch/sounds  -type f         → 0
find / -xdev \( -name '*.wav' -o … \) | wc -l      → 0
```

**That last zero is false, and I nearly reported it.** `/opt/call-recordings` is a
bind mount, so `-xdev` skipped it. Checked from the host side:

```
find /opt/call-recordings -name '*.wav' | wc -l              → 486
  …of which under storage/voicemail/                         → 465
newest: 2026-09-18 15:23  msg_d1f8e1e5-….wav   (87 KB, today)
created today: 55 wavs;  last 7 days: 421
```

The path shape is exactly what F6 predicted:
`/opt/call-recordings/storage/voicemail/default/<accountcode>/msg_<uuid>.wav`,
each with a `.wav.uploaded` sibling — so the upload-to-object-storage path
completes for voicemail.

*Found:* **voicemail works, end to end, in production, today.** The row's central
factual claim ("zero recordings exist; no number has ever routed to voicemail")
is 18 days out of date. The store moved off `/usr/share/freeswitch/storage`.

**Verdict: the investigation's conclusions are superseded by reality — the row
should be rewritten, not promoted.** I will not mark it CONFIRMED, because what
it claims is no longer what the system does; a row whose text is wrong cannot be
"confirmed" even favourably. The empty sounds tree is still real (0 audio files
under `/usr/share/freeswitch/sounds`), so the cosmetic `vm-goodbye.wav` gap
persists — no data loss, as the row correctly reasoned.

### F7 — call recording — **the sequencing condition was met, and recording is now ON. Two new defects.**

*Claimed (investigated, 31 Aug):* recording has never worked; four gaps —
(1) `fs_upload_url` undefined, (2) nothing in the dialplan calls `record_session`
or any recording script, (3) `fs_put_call_logs` undefined, (4) the stored
recording policy is read by nothing. Blocked: **"Recording must not be switched
on before [server-side permission checks are] real."**

*Ran, live:*

| Gap | Check | Today |
|---|---|---|
| 1 | `grep fs_upload_url config.lua` | **still 0** — undefined |
| 3 | `grep fs_put_call_logs config.lua` | **still 0** — undefined |
| — | control: `grep fs_media_api_addr config.lua` | line 4, present — the file and grep both work |
| 2 | `grep -n start_record dialplan_service.py` | **line 3647**: `{"application": "lua", "data": FS_SCRIPTS + "start_record.lua"}` |
| 2 | `grep -n upload_recording dialplan_service.py` | **lines 3379, 3646** — `api_hangup_hook` registered |
| 4 | `grep -n recording_actions\|effective_recording_policy\|should_record` | `company_recording_policy` (3155), `effective_recording_policy` (3204), `campaign_recording_policy` (3247), `should_record` (3351), `recording_actions` (3631), invoked from **8 gated call sites** (4295, 5268, 5354, 5393, 5441, 5483, 5811, 5972) |

*Found:* **gaps 2 and 4 are closed. Recording is built, policy-gated (company →
site hierarchy, direction-aware, with a two-party-consent notice scope) and
running.** `/opt/call-recordings/tmp` holds 16 call-recording wavs dated 16–18
Sep, newest `2026-09-18 10:41`.

I also re-fell into the exact trap F7 documents: `grep -rl` for the recording
scripts showed `dual_leg_record.lua` and `record_with_prompt.lua` citing each
other — reference, not usage. The real caller is the dialplan at 3647. Control:
the same method on `callcenter-queue.lua` correctly finds `cc_agent_leg.lua`.

**On the blocking condition — good news, and I want to be precise about its
limits.** The deployed `default-api` route file on 104 now reads:

```js
mediaRoute.get("/:uuid/:type/:file_name", AuthMiddleware,
  RequirePermission("reports.action.call_recording_listen",
    { when: req => String(req.params?.type ?? "").toLowerCase() === "recording" }))
```

`call_recording_listen` resolves in the deployed `helpers/permissionTree.js`, the
unauthenticated `/direct/` route's `DIRECT_PUBLIC_TYPES` is `{fax,
video_recording}` — recording is not in it — and `mediaRoute.js` mtime
(14 Sep 14:10) predates the running process start (18 Sep 14:20), so the guard is
in the running process, not merely on disk. **So a server-side check exists and
F7's precondition appears to have been honoured rather than violated.** I am
*not* marking P0-5 anything: I did not attempt the attack-plus-control proof that
row requires, and I should not — that needs a minted token and is the Security
owner's job.

**Two new defects I am filing, not fixing:**

- **B-NEW-1 — recorded calls are not reaching object storage.** All 16 wavs in
  `/opt/call-recordings/tmp` have **zero** `.uploaded` markers, plus 5 more in
  `tmp/unresolved` dating to 1 Sep. Control: every voicemail wav under
  `storage/voicemail/` *does* have a `.uploaded` sibling, so the marker
  convention and the upload path both work — they are just not completing for
  call recordings. Very likely gaps 1 and 3, still open: `upload.lua` reads an
  undefined `fs_upload_url`. Only 14 MB so far and the box has 826 G free
  (F7's "20 G free" figure was the old host), so this is a correctness and
  data-retention problem, not a disk emergency.
- **B-NEW-2 — F7's four "gaps" are now half true and half false in a row nobody
  has updated**, which is how someone rebuilds a working feature.

**Verdict: OPEN, rewritten.** Not CONFIRMED: the row's premise ("has never
worked") is false today. Per the brief I make no recommendation about enabling
recording — it is already enabled, which is itself the finding.

### F11 — call queue exit — **CONFIRMED as code on the live switch; behaviour needs a live call**

*Claimed (1 Sep):* the service returns the queue's own timeout and exit on every
answer, and `callcenter-queue.lua` takes that exit instead of ending the call;
before this a caller waited out a hardcoded 60 seconds and was hung up on.

*Ran, in the live container:*

My first pass looked wrong — `max_wait_time`, `after_max_wait_time`, `exit_action`
all returned **0**. **That is the exact search trap F11 itself documents, and I
walked into it.** The control saved it: `callcenter` → 19, `zzz_bogus` → 0, so the
file and the grep were fine and the *names* were wrong.

Searching for what is actually there:

```
line   62: local queue_exit_destination = nil
line   68: local queue_exit_taken = false
line  347: -- the wait was hardcoded to sixty seconds and the exit was never read, so a
line  349: if data.exit and data.exit.type and data.exit.value then
line  355:   local told_timeout = tonumber(data.queue_timeout)  → overrides the default
line 1946: take_queue_exit = function() … handles EXTENSION / VOICEMAIL / menu …
called at 1920, 2045, 2308
line   62: local queue_timeout = tonumber(session:getVariable("cc_queue_timeout")) or 60
```

*Found:* the fix is present and live, including the comment quoting this very
defect. The hardcoded 60 survives only as a fallback when the service sends no
timeout, which is correct. `callcenter-queue.lua` mtime is 18 Sep 12:58, later
than the container start (10 Sep) — but that is **not** a stale-process failure:
`mod_lua` loads the script per call, so the file *is* the running code. I am
saying so explicitly because the file-newer-than-process rule would misfire here
if applied mechanically.

**Verdict: the code fix is CONFIRMED on the live switch. The row's own retest —
a real call to a queue with every agent signed out — I cannot place.**
*Test that would settle it:* call a queue whose `settings.ring_strategy` block
has an exit configured, with all agents signed out, and confirm the caller
reaches the configured destination after the queue's own timeout; control — a
queue with no exit configured must behave exactly as before.

---

## Also found, outside my brief — board row P1-2 is stale

Board P1-2 and the tracker's *Away dates diversion* row both rest on:
"`closed_hour_action` appears **zero** times in the live dialplan."

On `104.194.8.181` today:

```
grep -c closed_hour_action  /opt/fs-xml-api-1.2.5/dialplan_service.py  → 7
  2326: def closed_hour_action_route(operational_hours)
  2798: route = (person_route(hours.get("closed_hour_action"), own_ext)
  2799:          or person_route(incoming.get("closed_hour_action"), own_ext))
  5052: number_route = closed_hour_action_route(number_hours)
  5159: menu_route   = closed_hour_action_route(menu_hours)
control: grep -c 'business_hours_state('  → 8
```

Line 2797–2803 is a **per-person** closed-hours divert ("personal hours closed"),
which is precisely what those rows say does not exist. **P1-2 needs a fresh audit
pass; it may no longer belong at HONEST, and the screen may now be
under-claiming.** I am not moving it — I was not asked to, and it deserves its
own controlled retest.

---

## What I could NOT check, and why

1. **Any behaviour requiring a live call.** F3, F5, F6 and F11 all reduce to "the
   code is there; does the call do it?" I am barred from placing calls and did
   not. Each row above names the exact call and its control.
2. **Byte-correspondence between committed TypeScript and the running
   `default-api`.** Only `dist/` exists on 104; the full source tree is not in
   this repo. Marker greps with controls are the best available and are not a
   byte proof.
3. **The 17 other modified runtime sources.** I proved 6 of the 23 are live. The
   remaining 17 were not individually traced to a deployed artifact.
4. **Whether the recording ACL actually holds under attack.** I confirmed a
   server-side `RequirePermission` guard exists in the running process. I did not
   attempt to bypass it, which is what P0-5 requires and what a minted token
   would need. P0-5 stays OPEN and this report does not touch it.
5. **Tenant database state** (e.g. F7's "`recording_file` set on zero of 5,987
   calls", F6's DID route-type census). I did not query any tenant database. A
   read-only `COUNT(*)` would settle both and is the obvious next step for
   whoever owns those rows.
6. **`142.93.121.121`.** Not reached, and deliberately so — per `HOSTS.md` it is a
   different product and reaching it would have reproduced the original error.

---

## Summary of verdicts

| Item | Was | Verdict | One-line reason |
|---|---|---|---|
| **P0-1** | CLAIMED | **OPEN** | Claims 1–4 hold and then some; but 6 running production files are the uncommitted copy the commit skipped, so the source of running services is still only on 215 |
| **F3** | CLAIMED | **CLAIMED** (code CONFIRMED on the right host) | Branch present at 5155/5384 on 104; needs a live IVR call |
| **F5** | CLAIMED | **OPEN** | Its cited marker `diverting to voicemail` returns 0 on the live switch (control passes); every artefact it cites belongs to a retired host |
| **F6** | CLAIMED | **OPEN — rewrite** | Premise is stale: 465 voicemail wavs exist, 55 today. Voicemail works |
| **F7** | CLAIMED | **OPEN — rewrite** | Gaps 2 and 4 closed, recording is live and policy-gated; gaps 1 and 3 still open and recordings are not uploading |
| **F11** | CLAIMED | **CLAIMED** (code CONFIRMED on the right host) | `take_queue_exit` live in `callcenter-queue.lua`; needs a live queue call |
| **P1-2** | HONEST | **needs retest** | `closed_hour_action` now appears 7 times on the live switch, including a per-person divert |
| **B-NEW-1** | — | **OPEN** | 21 call recordings on disk since 1 Sep, zero `.uploaded` markers; control — voicemail wavs all have them |

**Nothing in this report was promoted to CONFIRMED.** Two rows have their *code*
confirmed on the correct host and stay CLAIMED pending the live call each row
itself specifies. That is the honest resting place for them.
