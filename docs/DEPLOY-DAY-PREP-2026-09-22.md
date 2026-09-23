# Deploy-day preparation — Stage 1 · 22 September 2026

**Status: TESTED.** Not CONFIRMED, not MERGED, not DEPLOYED. **Nothing was
applied.** This whole exercise was READ-ONLY on 181: every byte read with
`cat`, `md5sum`, `stat`, one `tar` stream to stdout and one `SELECT` against
`information_schema`. Four patchers were run **in place on 181 in dry-run
mode**, piped to `python3` from stdin so not one byte of them was left on the
host. The write control at the end of §4 is how that claim is measured rather
than asserted.

Host names, beside every number below: **181** = `104.194.8.181`
(`ssh mcm-api-new`), the live API host. **215** = this build machine.

Branch `release/customer-account-rc2-20260921`, from tip `f97748df`.

---

## 0. What changed on 181 since the last proof, and what it cost

At **07:25:30 UTC on 22 September 2026** a session that is not this one applied
a patch named `ai2` to 181. Measured, not taken on trust:

| File on 181 | mtime | md5 before (21 Sep read) | md5 now |
|---|---|---|---|
| `/var/www/prod/default-api/dist/app.js` | 22 Sep 07:25:30.051 | `7d4da60a1866599cf12648bddf215aa6` | `b12a943227b451759deba7981ca3eee5` |
| `/var/www/prod/campaign-api/dist/src/index.js` | 22 Sep 07:25:30.011 | — | `9ace1fbe5fa6e5e43973a57661f251e1` |
| `/var/www/prod/default-api/.env` | 22 Sep 07:25:30.005 | — | not read; names only, §5 |
| `/var/www/prod/chat-api/.env` | 22 Sep 07:25:29.986 | — | not read |
| `/var/www/prod/sms-api/.env` | 22 Sep 07:25:30.001 | — | not read |

**`app.js` is the only file in this release's blast radius that moved.** That is
not an impression. The 22 Sep read took the **whole** `default-api` +
`tenant-api` dist — **728 files** — and compared it path by path with the 21 Sep
18:30 closure. Exactly one path disagreed, and the diff on it is one line:

```
-    "https://ai.mycountrymobile.com",
+    "https://ai2.mycountrymobile.com",
```

near line 87, inside the CORS origin list. It is nowhere near the router-mount
block any package in this release anchors on.

**Neither `default-api` nor `campaign-api` has been restarted since.**
`default-api` is pid **475745**, started **21 Sep 11:16:54**; `campaign-api` is
pid **458912**, started **21 Sep 11:04:35**. Both are older than the files
written at 07:25, so **the `ai2` change is on disk and is not running.** Nothing
in this release depends on it either way, but a deploy-day restart of
default-api will pick it up, and whoever ships it should know that.

### The five files our ladders start from — re-verified, all unchanged

