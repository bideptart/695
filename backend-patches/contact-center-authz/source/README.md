# The source side of the S-3 correction

**These patches are for repositories this machine cannot push to.** They are
delivered here, in `bideptart/mycountrymobile-web`, because that is the only
remote this session is permitted to push to, and because the canonical
repository question is open with the owner.

---

## 1. Which repository, and why that one

The best-evidenced candidate, measured on **134.119.214.215 ("215")** on
**2026-09-20**:

| Service | Checkout | Remote | Branch | Head |
|---|---|---|---|---|
| `default-api` | `/home/ucaas/UCAAS/mcm-repos/default-api` | `git@bitbucket.org:mycountry/default-api.git` | `feat/campaign-calling-rules-passthrough` | `97553ab` 2026-09-18 |
| `esl-manager` | `/home/ucaas/UCAAS/mcm-repos/esl-manager` | `git@bitbucket.org:mycountry/esl-manager.git` | `feat/progressive-dialer` | `35db246` 2026-09-14 |
| `socket-api` | `/home/ucaas/UCAAS/mcm-repos/socket-api` | `git@bitbucket.org:mycountry/socket-api.git` | `main` | `ef9a6be` 2026-08-31 |

**Why these and not the other candidates.** `find /home/ucaas -type d -name
default-api` returns ten directories on 215, and nine of them are
`backend-patches/default-api` folders inside frontend worktrees — patch scripts,
not source. `/home/ucaas/UCAAS/mcm-repos/default-api` is the only one with a
`src/` tree of TypeScript (**466 files**), a Bitbucket remote and a September
commit history. `docs/PLATFORM-MAP.md` records the same finding independently,
verified 19 Sep.

**This is a candidate, not a conclusion.** The owner has been asked. Both
patches below are plain `diff -u` against a file path relative to each service
repository's root, so re-targeting them is `patch -p1` in a different checkout
and nothing more.

---

## 2. The defect the audit raised on S-1, re-measured here

**No security fix that is live on 181 exists in the source on 215.** Counted in
`/home/ucaas/UCAAS/mcm-repos/default-api/src`, excluding `.bak` and
`.candidate`:

| Marker, live on 181 | Files in the source |
|---|---|
| `MCM_NUMBER_POOL_V1` | **0** |
| `MCM_PERMISSION_FAILCLOSED_V1` | **0** |
| `MCM_MEDIA_PEER_GATE_V1` | **0** |
| `MCM_AUDIT_TRAIL_V1` | **0** |
| `MCM_DIRECT_SECRET_SCOPE_V1` | **0** |
| `MCM_VERIFIED_TENANT_V1` | **0** |

Controls, the same search over the same tree: `RequireWorkdayPermission` **4**,
`deleteDIDNumber` **5**, `AuthMiddleware` **55**, an invented string **0**. So
the zeros are real and not a broken search.

**A rebuild from this source undoes every one of them, including the recording
playback fix that is running today.** That is a standing hazard and it is not
this correction's to fix; it is recorded here so a source commit is never
mistaken for a safe rebuild.

---

## 3. Something the measurement turned up that changes the picture

**The deployed `constants/workdayPermissions.js` on 181 is BEHIND the source on
215**, and it is behind in exactly the way that decides whether the queue
narrowing binds on anybody:

| Token | Source (215) | Live (181) |
|---|---|---|
| `workdayColumnForRole` handles `"SUPERVISOR"` | **yes**, line 81 | **no**, line 69 |
| `isSupervisorRole` | 2 | **0** |
| `SUPERVISOR_DUTY_SWITCH_KEY` | 2 | **0** |
| `supervisor_may_change_duty` | 4 | **0** |
| `switch_off` refusal | 4 | **0** |
| `workdayColumnForRole` (control) | 2 | 5 |
| `WORKDAY_KEYS` (control) | 3 | 3 |
| invented string (control) | 0 | 0 |

