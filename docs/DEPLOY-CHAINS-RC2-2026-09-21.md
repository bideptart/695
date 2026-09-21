# Deploy chains — one order per live file · RC2 · 21 September 2026

**Assembled on host 215** (this build machine) from branch
`release/customer-account-rc2-20260921`. **Status: TESTED.** Not CONFIRMED, not
MERGED, not DEPLOYED. **Deploy is not approved.**

Every live md5 below was read **read-only from 181** (`104.194.8.181`,
`ssh mcm-api-new`) on 21 September 2026. Nothing was written, restarted or left
behind on that host. Every *produced* md5 was measured by running the real
patchers against a **local replica** of those bytes on 215.

Sources: the patchers, apply scripts, edit specs and MANIFESTs themselves.
**No README was trusted for a target path** — several describe files they do not
touch, which is the defect `tests/patch-marker-rollback-test.cjs` was rewritten
to catch.

---

## 0. What is actually on 181 today

| Live file | md5 on 181 | mtime (UTC) | Running? |
|---|---|---|---|
| `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `22be917025c0fb7b5d84f815a3f76630` | 21 Sep 14:02:59 | **NO** — fs-xml-api entered active 14:02:33, so the file is newer than the process |
| `/opt/esl-manager/lib/index.js` | `1d1c58dc0c1da978fae1f559970d5753` | 21 Sep 14:03:32 | **NO** — esl-manager entered active 14:03:32, process started 14:03:31 |
| `/var/www/prod/socket-api/dist/src/index.js` | `93518945669af4363c6c261adae54400` | 21 Sep 14:03:35 | not established — pm2 uptime not read this session |
| `.../default-api/dist/controllers/UserController.js` | `b346ec0601c72e79bf94fdd17a98aa4d` | 18 Sep 13:37:57 | yes (default-api restarted 21 Sep 11:16:53) |
| `.../default-api/dist/controllers/AuthController.js` | `52f2989ae5e68be2928e9f9cf4ca008e` | 19 Sep 08:58:32 | yes |
| `.../default-api/dist/controllers/DID/DidController.js` | `dc6853b4626485df58c47b2fa57bf53f` | 15 Sep 11:01:11 | yes |
| `.../default-api/dist/controllers/DID/DidwwControllerOwn.js` | `30cf31b36b60f7b6cc8db5d45154b6c6` | 15 Sep 11:01:11 | yes |
| `.../default-api/dist/controllers/DID/DidwwController.js` | `506e597b5d089ebc1b642591aae657fa` | 3 Sep 11:51:25 | yes |
| `.../default-api/dist/controllers/Tenant/TenantController.js` | `11feac22cf68cb5936042a59c4bfab0f` | 10 Sep 17:28:38 | yes |
| `.../default-api/dist/controllers/SitePolicyController.js` | `e06238327f75d76063d294954c2acd57` | 18 Sep 13:27:35 | yes |
| `.../default-api/dist/routers/mediaRoute.js` | `460c4100ae346bbf650509a31f8d818e` | 19 Sep 10:58:44 | yes |
| `.../default-api/dist/routers/tenantRoute.js` | `37524bfa48a28e9d5a3dd9634c81bb16` | 15 Sep 17:34:22 | yes |
| `.../default-api/dist/routers/userRoute.js` | `ac41dd7ede656e708d5925be91fea952` | 15 Sep 17:34:22 | yes |
| `.../default-api/dist/routers/companySelfRoute.js` | `2a2fee1fdacf2898bbbe708ed4006ed2` | 3 Sep 11:51:22 | yes |
| `.../default-api/dist/services/RetentionSweepService.js` | `a5a6899d99ba40c902a0b7999b9c4db6` | 9 Sep 19:14:35 | yes |
| `.../default-api/dist/services/AuditLogService.js` | `231e993b12c58621633f4112f9c7c21e` | 18 Sep 10:25:39 | yes |
| `.../default-api/dist/services/DeletedUserService.js` | `5aa482d1d0080c5485ca901a376c6af1` | 11 Sep 07:02:15 | yes |
| `.../default-api/dist/middlewares/AuditTrail.js` | `3fec0fc696f721ec319a2ce3bcb9ed72` | 18 Sep 10:25:39 | yes |
| `.../default-api/dist/middlewares/CompanyPolicyLock.js` | `90de325bd57580f44f27b25389c52581` | 17 Sep 13:53:43 | yes |
| `.../default-api/dist/middlewares/PermissionGuard.js` | `ad7734faa4d653f00c0c49e30d3b0f13` | 19 Sep 10:59:37 | yes |
| `.../default-api/dist/helpers/adminScope.js` | `d2ca5a430ea8bf7c6a9c9c4ae4b20697` | 15 Sep 17:34:22 | yes |
| `.../default-api/dist/models/CompanyAuditLog.js` | `16d4d32d20af327106281fd0289f95f2` | 14 Sep 11:51:32 | yes |
| `.../tenant-api/dist/routers/api.js` | `aeb73ddae0b79504cbbef0cb0e0af088` | 19 Sep 14:57:49 | yes |
| `.../tenant-api/dist/controllers/VoicemailController.js` | `47e337e9b256a24105a6a78e4f5a6f18` | 10 Sep 17:25:18 | yes |
| `.../default-api/dist/services/settingsResolver.js` | **ABSENT** | — | C5 installs it |
| `.../default-api/dist/services/voicemailRetentionRules.js` | **ABSENT** | — | C10 installs it |

**Today's `dialplan_service.py` carries none of this programme's markers.** The
only `MCM_*` markers on it are `MCM_RING_ROTATION`, `MCM_ONNET_ROUTING`,
`MCM_CAMPAIGN_RELEASE`, `MCM_XFER_VIA_LOOPBACK`, `MCM_POLICY_PERSON_FALLBACK`
and `MCM_CAMPAIGN_CONNECT_15SEP` — all from other lanes. Nothing here is on 181.

Restart method per service: **pm2** for `default-api`, `tenant-api`,
`socket-api`, `crm-integration-api`; **systemd** for `esl-manager` and
`fs-xml-api` — neither appears in `pm2 list`.

---

## 1. `/opt/fs-xml-api-1.2.5/dialplan_service.py` — six packages · PROVEN

The longest chain on the platform, and the only one proven hop-by-hop in this
release. `systemctl restart fs-xml-api`, **once, after the last hop.**

| # | Package | Entry point | md5 expected before | md5 produced |
|---|---|---|---|---|
| 0 | — | live on 181 | — | `22be9170` |
| 1 | `switch/c4-office-hours-resolved` | `patch_office_hours_resolved.py <file> --apply` | `390acb43`, **`22be9170`** | `871cb888` |
| 2 | `switch/c13-open-closed-routing` | `patch_routing_options.py <file> --apply` | `38cbc837`, **`871cb888`** | `4fee6366` |
| 3 | `switch/c14-switch-policy-parity` | `patch_switch_policy_parity.py --root <dir> --apply` | `4fee6366` | `688521d7` |
| **3.5** | `c10-voicemail-levels` group mailbox | `patch_fs_xml_api_group_mailbox.py --root <dir> --apply` | `22be9170` pinned, **`688521d7` via `--accept-md5`** | `996deef8` |
| 4 | `fs-xml-api/c12-caller-id-name` | `apply-c12-caller-id-name.py --target <file> --apply` | anchor-matched, **no pin** | `f3d8c2f8` |
| 5 | `fs-xml-api/c12-room-operators` | `apply-c12-room-operators.py --target <file> --apply` | anchor-matched, **no pin** | `477f0b95` |

Hop 3.5 also installs `group_mailbox.py`, md5 `5ba26a208410abab84eed735f340877c`.

**Markers**, in order: `MCM_C4_OFFICE_HOURS` · `MCM_C13_ROUTING_OPTIONS` ·
`MCM_C14_SWITCH_POLICY_PARITY` · `MCM_C10_GROUP_MAILBOX` · the C12
caller-ID-name marker · the C12 room-members marker.

> **C10 goes at 3.5, not last.** `build/c10-audit-fixes-20260921` re-cut its own
> patcher by content against today's live bytes and made it **REQUIRE**
> `MCM_C14_SWITCH_POLICY_PARITY` (exit 3 without it): C14's edit 3 is what puts
> the `voicemail` key on the department record, and applying C10 before it would
> be an edit that reads a key nothing writes. An earlier ordering in this
> document put C10 last and measured `9f878eb3`; **that number is superseded.**

> **The two C12 post-md5s in their own READMEs are wrong for this chain.**
> `c12-caller-id-name/README.md` records `588efc17` and
> `c14-switch-policy-parity/README.md` records `d18eeec8`; `c12-room-operators`
> records `f3e2cf4b` / `6b1ccf67`. All four were measured **without C10 in
> front**. Measured here with C10 at 3.5 they are **`f3d8c2f8`** and
> **`477f0b95`**. Neither package pins an md5 at apply — both are anchor-matched
> and verify md5 only at rollback — so nothing refuses over this. It is a
> documentation correction, and the READMEs still carry the old numbers.

> **Rolling C10 back needs the PREVIOUS step's post-md5, not the current one.**
> `--rollback --accept-md5 688521d7…` (what the backup holds) exits 0 and
> restores exactly; passing the file's current `996deef8…` exits 3 and moves
> nothing. Correct behaviour, easy to get wrong under pressure.

**The order is enforced by the packages, not by this document.** With a pristine
file, `c13 --check` exits **3** ("C4's marker is absent") and `c14 --check`
exits **3** naming both missing predecessors. Both refusals were exercised.

### What was proven, on 215, against a replica of today's live bytes

- **Dry run writes nothing.** The whole-tree fingerprint (md5 of the sorted md5s
  of every file under the replica) is identical before and after dry-running
  c4, c13 and c14.
- **Forward**: all six hops exit 0 and produce exactly the md5s above. C4 and
  C13 need no flag at all after the re-cut below; C10 and C14 take the previous
  step's printed hash with `--accept-md5`, which is what their own headers say
  to do.
- **Idempotent**: all six run a second time, whole-tree fingerprint unchanged.
- `python3 -m py_compile` on the result and on `group_mailbox.py`: **exit 0**.
- **Rollback in exact reverse** (5→4→3.5→3→2→1): all six exit 0 and `cmp`
  reports the replica **byte-for-byte identical to today's live file**.
- C10's own `exercise/run-switch-chain.sh` reproduces hops 1–3.5 **independently
  of this replay**, including a foreign file exiting 3 and a missing C14 marker
  exiting 3. Two sessions, same seven numbers.

### Pins re-cut for this release, and why

| Package | Was | Now | Why |
|---|---|---|---|
| `c4` | `("390acb43",)` | `("390acb43", "22be9170")` | the single pin was the 20 Sep rescue copy; 181 has moved twice since |
| `c13` | `("38cbc837",)` | `("38cbc837", "871cb888")` | its pin was c4's post-md5 **from the old base** |
| `c10` group mailbox | `KNOWN_MD5 = "390acb43"`, **no escape hatch** | `KNOWN_MD5 = "22be9170"` **+ `--accept-md5` + `REQUIRED_MARKERS`** | C14's README recorded that this package "CANNOT be applied today at all". Re-cut twice: once here, then **superseded by `build/c10-audit-fixes-20260921`**, whose version is the one that shipped — it also gates on the C14 marker, which this one did not |
| `c14` | `KNOWN_MD5 = "4fee6366"` | unchanged | its lane had already cut it for today's bytes |

The `--accept-md5` flag added to the C10 patcher **adds** to the set for one
run. It is threaded through the rollback path too, so a rollback cannot restore
a backup the patcher never made. There is no blanket override in any of them.

> **A CLI trap, recorded because it cost a run.** `c4` and `c13` take the target
> file as a **positional** argument and strip every `--flag` first, so
> `--accept-md5 <hex>` written before the path makes the **hex** the target.
> Path first, always. `c14` and the C10 patchers take `--root <dir>`; the two
> C12 packages take `--target <file>`. Three shapes, not interchangeable.

---

## 2. `dist/controllers/UserController.js` — four packages · ORDER, NOT PROVEN END TO END

Live today `b346ec06…`. Four packages want it, **each pins a pre-md5, so the
second to apply WILL REFUSE** — which is correct.

| # | Package | Phase | Pin |
|---|---|---|---|
| 1 | `c1-settings-privilege` | D-1, phase 2 | `EXPECT_USER=b346ec06…` — matches live today |
| 2 | `account-people-truth` | phase 4 | **per-line** md5 pinning |
| 3 | `default-api/c7-delete-keeps-routing` | phase 4 | `b346ec06…` and `1e47c2ff…`; whole-file mismatch is a **NOTE, not a refusal** |
| 4 | `default-api/c12-service-half` (`install_c12.py`) | phase 8 | 3 pinned, exit 3 |

`default-api/person-office-transfer` **stood down** over this exact file and
hands the `UserController.update` edit to whoever owns the file this cycle, by
document (`HANDOVER-update-refusal.md`). It is not in the chain.

**Deploy rule:** apply 1, then **re-read the file and re-cut 2's pins** from the
measured result, then 3, then 4. One agreed sequence, re-cut at each step.
Section 5 of `scripts/recut-pins-for-deploy-day.md` is the procedure.

**NOT PROVEN in this release.** The four were not replayed as one chain. Each
package's own lifecycle test passes against its own starting bytes; that is not
the same claim.

---

## 3. `dist/controllers/AuthController.js` — three packages · order proven by the gate

Live today `52f2989a…`, which is what `c1-settings-privilege` pins
(`EXPECT_AUTH`).

| # | Package / step | Marker |
|---|---|---|
| 1 | `c1-settings-privilege` (D-1) | `MCM_SETTINGS_PRIVILEGE_V1` |
| 2 | `c1-guard-dist` step 6 — `apply-auth-monitor-claims.sh` | `MCM_C2_MONITOR_CLAIMS_V1` |
| 3 | `c1-guard-dist` step 7 — `apply-auth-logout-self-only.sh` | its own |

Steps 2 and 3 are **anchored on structure, not on a whole-file md5**, precisely
so D-1's insertion does not stop them. `backend-patches/c1-guard-dist/exercise/
run-lifecycle.sh` and `run-after-d1.sh` drive this against copies of the real
live bytes, and both are registered in `npm run test:core`, which passes
(exit 0). **Rollback must be exactly reverse: rolling step 6 back while step 7
is still on the file exits 3 and moves no bytes.**

---

## 4. `dist/routers/mediaRoute.js` — three packages

Live today `460c4100…`.

| # | Package | Accepted pre-md5s |
|---|---|---|
| 1 | `c2-recordings-scope` | `460c4100` (live), `4e124915` |
| 2 | `c10-voicemail-levels` listen-grant | `460c4100` |
| 3 | `c10-voicemail-access` | `460c4100` (live, nothing applied), `b00e2893` (after c2), `85e0829f` (after the C10 listen-grant) |

`c10-voicemail-access` is the **best-behaved package in the programme on this
point**: its `ACCEPTED` map names an md5 **per position in the chain** with a
sentence saying which predecessor produced it. That is the shape every package
should converge on, and it is why this file needs no re-cut today.

---

## 5. `dist/routers/tenantRoute.js` — two packages

Live today `37524bfa…`.

| # | Package | Pin |
|---|---|---|
| 1 | `contact-center-authz` queue-scope guard | **no `EXPECTED_MD5` anywhere** |
| 2 | `c1-guard-dist` — `apply-tenant-report-permission.sh` | anchor-based, no whole-file pin |
| 3 | `c10-voicemail-access` | `37524bfa` (live), `2d69373d` (after the contact-center-authz guard) |

Order 1 → 2 → 3 is what `c10-voicemail-access`'s own `ACCEPTED` map describes.
`tests/report-permission-test.cjs` drives step 2's edit against the real
`PermissionGuard` bytes, with `MCM_RPT_MUTANT=1` as its control; it is in the
core gate.

---

## 6. `dist/services/RetentionSweepService.js` and `voicemailRetentionRules.js` — two packages

| # | Package | Note |
|---|---|---|
| 1 | `c10-voicemail-levels` retention sweep | pins `a5a6899d…`, which is live today. **Installs** `voicemailRetentionRules.js` (absent on 181) |
| 2 | `default-api/c6-governed-writers` queue retention | **no md5 pin**; anchor-based |

C6 goes **second**: it edits the sweep that C10 installs the rules for, and its
own suite (`queue-retention.test.cjs`, in the core gate) loads C10's real module
from its branch.

> `RETENTION_SWEEP_MODE` is **`dry-run`** on 181 (`.env:107`) and neither package
> changes it. Never run that job by hand and never flip it to `apply` to test.
> Any claim about the retention sweep that does not name `RETENTION_SWEEP_MODE`
> must not be accepted.

---

## 7. `dist/services/settingsResolver.js` — two packages

**Absent on 181 today.** `c5-settings-resolver` **installs** it; `c5-apply-scope`
**refuses** without it, and its own test proves the refusal leaves the router
untouched. Order: `c5-settings-resolver` → `patch_c5_did_caller_id.py` →
`c5-apply-scope`. Not an md5 chain — an existence chain.

---

## 8. `dist/controllers/DID/DidController.js` — two packages

Live today `dc6853b4…`.

| # | Package | Pin |
|---|---|---|
| 1 | `default-api/c5-settings-resolver` — `patch_c5_did_caller_id.py` | `dc6853b4…`, live today |
| 2 | `default-api/c6-governed-writers` — `patch_c6_did_controller.py` | **no md5 pin**; and it **refuses to run before C5**, by its own test |

C6's own `patcher-contract.test.cjs` exercises that refusal. It is in the core
gate.

`DidwwControllerOwn.js` (`30cf31b3…`) and `DidwwController.js` (`506e597b…`) are
C6-only, one package each, no pin. They restart with the same default-api hop.

---

## 9. `socket-api/dist/src/index.js` — three appliers, one service

Live today `93518945…`, **changed today at 14:03:35** by another session
(backups `.bak-confctl-*`). Every one of the three is **anchor-based with no
md5 pin**, so none of them will refuse over today's change — which cuts both
ways: nothing will stop them applying to bytes nobody in this programme has read
line by line.

| # | Package / step |
|---|---|
| 1 | `c1-guard-dist` step 8 — `apply-socket-monitor-scope.sh` |
| 2 | `c1-guard-dist` — `apply-socket-hangup-identity.sh` |
| 3 | `contact-center-authz` — `patch_socket_monitor_authz.py` |

**Senders before requirers.** Step 8 must come after `c1-guard-dist` step 6
(default-api mints the claim). Without step 6 every scope reads as nothing —
noise in `report` mode, and in `enforce` mode **it refuses every supervisor on
the platform**. `pm2 restart socket-api` after the last hop.

---

## 10. `/opt/esl-manager/lib/index.js` — the reconciled field name

Live today `1d1c58dc…`, changed at 14:03:32 by another session and **not
running** (the process started 14:03:31). Anchor-based, **no md5 pin**,
single-phase, and `esl-manager` is **systemd**: `systemctl restart esl-manager`.

RC1 blocked this step over a field-name clash — `c1-guard-dist`'s socket-api
patch sent `data.allowed_queue_uuids` while the S-3 correction read
`data.monitor_scope.queue_uuids`, which would have made esl-manager **refuse
every monitor request on the platform**. `security/esl-monitor-reconcile-20260921`
is merged into this release candidate, `contact-center-authz/patch_esl_monitor_queue.py`
now has a `RETIRED-` note beside it, and
`backend-patches/contact-center-authz/tests/verify-monitor-queue-chain.sh` —
which applies all three halves to copies of the real live bytes and asserts they
meet on **one** field — is registered in the core gate and passes.

**The reconciliation is proven at the field level. It is not proven on 181**, and
`c1-guard-dist` step 11 (the esl-manager half) still governs what the switch
will actually do. See the open items in `docs/RELEASE-CANDIDATE-RC2-2026-09-21.md`.

---

## 11. `tenant-api/dist/repositories/CallListRepository.js` and the tenant-api set

Two packages: `c2-recordings-scope` and `c10-voicemail-access`, in that order.
`c10-voicemail-access`'s `ACCEPTED` map names `018c9bfc` / `a9e890a5` per
position. `tenant-api/dist/routers/api.js` is live `aeb73dda…`;
`controllers/VoicemailController.js` is live `47e337e9…`. `pm2 restart tenant-api`.

> **`default-api` must send the internal-auth header BEFORE `tenant-api`
> requires it.** `backend-patches/default-api/patch_tenant_client_auth_header.py`
> and `backend-patches/tenant-api/patch_tenant_internal_auth.py` are the two
> halves. In the wrong order every recording and voicemail call across the two
> services 401s.

---

## 12. Files only one package touches

51 live files are touched by exactly one package each and need no ordering
beyond their own phase. They are listed in the machine-readable inventory used
to build this document; the notable ones are `helpers/adminScope.js`,
`middlewares/AuditTrail.js`, `services/AuditLogService.js`,
`models/CompanyAuditLog.js` (all `audit-outcome` / `c1-guard-dist`),
`controllers/Roles/index.js` (`c14-reserved-role-names`,
pins `009cd40e` / `5d8aae8c`), `middlewares/CompanyPolicyLock.js`
(`c5-settings-resolver`, pins `90de325b…`, live today) and
`crm-integration-api/dist/src/index.js` (no pin, order-independent).

---

## What this document does NOT claim

- **Only the `dialplan_service.py` chain was replayed end to end.** Chains 2, 4,
  5, 6, 8, 9 and 11 are ordered from the packages' own pins and markers and from
  their own tests; they were **not** driven as one sequence against one replica
  in this release. Where a chain says PROVEN it was; where it does not, it was
  not.
- **Nothing here has been installed, restarted, migrated or backfilled on any
  host.** A patch on disk is not a patch in the running process.
- Three of the live files in section 0 were written **today by a session that is
  not this one**. They will move again. Re-derive before deploy day:
  `scripts/recut-pins-for-deploy-day.md`.