| File on 181 | expected | read 22 Sep 07:58 | |
|---|---|---|---|
| `socket-api/dist/src/index.js` | `93518945669af4363c6c261adae54400` | same | OK |
| `/opt/esl-manager/lib/index.js` | `1d1c58dc0c1da978fae1f559970d5753` | same | OK |
| `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `22be917025c0fb7b5d84f815a3f76630` | same | OK |
| `default-api/dist/controllers/UserController.js` | `b346ec0601c72e79bf94fdd17a98aa4d` | same | OK |
| `default-api/dist/controllers/AuthController.js` | `52f2989ae5e68be2928e9f9cf4ca008e` | same | OK |

---

## 1. The dated read — `backend-patches/live-bytes-181/20260922T0758Z/`

Taken read-only from 181 at **07:58 UTC, 22 September 2026**.

- **59 named files** laid out as 181's own absolute paths, `MD5SUMS` beside
  them, and `READ-FROM-181.txt` carrying the md5, mtime and size as read **on
  181 itself**. The two agree on all 59. Two more paths read `ABSENT` on 181
  and are meant to —
  `default-api/dist/services/settingsResolver.js` (C5 installs it) and
  `default-api/dist/services/voicemailRetentionRules.js` (C10 installs it).
- **The whole `default-api` + `tenant-api` dist as one 728-file tarball**,
  minus source maps, backups and `.orig`. Where the named read and the closure
  share a path they agree — **0 disagreements**, checked, not assumed.
- 16 paths are new since the 21 Sep read, added because a Stage 1 patcher pins
  or reads them and nobody had photographed them: `app.js`,
  `routers/TenantRouter/tenantDepartment.js`, `services/policyRegistry.js`,
  `services/SecurityAlertApiService.js`, `services/SocketApiService.js`,
  `middlewares/PrivateCallAuth.js`, `constants/workdayPermissions.js`,
  `models/DIDNumber.js`, `models/QueueModel.js`,
  `controllers/Tenant/TenantDepartmentController.js`,
  `controllers/CallQueue/CallQueueControllerNew.js`, `routers/crmRoute.js`,
  `tenant-api/dist/middlewares/TenantAuthMiddleware.js`,
  `chat-api/dist/src/index.js`, `campaign-api/dist/src/index.js`.

### The secret scan ran BEFORE anything was added to git

`bash scripts/scan-for-secrets.sh` on host 215 — **exit 0**, its ten planted
controls all found.

- **socket-api's bundle is REDACTED**, with the established 259-byte
  **same-length** placeholder. The live bytes are byte-identical to the 21 Sep
  read, so redacting today's copy reproduces that replica exactly: **one**
  differing span, at **offset 1654**, **259 bytes** long, and the result is
  `cmp`-identical to the committed 21 Sep replica. The both-md5s discipline is
  kept in `MD5SUMS`: **live `93518945669af4363c6c261adae54400`**, **committed
  `22228aaa304a379d0c84e226ac0d05fa`**. Redaction is not rotation — 181 still
  holds the original.
- Four other lines matched, in `controllers/AuthController.js` (74, 92, 93) and
  `controllers/CRMController.js` (59). They are **not redacted**, and the
  reason is measured rather than assumed: the scan's own per-line md5s are
  **identical** to the 18:06 read's — `8708a09f…`, `ca3f64f4…`, `907af5ac…`,
  `d8fc2617…` — so they are the same lines the allowlist already adjudicates as
  three public OAuth identifiers and one `YOUR_C<uuid>LIENT_SECRET` placeholder.
  Redacting them would break the content anchors `c1-settings-privilege` and
  `c1-guard-dist` steps 6 and 7 match on, for no security gain. Both paths are
  on `.github/secret-scan-allowlist.txt` with that measurement written down.
- The whole-tree sweep uses `grep -I`, which **skips the closure tarball
  because it is binary**. The closure was therefore unpacked and swept on its
  own, with a planted control: **one** hit, the same refuted
  `YOUR_CLIENT_SECRET` placeholder, and the 21 Sep closure has exactly the same
  one. No credential is printed anywhere in this document.

---

## 2. Pins re-cut — documented SETS, never a blanket override

Because only one live file moved, **exactly one pin needed re-cutting.**

### `default-api/dist/app.js` — `c12-service-half`, the only package that pins it

`backend-patches/default-api/c12-service-half/install_c12.py` held
`"pre_md5": "7d4da60a…"` as a bare string. It is now a `{hex: why}` map, which
`accepted_pre()` already supported:

| md5 | why it is in the set |
|---|---|
| `7d4da60a1866599cf12648bddf215aa6` | live on 181 at the 21 Sep 18:30 read, nothing else applied |
| `b12a943227b451759deba7981ca3eee5` | live on 181 at the 22 Sep 07:58 read, after the `ai2` CORS edit |

**No hash was deleted.** `README.md` §2 carries both.

**A repository-wide search for `7d4da60a` finds four places**, and only one is a
pin: `install_c12.py:85` (re-cut), `c12-service-half/README.md` (re-cut), and
two audit documents that record what was true on 21 September and are left
alone. **No other package edits `app.js`.**

### Do the anchors still match, on today's bytes?

This is the question the `ai2` patch made worth asking, and it is answered by
counting, on the 07:58 bytes, every anchor every c12 edit uses. **Exactly one
occurrence is required; all five files pass.**

| c12 edit target | live md5 today | in the pin set? | anchors, on today's bytes |
|---|---|---|---|
| `app.js` | `b12a9432…` | **yes, after the re-cut** | `block_from` 1, `block_to` 1, `anchor` 1 |
| `routers/callQueueRoute.js` | `e409dee0…` | yes | `block_from` 1, `anchor` 1 |
| `routers/TenantRouter/tenantDepartment.js` | `81c9edd3…` | yes | `block_from` 1, `anchor` 1 |
| `services/DeletedUserService.js` | `5aa482d1…` | yes | both ops: `block_from` 1, `anchor` 1 |
| `controllers/UserController.js` | `b346ec06…` | yes | `block_from` 1, `block_to` 1, `anchor` 1 |

**No anchor is broken, so no Stage 1 step is BLOCKED on an anchor.** The `ai2`
edit landed in the CORS array, not in the router-mount block.

### Every other pin in Stage 1 — checked, none invalidated

Every other live file a Stage 1 patcher pins is byte-for-byte what the release
was built against, because the 728-file comparison found only `app.js` moved.
The measured before-md5s are in §4's table.

### What `app.js` becomes, so the developer can check it landed

Measured on 215 against a throwaway copy of today's real bytes:

| | |
|---|---|
| `app.js` before | `b12a943227b451759deba7981ca3eee5` |
| `app.js` after `install_c12.py --apply` | **`6d2fd3718695b512240206961dc4a9f6`** |
| `node --check` on the result | exit 0 |
| second `--apply` run | exit 0, prints `Already installed. Nothing was written.`, md5 **unchanged** — idempotent, proven by running it twice |

> The post-md5 in `DEPLOY-CHAINS-RC2-2026-09-21.md` predates the `ai2` edit and
> does not name `app.js` at all. `6d2fd371…` is today's number and it will be
> wrong again the next time anybody patches 181.

---

## 3. `scripts/prove-deploy-chains.sh` against the new copies — exit 0

```
bash scripts/prove-deploy-chains.sh <a work dir OUTSIDE the repo>
```

Host 215. It contacts no host. **Exit 0 · 326 checks passed · 0 failed · 59
rollbacks in exact reverse**, the replica byte-for-byte back and nothing left
behind. It built its replica from `20260922T0758Z` — the run prints that, and
the printed name is now derived rather than hard-coded.

**The first run was exit 1, with one failure, and it is worth reading.**

```
DISAGREES with the c12 closure: app.js
FAIL  c12's own 156-file closure agrees with today's read   expected 0, got 1
```

`c12-service-half` ships its own 21 September closure, and that closure's
`app.js` is the pre-`ai2` file. **A dated read is never rewritten to make a gate
green**, so the movement is recorded in the script as a from→to **pair** —
that path, those two hashes, and nothing else. Another path, or those two on a
third hash, still fails. The count that the allowance fired is asserted too
(`the named move … is present  1`), so it cannot rot into a dead branch that
nobody notices.

**One correctness fix fell out of the same run.** The check labelled *"the 18:06
file read agrees with the 18:30 dist closure"* had those two times hard-coded,
and started lying the moment a newer read landed. It now names the two reads
actually in use.

---

### The gates, read directly, host 215

| Command | Exit |
|---|---|
| `bash scripts/scan-for-secrets.sh` | **0** |
| `bash scripts/prove-deploy-chains.sh <work dir>` | **0** — 326 checks, 0 failed |
| `npm run test:core` | **0** — 2 suites SKIPPED, both for the pre-existing documented reason (they need `express`, `sequelize` and `mongoose`, which this website does not depend on). **A skip is not a pass**, and the one c12 suite that exercises the re-cut `app.js` pin, `install-patcher.test.cjs`, **ran** and passed |
| `npx tsc -b --force` | **0** — no TypeScript was touched; run as a sanity check |

> `npm run build` was **not** run end to end. This change touches no `src/`
> file — only `.py`, `.sh`, `.md` and the dated read — so `vite build` has
> nothing of this work to compile. Say so rather than imply a full build.

**The `campaign-api` bundle was read and then deliberately not committed.** The
core gate's naming test refused it: the vendor bundle carries the reference
platform's name as a standalone proper noun. No package in the deploy order
touches that file; it was read only because `ai2` rewrote it. Its md5
`9ace1fbe5fa6e5e43973a57661f251e1` and mtime are in `READ-FROM-181.txt` as read
on 181 itself, and `MD5SUMS` says why the bytes are absent.

---

## 4. Stage 1 dry runs

**Stage 1, as this document draws the line:** RC2 §3 Step 0 (`audit-outcome`)
through the `default-api` / `tenant-api` / `crm-integration-api` steps —
Steps 0, 1, 2, 3, 5, 7, 8, 9, 9b and 10. **Excluded from Stage 1:** Step 4
(socket-api, esl-manager), Step 6 hops 1–5 (the `fs-xml-api` switch chain), and
Step 11 (sandbox only, never 181). **Step 6 hop 6**
(`default-api/c13-routing-options` on `services/policyRegistry.js`) is a
`default-api` file but it belongs to **Stage 2**: it must go *after* the switch
reads the key, or three honest read-only previews become three inert controls.

> **CORRECTION, 22 September 2026 — Step 5c.** This section's dry runs cover
> Step 5c but not the fact that **`d6-menu-delete-keeps-routing` goes AFTER
> `contact-center-authz/patch_tenant_queue_series_scope.py`**, which is Step 3
> and writes the same `controllers/Tenant/TenantController.js`. D6 was applied
> here to the pristine file, so 181 is on `ba9bf891` — a position the ORDER
> cannot produce. The corrected hop is `94401c96` → **`aec06e54`**, and the
> six-command remedy for the host's current state is in
> **RC2 §3 Step 5c**, every hop with its expected before and after md5,
> verified on 215 by running that exact sequence against a replica.
>
> `d6`'s second file (`d5ba3a07`) and `d7`'s controller (`c84c54b7`) are **on**
> the order and need no remedy.

### 4a · Dry-run IN PLACE on 181, against the real live tree

Only patchers that need no sibling files on disk can be driven this way. They
were **piped to `python3` from stdin**, so nothing was copied to 181.

| Step | Patcher | Exit | What it says it would change |
|---|---|---|---|
| 5 | `default-api/patch_tenant_client_auth_header.py` | **0** | **THREE** files: `services/TenantApiService.js` `4e124915`, `services/admin/TenantApiService.js` `c5177405`, `helpers/tenantHelper.js` `68ee8bf0` — "anchor found; the patch fits" on each. `CHECK ONLY: 3 file(s) would change. Nothing written.` |
| 5 | `tenant-api/patch_tenant_internal_auth.py` | **0** | `middlewares/TenantAuthMiddleware.js` `c163590e` — "anchor found exactly once; the patch fits", plus its own reminder that default-api must already be sending |
| 10 | `crm-integration-api/patch_crm_owner_scope.py` | **0** | `dist/src/index.js` `7039913a`, control string found 1×, both anchors 1×, would add 256 bytes across 2 filters |
| 10 | `crm-integration-api/patch_integration_health.py` | **0** | same file, anchor 1×, would add 342 bytes |

**THE WRITE CONTROL.** Before and after the four runs,
`find /var/www/prod /opt/fs-xml-api-1.2.5 /opt/esl-manager -newermt '2026-09-22 07:58:00' -type f`
was run on 181. The two lists are **identical**, and hold only live service log
files that the running services write continuously — **no `dist` file, no
`.env`, no backup**. The same `find` with a **07:20** cutoff returns
`/var/www/prod/campaign-api/dist/src/index.js`, the file `ai2` wrote at 07:25,
which is the positive control that proves the search works. A zero from the
07:58 search would otherwise prove nothing.

> **One near-miss worth recording.** The first attempt used `ssh -n`, which
> redirects stdin from `/dev/null` — so `python3 -` received an **empty
> program**, ran nothing and exited **0**. Four green ticks, all meaningless.
> It was caught because the harness also prints the stdout line count and
> refuses to report an empty log as a pass. If you rebuild this, keep that.

### 4b · Dry-run on 215, against a replica of today's real live bytes

The rest of Stage 1 cannot be dry-run in place without copying its package
directory to 181, because each patcher locates its payload files from
`__file__` (and `apply-audit-outcome-columns.sh` from `BASH_SOURCE`). **Copying
a package to 181 is a write, and this task forbids it.** So they were run on
215 against a replica unpacked from the 07:58 closure — the same bytes, each
verified against 181's own `md5sum`.

Each package ran against a **pristine** replica, so a package that chains on a
predecessor refuses. **That refusal is the order being enforced, not a defect.**

| Step | Patcher | Exit | Wrote | What it would change | Expected post-md5 |
|---|---|---|---|---|---|
| 1 | `c1-guard-dist/apply-workday-permission-keys.sh` | 0 | nothing | `constants/workdayPermissions.js` `20fd43c7` — 6 edits, each at exactly 1 site | `67a1f95d` |
| 2 | `c1-settings-privilege/apply-settings-privilege.sh` | 0 | nothing | installs `helpers/settingsPrivilege.js` (`adb215c6`), patches `UserController.js` `b346ec06` and `AuthController.js` `52f2989a` | Auth → `c8c98ee6` |
| 3 | `c1-guard-dist` e02–e13 | — | — | covered as a ladder by §3, not re-run per package here | see §3 ladder |
| 5 | `c2-recordings-scope/patch_default_api_recording_scope.py` | 0 | nothing | installs 3 modules; patches `routers/mediaRoute.js` and `services/TenantApiService.js` | media → `b00e2893` |
| 5 | `c2-ai-recap-scope/patch_default_api_ai_recap_scope.py` | **1** | nothing | **REFUSES**: reuses c2-recordings-scope's decision and lookup. Correct — the ORDER puts it straight after | `4da28469` |
| 5 | `account-people-truth/apply-dist.sh` | 0 | nothing | `controllers/UserController.js` | `fbf01b0c` |
| 5b | `c7-delete-keeps-routing/patch_c7_delete_keeps_routing.py` | 0 | nothing | `controllers/UserController.js` `b346ec06`, anchor block 1× | on pristine: `d30bd3c6`; **in the ladder**: `739699b9` |
| 7 | `c6b-governed-writers-final/patchers/patch_c6b_user_controller.py` | 0 | nothing | `controllers/UserController.js` after C7; installs `services/governedFieldGuard.js` | on pristine+C7: `21c49b54`; **in the ladder**: `1accce1e` |
| 7 | `c6b-governed-writers-final/patchers/patch_c6b_person_delete_routing.py` | 0 | nothing | `controllers/UserController.js` after C7 and c6b/user; installs `services/governedWriteGuard.js` | on pristine+C7+c6b/user: `616da3ec`; **in the ladder**: `4f182a38` |
| 5 | `c14-reserved-role-names/patch_c14_reserved_role_names.py` | 0 | nothing | `controllers/Roles/index.js` `009cd40e`; installs `lib/reservedRoleNames.js` (`bf8bd5d0`) | `522d413c` |
| 5 | `default-api/patch_tenant_client_auth_header.py` | 0 | nothing | the same 3 files as 4a | `2d75e283` |
| 7 | `c5-settings-resolver/patch_c5_settings_resolver.py` | 0 | nothing | `middlewares/CompanyPolicyLock.js` `90de325b` | `6a9e3864` |
| 7 | `c5-settings-resolver/patch_c5_did_caller_id.py` | 0 | nothing | `controllers/DID/DidController.js` `dc6853b4` | `2e43cf0e` |
| 7 | `c5-apply-scope/patch_c5_apply_scope.py` | **1** | nothing | **REFUSES**: `services/settingsResolver.js` is not installed. Exactly the documented existence chain | `28421080` |
| 8 | `c10 …voicemail_pin_policy.py` | 0 | nothing | `middlewares/VoicemailPinPolicy.js` `770c8580` | `23e19702` |
| 8 | `c10 …retention_sweep.py` | 0 | nothing | `services/RetentionSweepService.js` `a5a6899d` | `f0ab7a38` |
| 8 | `c10 …voicemail_listen_grant.py` | 0 | nothing | `routers/mediaRoute.js` `460c4100` | after c2: `c6c9abae` |
| 8 | `c10-voicemail-access/patch_default_api_voicemail_access.py` | 0 | nothing | installs 3 modules; 2 guards on `mediaRoute.js`, 4 on `tenantRoute.js`, 1 on `SitePolicyController.js` | media → `731ffd59` |
| 8 | `c10-voicemail-access/patch_tenant_api_voicemail_access.py` | 0 | nothing | installs 2 utils; 3 edit blocks in `CallListRepository.js`, 2 in `VoicemailController.js` | `cf00986c` |
| 9 | `c12-service-half/install_c12.py` | 0 | nothing | 20 new files + the five anchored edits of §2 | `app.js` → **`6d2fd371`**, `UserController.js` → `b0cc3ed9` |
| 9b | `person-office-transfer/patch_person_office_transfer.py` | 0 | nothing | installs `helpers/personOfficeTransfer.js` (24,301 B) and `controllers/PersonOfficeTransferController.js` (17,712 B); inserts 1,032 B into `routers/userRoute.js` `ac41dd7e` | `d3813123` |
| 10 | `crm-integration-api/patch_crm_owner_scope.py` | 0 | nothing | as 4a | `19220599` |
| 10 | `crm-integration-api/patch_integration_health.py` | 0 | nothing | as 4a | `71004832` |

**THE WRITE CONTROL for 4b.** A whole-tree fingerprint of the 730-file replica
was taken before the first dry run and after the last:
`23d0051d54b0c52f7591c8cf2d5ac169` both times. **Not one dry run wrote a byte.**

> **CORRECTED 22 September 2026. `1accce1e` was never `c7`'s output.** This
> row used to give c7's ladder post-md5 as `1accce1e`. That number is what the
> file reads after c7 AND `patch_c6b_user_controller.py`. C7 alone, at its
> Step 5b position, produces **`739699b9`** — which is what
> `DEPLOY-CHAINS` row 18 has always said and what a rehearsal on the replica
> measures. The mistake was invisible because the two c6b rungs were in no
> published ladder and the proof script asserted neither end of any of the
> three hops.
>
> `c7`'s post-md5 differs between a pristine run (`d30bd3c6`) and its ladder
> position (`739699b9`) because in the ORDER two packages have already moved
> `UserController.js` before it — D-1 at Step 2 and `account-people-truth` at
> Step 5a. **Use the ladder number, not the pristine one.** No anchor needs
> re-cutting for any of the three: they are disjoint regions and each matches
> by content exactly once at every position in the ladder. The full ladder for
> this one file is `fbf01b0c` → c7 `739699b9` → c6b/user `1accce1e` →
> c6b/routing `4f182a38` → c12 `b0cc3ed9`.

### 4c · A finding, and it is not a small one

The internal-auth sender, **step 20 of the ladder**, rewrites **three live
files**. `DEPLOY-CHAINS-RC2-2026-09-21.md` names **one**:

| File on 181 | md5 today | named in the chain document? |
|---|---|---|
| `default-api/dist/services/TenantApiService.js` | `4e12491549d4f16622cdbd3f34e25424` | yes |
| `default-api/dist/services/admin/TenantApiService.js` | `c5177405ef7b8baf9aaaa8847b5d29ea` | **no** |
| `default-api/dist/helpers/tenantHelper.js` | `68ee8bf09a39b186656cb80d24899241` | **no** |

Both extra files are in the closure at those exact md5s, so the chain proof was
patching and rolling them back **silently** — green about files it never named.
A developer backing up "the file this step touches" would have backed up a third
of it. Same class of defect as AUDIT D-A10. Both are now measured by name in
`scripts/prove-deploy-chains.sh`, and §6's byte-for-byte comparison is what
proves they come back. **The document tables in `DEPLOY-CHAINS` and `RC2` still
say one file; correcting them is for whoever owns those documents.**

---

## 5. The hand steps Stage 1 needs, in order

Everything here is for the **owner's developer**, on **181**, **only with the
owner's explicit approval**, and **never while another agent is deploying**.
None of it has been done.

### NO RELOAD WITHOUT THE MODULE-LOAD GATE ON A COPY OF THE LIVE TREE

**Standing rule, added 22 September 2026, and it comes BEFORE the restart rule
because the restart rule cannot help once the process is already crash-looping.**

The restart rule below proves the process is newer than the file. It cannot
prove the process is *alive*, and on 22 September it was not: `pm2 reload
default-api` at 13:04:42 produced a pid newer than every patched file — the
mtime proof passed — and then the service crash-looped for about 70 seconds
because one patched module threw at load.

**`node --check` proves a file PARSES. `pm2 reload` LOADS it.** A file that
parses can still throw at load: a temporal dead zone, a `require` that resolves
to nothing, a missing export, or `RequireWorkdayPermission` on a guard key that
is not in `constants/workdayPermissions.js`. Every one of those stops the
service, and the only evidence is in the process log while the API is down.

So, before **every** restart or reload of a patched service, on a COPY of the
tree **as it stands on the host at that moment** — after the patch, not before:

```bash
# on 215. Reads 181, writes nothing to it, leaves nothing behind.
ssh mcm-api-new 'cd /var/www/prod/default-api && tar -cz --exclude="*.bak-*" dist' \
  > /tmp/live-dist.tgz