The live file's own comment says *"there is no SUPERVISOR role string today"*.
The source's says the opposite and carries the switch.

**Why this matters more than it looks.** The queue narrowing binds on
`SUPERVISOR` and `CONTACT-CENTER-ADMIN`. On 181 as it runs, both read as the
**AGENT** column and are refused by the role half before the queue half is ever
reached — so the correction would be inert there. That is a property of the
**un-deployed state**, not of the code: the source already resolves it. Lane R
recorded the supervisor duty switch as "written and undeployed"; this is the
direct measurement of that, and it is the same sentence.

---

## 4. The two patches

Both were checked by applying them with `patch -p1 --dry-run` to a **pristine
copy** of each file taken from the 215 checkout. Both applied clean.

### `default-api--workdayPermissions.ts.patch`

Adds `queue.view`, `queue.configure` and `workforce.decide` to `WORKDAY_KEYS`,
`WORKDAY_SENTENCES` and `WORKDAY_DEFAULTS`.

**This is not cosmetic.** `RequireWorkdayPermission` throws at **module load**
for a key that is not in `WORKDAY_KEYS`, so a route guard using one of these
against the current constants stops `default-api` starting. It is the first
thing that has to land and the last thing that should be reviewed quickly.

```
cd <default-api checkout>
patch -p1 --dry-run < default-api--workdayPermissions.ts.patch
```

### `esl-manager--MonitorController.ts.patch`

The substantive fix: resolve the target call's contact centre from the live
channel and refuse a caller whose reach does not include it.

* `MonitorRequest` gains `monitor_scope` (the caller's reach, minted by
  default-api at socket-verify) and `resolved_queue_uuid`.
* `QUEUE_ID_RE` accepts a 24-hex MongoDB ObjectId or a dashed uuid.
* `monitorCall` reads `uuid_getvar <target> cc_queue_id` immediately after the
  existing tenant proof and before anything is originated.

```
cd <esl-manager checkout>
patch -p1 --dry-run < esl-manager--MonitorController.ts.patch
```

---

## 5. What is deliberately NOT here, and why

* **The router wiring** (`callQueueRoute.ts`, `tenantRoute.ts`,
  `TenantRouter/tenantQueueAlerts.ts`, `campaignRoute.ts`) and
  **`WorkdayPermissionGuard.ts`'s queue option**. These are mechanical and are
  fully specified by `patch_queue_scope_guard.py`, which is the artifact that
  has actually been rehearsed against the live bundle. Writing them twice, in
  two languages, against a source tree that is missing six other live fixes,
  creates two things to keep in step and one of them untested.
* **`socket-api`.** Its source is **behind** the running bundle:
  `ensureVerifiedUser` appears **0** times in
  `/home/ucaas/UCAAS/mcm-repos/socket-api/src` while the live bundle has it
  **4** times (control: `call-monitor` **2** in the same source tree, invented
  string **0**). A source patch there would be written against a different
  handler from the one that runs.

Each of these is a stated gap, not an oversight, and each is named in
`docs/CORRECTION-S3-2026-09-20.md`.

---

## 6. The git bundle

The patches above move the two source files. The **bundle** moves this whole
branch off this machine, for a reviewer who cannot reach GitHub.

It is not committed into the repository — a bundle of a branch, stored inside
that branch, changes the branch and invalidates itself. Create it on demand:

```
git bundle create /tmp/correction-s3-2026-09-20.bundle \
    security/correction-s3-queue-authz-20260920
git bundle verify /tmp/correction-s3-2026-09-20.bundle
sha256sum /tmp/correction-s3-2026-09-20.bundle
```

The bundle produced during this session, its SHA-256 and the tip it carries are
recorded in `docs/CORRECTION-S3-2026-09-20.md`.

To read it elsewhere:

```
git clone /path/to/correction-s3-2026-09-20.bundle correction-s3
```