rm -rf /tmp/live-replica && mkdir -p /tmp/live-replica
tar -xzf /tmp/live-dist.tgz -C /tmp/live-replica
node scripts/module-load-gate.cjs /tmp/live-replica --service default-api \
  > /tmp/gate.log 2>&1; echo $?
```

**Exit 0, or there is no reload.** The gate contacts no host, opens no database
and listens on no port: the npm boundary is stubbed and everything inside the
service's own dist is loaded for real. `--service tenant-api` and
`--service crm-integration-api` cover the other two shapes.

A copy taken *before* the patch does not count. The gate has to load the bytes
the process is about to load.

### The restart rule, stated once

After every restart, prove the process is newer than the file:

```
stat -c '%y %n' <the file you just patched>
pm2 jlist | python3 -c "import json,sys;[print(p['name'],p['pid'],p['pm2_env'].get('pm_uptime')) for p in json.load(sys.stdin)]"
# or, for a systemd service:
systemctl show <unit> -p ActiveEnterTimestamp
```

**The process must be NEWER than the file.** Today, `default-api` (pid 475745,
21 Sep 11:16:54) is **older** than `app.js` (22 Sep 07:25:30) — that is exactly
the state this check exists to catch.

`pm2` for `default-api`, `tenant-api`, `socket-api`, `crm-integration-api`.
`systemctl` for `esl-manager` and `fs-xml-api` — **neither is in `pm2 list`.**

### In order

| # | Step | Hand action |
|---|---|---|
| **0.1** | `audit-outcome` **migration**, MySQL on 181 | **NOT RUN.** Measured read-only today: `company_audit_logs` exists, but `outcome` **absent**, `status_code` **absent**, index `company_audit_logs_company_outcome_time` **absent**. Controls: `company_uuid` present (1), `zz_not_a_column` absent (0). Run `apply-audit-outcome-columns.sh --apply`, **twice** — the second must print `ALREADY APPLIED`. **It cannot be piped over ssh**: its S0-6 guard needs `BASH_SOURCE`. Copy the script **and `patch-guard.sh`** to the host and run it there |
| **0.2** | `audit-outcome` files | `apply-audit-outcome.sh --apply`. It reads `information_schema` and refuses until 0.1 has landed. Columns before files, always |
| **0.3** | restart | `pm2 restart default-api`, then the mtime-vs-uptime check above |
| **1** | constants before routers | `c1-guard-dist` e01. `RequireWorkdayPermission` **throws at module load** on an unknown key: get this order wrong and **the API does not start** |
| **2** | D-1 settings privilege | `apply-settings-privilege.sh --apply`, then `pm2 restart default-api`, then **watch `pm2 logs default-api` for 60 seconds** — a module-load throw shows there and nowhere else. Then run the D-1 live attack/control pair |
| **3** | rest of `c1-guard-dist` | e02 → e05 → e03 → e04 → **e07 the minter** → e08 → e11 → e12 → e13, restarting default-api after steps 4, 5, 6, 7. **Before e08**: check by hand that no screen still posts somebody else's uuid to the logout route |
| **5** | recordings, people, delete-integrity | c2-recordings-scope → c2-ai-recap-scope → account-people-truth → c7 → c14 → d6 → d7. **The sender (`patch_tenant_client_auth_header.py`) before the requirer (`patch_tenant_internal_auth.py`)** — wrong order and every recording and voicemail call across the two services 401s. Back up **all three** files §4c names, not one. `UserController.js` is an ordering trap: apply one, **re-read the file, re-cut the next patcher's anchors and pin**, continue |
| **5** | restart | `pm2 restart default-api`, then `pm2 restart tenant-api` |
| **7** | C5 then C6 | `c5-settings-resolver` **first** — both later steps refuse without `dist/services/settingsResolver.js`, which is **absent on 181 today** (confirmed in the 07:58 read). Then did-caller-id, then apply-scope, then the C6 governed writers, with `CommonHelper` and `CronController` **LAST** |
| **8** | C10 | `c1-role-model` must have minted `voicemail.action.mailbox_listen` or listen-grant **refuses every voicemail playback for everybody**. Then pin_policy → retention_sweep → listen_grant → `c10-voicemail-access` on both services |
| **8** | migration | `migrations/2026-09-21-voicemail-holds.sql` — **NOT RUN anywhere.** Until it is, the sweep **holds** every company's voicemail. That is the fail-safe direction and it is deliberate. Additive, with a `.down.sql` |
| **9** | C12 | reports clean → **three MySQL migrations** → install → restart → switch packages, per `c12-service-half/README.md` §10. **Both reports must be read by a human first** — deciding who keeps extension 2001 is the business's decision. **Rolling the migration back after people have been given extensions loses those extensions**: roll the service back and leave the columns |
| **9** | restart | `pm2 restart default-api` |
| **9b** | `person-office-transfer` | **LAST on `userRoute.js`** |
| **10** | crm-integration-api | two patchers, order-independent, then `pm2 restart crm-integration-api` |

### Environment variables — measured on 181 today, names only, no value printed

Positive control `APP_PORT` = present (1); negative control `MCM_ZZ_NOT_A_KEY`
= absent (0). **A zero below is real because those two controls work** — the
first attempt used `PORT` as the control, which is not the key this file uses,
and every zero it produced was worthless.

| Key in `default-api/.env` | present today | Stage 1 action |
|---|---|---|
| `PERMISSION_ENFORCE` | yes | **Leave.** C12 reads it |
| `ADMIN_SCOPE_ENFORCE` | yes | **Leave at `report`.** Never flip before D-1 **and** admin-scope provenance are both deployed **and** pair-tested |
| `RETENTION_SWEEP_MODE` | yes (`dry-run`) | **Leave. Never run that job by hand, never flip it to `apply` to test** |
| `COMPANY_POLICY_LOCK` | yes | Existing |
| `OFFICE_POLICY_LOCK` | **no** | Absent → the code default `enforce` applies. Existing behaviour, no action |
| `MONITOR_SCOPE_ENFORCE` | **no** | Stage 2 (socket-api). Not Stage 1 |
| `PUBLIC_WRITE_GUARD` | **no** | Ships `report` when its package lands |
| `C12_ENFORCE` · `VOICEMAIL_SCOPE_ENFORCE` · `RECORDING_SCOPE_ENFORCE` | **no** | Set to `report` with their packages. **Every enforcement switch in this release ships `report`** |
| `INTERNAL_CALL_ENFORCE` · `TRANSCRIBE_LOGIN_REMOVED` | **no** | Stage 2, and both blocked on the internal-secret rotation |

**`.env` on default-api, chat-api and sms-api was rewritten at 07:25 by `ai2`
and none of those services has been restarted.** Whoever restarts default-api
in step 0.3 will also activate whatever `ai2` put in that file. **That is not
this release's change and nobody here has read its contents.** Ask before
restarting.

### Rollback

Every patcher ships `--rollback` and verifies the backup's md5. The order is the
**exact reverse** — the AuthController chain exits 3 if it is not.
`scripts/prove-deploy-chains.sh` proves all 59 rollbacks in exact reverse on a
replica, byte-for-byte.

---

## 6. READY / BLOCKED, per Stage 1 step

"READY" means: the pins match today's live bytes, the anchors match exactly
once, the dry run says what it would change and wrote nothing, and the chain
proof is green. **It does not mean approved, and it does not mean deployed.**

| Step | Package | Verdict |
|---|---|---|
| 0.1 | `audit-outcome` migration | **READY** — measured absent on 181, script refuses if run out of order. **Must be copied to the host, not piped** |
| 0.2 | `audit-outcome` files | **READY**, gated on 0.1 by the script itself |
| 1 | `c1-guard-dist` e01 | **READY** — pin matches, 6 edits at 1 site each |
| 2 | D-1 `c1-settings-privilege` | **READY** — both pins (`b346ec06`, `52f2989a`) still match 181 today |
| 3 | `c1-guard-dist` e02–e13 | **READY** as a ladder (§3). e13 installs but **STAYS `report`** — see below |
| 5 | c2 / people / delete-integrity | **READY**, with the §4c correction: back up **three** files for the internal-auth sender, not one |
| 7 | C5 → C6 | **READY** — `settingsResolver.js` confirmed absent, so the refusal chain is live and correct |
| 8 | C10 | **READY to install.** The voicemail-holds migration is **NOT RUN**, and until it is the sweep holds voicemail — deliberate |
| 9 | C12 | **READY** — this is the one pin the day invalidated, and it is re-cut. `app.js` → `6d2fd371`, idempotence proven by a second run |
| 9b | `person-office-transfer` | **READY**, last on `userRoute.js` |
| 10 | `crm-integration-api` | **READY** — dry-run **in place on 181**, both patchers, exit 0, wrote nothing |

**No Stage 1 step is BLOCKED on a broken anchor.** The one pin the day
invalidated is re-cut as a set, and the `ai2` edit did not touch a single block
this release anchors on.

### Three things that are NOT ready, and are not Stage 1

- **e13 `reports.action.call` must stay `report`.** Flipping it refuses most of
  the **4,108 non-owner users**: the permission key resolves in no seeded role
  tree until the per-company role-tree migration runs, and the owner has ruled
  that migration out on 181. Install it, leave the switch alone.
- **No role migration runs on 181.** Owner's standing decision. Until
  `apply_scope_runs` exists the apply-scope undo answers **503**, and that is
  the correct answer rather than a bug.
- **The internal secret is still the original on 181.** Redaction is not
  rotation. `INTERNAL_CALL_ENFORCE` and `TRANSCRIBE_LOGIN_REMOVED` stay unset.

---

## 7. What this document does NOT claim

- **Nothing was applied, installed, restarted, migrated or backfilled on any
  host.** 181 was read, and four patchers ran there in dry-run mode with the
  write control in §4a proving they wrote nothing.
- **Most of Stage 1 was dry-run on 215, not on 181.** §4b says which, and why:
  those patchers need their package directory on disk, and putting it on 181 is
  a write. The bytes are 181's, verified against 181's own `md5sum`; the
  **filesystem** is not. Permissions, disk space and a file the read did not
  name are not covered by a 215 replica.
- **A green chain proof is not a deployed release.** It proves the bytes land
  where this release says they will, on a copy.
- **These numbers will be wrong the next time anybody patches 181.** `app.js`
  moved between one proof and the next, inside twelve hours. Re-read and re-cut
  on the day: `scripts/recut-pins-for-deploy-day.md`, then
  `bash scripts/prove-deploy-chains.sh`.
- **This is the builder's word.** Status **TESTED**. An auditor marks
  CONFIRMED, from the real files, the real commit and the real live result.

---

## 8. The closing read of 181 — nothing was written

Taken after every dry run in this document, on **181**:

```
find /var/www/prod /opt/fs-xml-api-1.2.5 /opt/esl-manager \
     -newermt '2026-09-22 07:58:00' -type f | grep -vE '/logs/|\.log$|/data/calls.json'
```

**Returns nothing.** The positive control — the same search with a **07:20**
cutoff — returns the five files `ai2` wrote at 07:25:

```
/var/www/prod/chat-api/.env
/var/www/prod/sms-api/.env
/var/www/prod/campaign-api/dist/src/index.js
/var/www/prod/default-api/dist/app.js
/var/www/prod/default-api/.env
```

So the empty result above is a measurement, not a search that was looking in
the wrong place.

And the five ladder-start files, read one last time on 181:

```
93518945669af4363c6c261adae54400  socket-api/dist/src/index.js
1d1c58dc0c1da978fae1f559970d5753  /opt/esl-manager/lib/index.js
22be917025c0fb7b5d84f815a3f76630  /opt/fs-xml-api-1.2.5/dialplan_service.py
b346ec0601c72e79bf94fdd17a98aa4d  default-api/dist/controllers/UserController.js
52f2989ae5e68be2928e9f9cf4ca008e  default-api/dist/controllers/AuthController.js
b12a943227b451759deba7981ca3eee5  default-api/dist/app.js
```

Unchanged from the 07:58 read, `app.js` included.

---

## 9. THE DEPLOYER'S NEXT STEPS — finishing Step 3 after the outage

**Added 22 September 2026, 13:13 UTC.** Written after a read of 181 at that
minute; the read itself is
`backend-patches/live-bytes-181-post-stage1/20260922T1313Z/`, which is kept OUT
of `live-bytes-181/` on purpose so it cannot re-base the release's pins.

### Where 181 actually is

`default-api` pid **2238253**, restarts **226**, started **13:05:31 UTC** —
the recovery reload. Node v22.23.2. The six files
`contact-center-authz/queue-scope-guard` pins:

| File | md5 | Marker |
|---|---|---|
| `constants/workdayPermissions.js` | `d932c7c0` | `MCM_QUEUE_KEYS_V1` — applied |
| `middlewares/WorkdayPermissionGuard.js` | `f693df4e` | `MCM_QUEUE_SCOPE_V2` — applied |
| `routers/callQueueRoute.js` | `ed37c744` | `MCM_QUEUE_SCOPE_V2` — applied |
| `routers/tenantRoute.js` | `8abe4a6e` | `MCM_QUEUE_SCOPE_V2` — applied (+ e13, + c10) |
| `routers/TenantRouter/tenantQueueAlerts.js` | `20bc6035` | `MCM_QUEUE_SCOPE_V2` — applied |
| **`routers/campaignRoute.js`** | **`f3cf7e79`** | **no marker — NOT applied** |

**Five of six.** `campaignRoute.js` is the file that crash-looped the service and
was restored from the patcher's own backup. `/queue/public-info` is unguarded,
exactly as it was before deploy day — nothing regressed, and Step 3 is not done.

### The four steps, in order, and nothing between them

**1 · CHECK. Nothing is written.**

```bash
# on 181
python3 patch_queue_scope_guard.py --root /var/www/prod/default-api/dist
```

It must print, and if it prints anything else **STOP**:

```
routers/campaignRoute.js: f3cf7e79  TO PATCH  [live on 181; no other package patches this file]
PER-FILE PLAN: 5 already applied, 1 to patch
  to patch         routers/campaignRoute.js
require at line 17, first guarded route at line 87 — the define precedes every use
```

The other five must each read `ALREADY APPLIED (carries this package's marker)`.
Exit **0**.

**2 · APPLY. One file moves.**

```bash
python3 patch_queue_scope_guard.py --root /var/www/prod/default-api/dist --apply
```

Expected: `routers/campaignRoute.js` **`f3cf7e79` → `2fb8b49946063191fd0cc822945631ad`**,
with `campaignRoute.js.bak-queuescope-<stamp>` written in the same step. Confirm
by hand, and confirm the other five did not move:

```bash
cd /var/www/prod/default-api/dist
md5sum routers/campaignRoute.js constants/workdayPermissions.js \
       middlewares/WorkdayPermissionGuard.js routers/callQueueRoute.js \
       routers/tenantRoute.js routers/TenantRouter/tenantQueueAlerts.js
node --check routers/campaignRoute.js
```

**3 · THE MODULE-LOAD GATE, on a fresh copy of the live tree. BEFORE the reload.**

```bash
# on 215
ssh mcm-api-new 'cd /var/www/prod/default-api && tar -cz --exclude="*.bak-*" dist' \
  > /tmp/live-dist.tgz
rm -rf /tmp/live-replica && mkdir -p /tmp/live-replica
tar -xzf /tmp/live-dist.tgz -C /tmp/live-replica
node scripts/module-load-gate.cjs /tmp/live-replica --service default-api \
  > /tmp/gate.log 2>&1; echo $?
```

**Exit 0, and the log must say `loaded without throwing: N of N`.** Anything
else and there is no reload — the fault is on disk, not yet in the process, and
the service is still serving. Roll `campaignRoute.js` back from the backup step
2 wrote and stop.

This is the step that did not exist on deploy day. Run against a replica of
181's 13:13 bytes it currently reports **136 of 136 modules loaded, exit 0**;
run against the bytes 181 was running at 13:04 it exits **1** with
`ReferenceError: Cannot access 'WorkdayPermissionGuard_1' before initialization`,
while `node --check` on that same file exits **0**.

**4 · ONLY THEN the reload, with the owner's explicit approval.**

```bash
# on 181 — note the restarts count BEFORE
pm2 jlist | grep -o '"name":"default-api".*"restart_time":[0-9]*'
pm2 reload default-api --update-env
```

Then both proofs, not one:

- **newer**: the new pid's start time is after the mtime of every file patched;
- **alive**: sample `pm2 jlist` twice, 30 seconds apart. **Same pid, restarts
  not moving, uptime climbing.** A crash loop looks exactly like a successful
  reload if you only look once. On 22 September the mtime proof passed while the
  service was looping.

And watch `pm2 logs default-api` for 60 seconds: a module-load throw appears
there and nowhere else.

### Rollback for step 2, if the gate refuses

```bash
cd /var/www/prod/default-api/dist/routers
cp -p campaignRoute.js.bak-queuescope-<stamp> campaignRoute.js
md5sum campaignRoute.js     # must be f3cf7e797ca65c9f4fb43af2f0edc07a
node --check campaignRoute.js
```

Do **not** use `patch_queue_scope_guard.py --rollback` or
`rollback-queue-scope-guard.sh` for this. They take the whole package back, and
`routers/tenantRoute.js` has had e13 and `c10-voicemail-access` stacked on it
since — a package rollback would destroy two later, correct hops to fix one file
that nothing else touches. This is the same reasoning the deployer used at
13:05, and it was right.

**None of the above has been run. Nothing was written to 181.**
