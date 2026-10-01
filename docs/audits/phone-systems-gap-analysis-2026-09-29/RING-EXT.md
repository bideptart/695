# Phone systems gap analysis — RING GROUPS and EXTENSIONS

Date: 2026-09-29
Lane: VoIP engineer. READ-ONLY. No deploy, no DB write, no restart, no switch edit, no call placed.
Status of everything below: **CLAIMED**, not CONFIRMED. No row here has been proven with a real
phone call, because placing calls was out of scope. Hand to the Auditor.

## Hosts every piece of evidence came from

| Host | Role | What I read there |
|---|---|---|
| **215** (this machine) | serves `unified.mycountrymobile.com` frontend from `/home/mycountrymobile-web/dist`; holds the git checkout `/home/ucaas/mycountrymobile-web` | shipped JS bundles, frontend source, `docs/`, `backend-patches/` |
| **104.131.68.96** "Unified-Backend" (`ssh mcm-backend-new`) | production backend | live compiled JS, live Python, live MySQL, pm2, route probes |

The retired host **104.194.8.181** was NOT touched. Several docs claim things live on 181; those are
re-proved against 104.131 below or marked undetermined.

## Ground truth re-derived today (the prior pass's figures had moved)

- Live entry bundle is now **`assets/index-BcKB9qOT.js`**, not `index-EYdYyWPc.js`.
  `/var/log/mcm-web-deploys.log` on 215, last line: `2026-09-29T06:17:22Z commit=4f417b84
  (fix/session-cascade-on-live-dd5f4998) served=assets/index-BcKB9qOT.js`. There were two deploys
  today (06:09 and 06:17). All frontend source below is read at commit `4f417b84`.
- Current-build file list rebuilt: `find dist/assets -newermt '2026-09-29 06:10' -not -newermt
  '2026-09-29 06:30'` → 575 files, **494 `.js`**. Positive control: the entry bundle itself appears
  in that list (1 hit). Every bundle grep in this report runs over that list via `xargs`, never a glob.

## The naming boundary — read this before anything else

A "ring group" is called three different things across the three layers, and searching for the wrong
one returns a false zero:

| Layer | Name used |
|---|---|
| What the user sees / plan table | **Department** (and "Group" in several dropdowns) |
| API route + controller + model | **department** (`/api/tenant/department/*`, `DepartmentController`) |
| **Database table and the switch** | **`ring_groups`** |

Proof of the bridge: `/var/www/prod/tenant-api/dist/models/DepartmentModel.js:131` → `tableName:
"ring_groups"`. The plan table in the shipped bundle says it outright:
`{label:"Departments / ring groups", module:"phone_system_action", access:"DEPARTMENT"}`.

There is **no `departments` table and no `ring_group`/`ringgroup` identifier anywhere.** A grep for
either returns 0 across the whole stack; the control `ring_groups` fires 6 files in default-api,
3 in tenant-api and 55 in fs-xml-api.

---

# Part 1 — the table

## RING GROUPS

| Component | What it expects | What's actually present | Control used | Verdict |
|---|---|---|---|---|
| **R1. Portal → route strings** | `/api/tenant/department/list`, `/upsert`, `/delete` from `src/services/api/routes.tsx:289-304` | All three present in live entry bundle `index-BcKB9qOT.js` | grepped only the 494-file current-build list; entry bundle self-match | **WORKS** |
| **R2. default-api mounts them** | router answers, not 404 | `dist/routers/TenantRouter/tenantDepartment.js` mounts list/upsert/delete/info/role-based-list. Probes: all **401** | `GET /api/zzz/not/a/route` → **404** (negative control fires) | **WORKS** |
| **R3. default-api → tenant-api** | 7 `department/*` endpoints | All 7 present in live `/var/www/prod/tenant-api/dist/routers/api.js:204-210`, incl. `delete-member-status/:uuid` and `profile-update-call` | `TenantAuthMiddleware` 111 hits in same file | **WORKS** |
| **R4. `ring_groups` table exists** | one per tenant DB | **84 of 84** tenant DBs have it, **identical 14 columns, zero drift** | `zzz_not_a_table` → 0 (negative); `ring_groups` → 84 (positive) | **WORKS** |
| **R5. Real usage** | groups actually configured | **21 tenants** hold rows (1–6 each), ~48 groups total | exact `COUNT(*)` per DB, not `table_rows` | **WORKS** |
| **R6. Switch reads the group** | dialplan resolves a DID → group and rings members | `department_record()` + `department_bridge_target()` live in `/opt/fs-xml-api-1.2.5/dialplan_service.py`; `route_type == "DEPARTMENT"` branch at :5655 | `department` 22 hits vs `queue` 236 hits (positive control in same file) | **WORKS** |
| **R7. Internal dial to a group** | dialling ext 7261 from a desk reaches the group | `internal_target_by_extension()` selects `uuid, name FROM <db>.ring_groups WHERE extension = %s` → returns `("department", uuid, name)` | same function resolves `ivrs` first, then falls through to `queue_by_extension` — all three paths present | **WORKS** |
| **R8. CC-8 ring rotation survived the 181→96 move** | round-robin/random actually reorder | marker **`MCM_RING_ROTATION`** ×3, `_rotation_start` ×2, `_ROTATION_LOCK` ×2 all present on 104.131 | `def main` ×1 (positive), `ZZZ_NOT_A_MARKER` ×0 (negative) | **WORKS** (marker only — no call placed) |
| **R9. Group Media tab — Welcome message** | the group's own welcome greeting plays to the caller | **NEVER READ.** `department_record()` SELECTs only `name, extension, members, forward_call_actions`, and from the JSON takes only `call_handling.timeout`, `call_handling.failover`, `ring_strategy`, `call_handling.call_waiting`. The DEPARTMENT branch calls `call_audio_actions(db_name, company_uuid, **None**, did_media=forward_actions.get("media"))` — `forward_actions` is the **DID number's** block, not the group's | the function's own docstring: *"a group (extension None: **company greetings only**)"*; real rows carry `media.welcome.enabled: true` with a real filename | **INERT** |
| **R10. Group Media tab — On Hold Music** | the group's own hold music plays | Same as R9. `media.hold` is saved (`mcm-default-hold-bach-prelude.mp3`, `enabled: true`) and never read for a group | same docstring; `greeting_file_for(db_name, company_uuid, extension=None, slot)` cannot see the group | **INERT** |
| **R11. Per-group call recording** | group's `recording.automatic` / `recording.on_demand` decide | Saved on every real row. Switch calls `effective_recording_policy(db_name, company_uuid, did_row.get("site_uuid"))` — **company and site only, the group is not a parameter** | read the DEPARTMENT branch and `company_recording_policy()` directly | **INERT** |
| **R12. Per-group transcription** | `transcription` flag acts | Saved in `forward_call_actions`. `grep -c "group.*transcription"` in the live dialplan = **0** | `ring_strategy` = 3 in same file (positive control fires) | **INERT** |
| **R13. `missed_call_sms_settings` column** | a missed group call sends an SMS | Column exists on all 84, NULL on the rows I read. **Zero code readers anywhere**: default-api 0 files, fs-xml-api 0, esl-manager 0, fs-directory-manager 0; tenant-api 2 files = `DepartmentModel.js`/`.d.ts` only, i.e. the thing that stores it | same scan for `ring_groups` returns 6/3/55 files (control fires); the only other hits are request **log** files, i.e. the browser sends it and it is filed | **INERT** |
| **R14. Group caller ID / `display_number.masking`** | outbound identity for the group | `ring_groups.caller_id` is **NULL** on the rows read and is **not in the SELECT** `department_record` issues. `display_number` appears 15× in the dialplan but on the number/person paths; nothing feeds it from a group | the 4-column SELECT is the control — the column cannot reach the switch | **INERT** |
| **R15. `longest_idle` ring strategy** | rings whoever has been free longest | Rings in saved order. The live dialplan says so in its own comment; the agent picker on :9006 has the orderings but **for queues only** | — | **INERT, BUT HONESTLY LABELLED** — the shipped bundle reads `"Longest Idle — not in effect, rings in the saved order"`. Not a hidden defect |
| **R16. `least_occupied`** | — | Not offered in the dropdown; shipped copy says "Not in effect, and no longer offered" | present in `index-BlwP_qKQ.js` | **HONEST** |
| **R17. Group greeting files on disk** | referenced mp3 exists | `mcm-default-hold-bach-prelude.mp3` **found** under `/etc/freeswitch/sounds/mcm/greetings/<company>/`. `mcm-default-welcome-davis-male-gb.mp3` and `...victoria-female-gb.mp3` **not found locally** | `find /opt -name dialplan_service.py` fires (positive control) | **INDETERMINATE — not a defect.** `fetch_greeting()` in `queue_media.py:191` is a lazy cache: on a miss it pulls from Wasabi (`<company>/greeting/<file>`, then `default/recording/<file>`) and writes atomically. A missing local file means "not yet cached", not "lost". **Wasabi was not checked** (same open item as the voicemail work) |

## EXTENSIONS

| Component | What it expects | What's actually present | Control used | Verdict |
|---|---|---|---|---|
| **E1. Where an extension lives** | per-tenant | **Central**, not per-tenant: `mycountrymobile_db.users.extension`, `varchar(6)`. Tenant DBs have **no `users` table at all** (0 of 84) | `ring_groups` = 84 of 84 in the same query (proves the query works) | **WORKS** — but the "check 3 tenant DBs" instruction cannot apply to extensions; they are one central table |
| **E2. Extension data quality** | populated | **150 users, 0 blank extensions, 0 duplicate `(company_uuid, extension)` pairs** | `SUM(... IS NULL OR ='')` over the same rowset | **WORKS** |
| **E3. Uniqueness enforced in the DB** | a unique index | **PRESENT on 104.131**: `users_company_extension_unique` UNIQUE on `c12_extension_guard`, a VIRTUAL GENERATED column = `concat(company_uuid,':',trim(extension))` when not deleted and non-empty | `SHOW INDEX`; `company_uuid` shows as non-unique in the same output | **WORKS — and the docs are stale.** `dist/lib/c12/extensionPool.js`'s own header says *"VERIFIED ON 181 … `users` has NO unique index"*. That was the **retired** host. It is there now |
| **E4. Directory service (`:9001`) reachable** | resolves extension → SIP user for REGISTER and for dialling | `fs-directory-manager` online, pid 306439, listening `127.0.0.1:9001`. `lookup_sip_user()` → `SELECT … FROM users u JOIN companies c ON c.uuid = u.company_uuid WHERE c.db_name=%s AND u.extension=%s` | `ss -lntp` shows :9000/:9001/:9006 all bound | **WORKS** |
| **E5. Directory service DB config** | names the right database | **Reads `os.environ`, not the file.** Process env (`/proc/306439/environ`) `MYSQL_DSN=…@tcp(127.0.0.1:3306)/mycountrymobile_db` — correct, local | read `/proc/<pid>/environ` directly, not the file | **WORKS — and it is NOT the queue defect.** `directory_service.py:14-18` uses `os.environ.get(...)` throughout. This service does not repeat the `queue_media.py` mistake |
| **E6. Stale config files beside it** | — | **Two on-disk config files name dead clusters with different credentials**, neither used: `.env` → `unified-ucaas-do-user-11297133-0.g.db.ondigitalocean.com:25060`; `config.yaml` → `ucass-mysql-do-user-11297133-0.l.db.ondigitalocean.com:25060` + a Mongo URI. `config.yaml` belongs to the **retired Go binary** `fs-directory-manager` (24 MB, dated 27 Jul) that pm2 no longer runs | process env compared against both files | **LANDMINE, not a live fault.** Nothing reads them today. They are exactly what the closed queue defect looked like, one `open()` away |
| **E7. Desk phones / multi-device** | a handset registers with its own secret; bare ext fans out | All markers present on 104.131: `lookup_sip_device` ×2, `DEVICE_LOGIN_RE` ×2, `fanout_dial_string` ×2, `digest_matches` ×2, `pick_device` ×2, `LOGIN_SUFFIX_RE` ×3 | same file, `person_switch_refusal` ×3 | **WORKS** (marker only) — **but `sip_devices` holds only 14 rows** platform-wide |
| **E8. Person-state refusal** | a non-ACTIVE or removed person cannot register or be rung | `person_switch_refusal()` present and called | ×3 hits | **WORKS** (marker only) |
| **E9. Company extension pool** | `companies.extension_pool_start/end` bound the namespace | **NULL on all 73 companies** (73/73 null start, 73/73 null end) | `COUNT(*)`=73 in the same query | **UNCONFIGURED** — `hasPool()` is false for every company on the platform |
| **E10. Office/site extension range** | `sites.extension_prefix`, `extension_range_start/end` | **NULL on all 99 sites** (99/99) | `COUNT(*)`=99 same query | **UNCONFIGURED** |
| **E11. Extension-guard API mounted** | `/api/c12/extension/*` answers | Mounted and live: `check` **401**, `pool` **401**, `office/:uuid/extension-range` **401**. Mount point `dist/lib/c12/mount.js` | `/api/c12/zzz-no-route` → **404** (negative control fires). `next-free` → 404 on POST because it is a GET route | **WORKS** |
| **E12. Portal calls that API** | Add User checks the extension is free before saving | **It does not.** `routes.tsx` at the live commit `4f417b84` contains **zero** references to `c12`, `extension/check`, `next-free` or `extension/pool` | `DEPARTMENT_LIST` → 4 hits in the same file (control fires) | **INERT — built backend, unused screen** |
| **E13. Reserved extensions (911 etc.)** | admin cannot assign an emergency code | Frontend list `src/constants/reserved-extensions.ts` is extensive and per-country; backend `extensionPool.js` has `EMERGENCY_CODES = ['911','112','999','988','000','0']` and `FEATURE_CODES = ['*97']` | both files read directly | **UNDETERMINED at enforcement.** The backend guard exists but E12 shows the Add-User screen never calls it. Whether the frontend list alone blocks a save was **not** traced end-to-end. **This touches the emergency-call item already open with the owner — do not treat as routine** |

---

# Part 2 — lineage gaps (things in `docs/`/`backend-patches/` on 215 with no counterpart on 104.131)

| Item | Where it appears | How I looked on 104.131 | Result |
|---|---|---|---|
| **L1. `MCM_TENANT_INTERNAL_AUTH_V1`** — patch restoring internal auth for default-api→tenant-api, explicitly covering **department upsert and delete** | `backend-patches/tenant-api/patch_tenant_internal_auth.py:83` | `grep -rc` the marker across `/var/www/prod/tenant-api/dist` | **Marker ABSENT.** Control: `DepartmentController.js` exists; `TenantAuthMiddleware` = 111 hits in `api.js`, and `TenantAuthMiddleware.js` is present in `dist/middlewares/`. So auth exists in *some* form. **UNDETERMINED whether this is a regression or a rebuild with a different implementation** — I could not tell without an authenticated call, which was out of scope |
| **L2. `"company_uuid is not optional"`** — tenant-scope patch for the forwarding-action picker behind 16 screens incl. department members | `backend-patches/default-api/patch_forwarding_action_tenant_scope.py:75` | grepped `dist/controllers/Tenant/TenantForwardingActionController.js` (the correct live path) | **Marker ABSENT (0).** Control: same file `grep -c ""` = 173 lines, so the file and the grep both work. **Named as an unproven gap** — the patch may have targeted a file since rebuilt |
| **L3. `backend-patches/fs-xml-api/running/dialplan_service.py` is stale** | repo copy dated 16 Sep | compared to live | **Confirmed stale.** The repo "running" copy has `MCM_RING_ROTATION` = 0 while the live file has 3. Its `SERVER_IP` default is still `104.194.8.181`. **This file must not be used as evidence of what runs anywhere** |
| **L4. Docs claiming department behaviour DEPLOYED on 181** | `docs/RELEASE-LOG.md:18`, `docs/PROGRAM-BOARD.md:107`, `docs/launch-briefs/PART-07-pbx-webrtc.md:49`, `docs/AUDIT-NUMBERS-2026-09-20.md:75` | re-proved each marker on 104.131 (R6, R8) | **CARRIED OVER — good news.** CC-8 rotation and the DEPARTMENT branch are present on the new host. The docs' *host column* is wrong (says 181), and they also disagree with each other on the date (19 vs 20 Sep) and on the branch's line number (:4290, :5626, :5655) |
| **L5. `docs/BUILD-SWITCH-FIXES.md:6` and `:558` contradict the release log** | says "Nothing here has been deployed … CC-8 still NOT WORKING" | marker check on live | **Doc is wrong.** CC-8 markers are on 104.131. Consistent with the known "stale NOT DEPLOYED folders" pattern — trust the process, not the folder |
| **L6. `extension_pool` as a table** | only Genesys reference vocabulary in `docs/NUMBER-INVENTORY-REFERENCE…`, `docs/genesys-cloud-reference.md`; planned as board item **C12** | searched central + tenant schemas | **No such table, and none expected.** The pool is two columns on `companies` (E9), not a table. Not a gap |
| **L7. `C12ExtensionService`** | **0 hits** in `docs/` or `backend-patches/` | `ls` on live | **Exists live only**: `/var/www/prod/default-api/dist/services/C12ExtensionService.js`. **Reverse lineage gap — shipped code with no design doc or patch record in the repo.** Consistent with the known "production is hand-patched" rule |
| **L8. `least_occupied` / `random` dropdown mismatch** | `docs/BUILD-SWITCH-FIXES.md:87,:531` — consts described `least_occupied` (never offered) and had no entry for `random` (which is offered) | read shipped bundle | **ALREADY FIXED.** Live `consts.ts` at `4f417b84` has all six with honest descriptions, and the shipped dropdown offers ring_all/linear/round_robin/longest_idle/random |
| **L9. Ready-made retest exists and was not run** | `docs/mcm-gap-audit-2026-09-08/test-scripts/m01-02.md:478-495` — QA group ext 3001, two members, control = remove a member and only one phone rings | — | **Not run. Calls were out of scope.** This is the script the Auditor should use |

---

# Part 3 — "X cannot work because Y is absent", most user-visible first

1. **A ring group's Welcome message never plays to a caller**, because the group's own
   `forward_call_actions.media.welcome` is absent from everything the switch reads: `department_record()`
   selects only `name, extension, members, forward_call_actions` and then extracts only timeout,
   failover, ring_strategy and call_waiting from it. The DEPARTMENT branch calls
   `call_audio_actions(..., extension=None, did_media=<the NUMBER's media>)`, and that function's own
   docstring says `extension None` means "company greetings only". Admins are saving a real greeting
   with `enabled: true` and hearing the company default instead.

2. **A ring group's On Hold Music never plays**, for the identical reason — `media.hold` is saved
   (real rows carry `mcm-default-hold-bach-prelude.mp3`, `enabled: true`) and is absent from the
   group's read path.

3. **Per-group call recording settings do nothing**, because the group is absent from the recording
   decision: the switch calls `effective_recording_policy(db_name, company_uuid, site_uuid)`. A group
   set to record, inside a company set not to, is not recorded — and the reverse.

4. **The "missed call SMS" setting on a ring group never sends an SMS**, because a reader is absent:
   `missed_call_sms_settings` has zero code references in default-api, fs-xml-api, esl-manager and
   fs-directory-manager, and in tenant-api appears only in the model that stores it.

5. **A ring group's caller ID / number masking has no effect**, because `ring_groups.caller_id` is
   absent from the four-column SELECT the switch issues, and is NULL on the rows I read.

6. **Per-group transcription does nothing**, because a reader is absent — zero hits in the live dialplan.

7. **Nothing stops an admin giving two people the same extension at the point of saving**, because a
   call to the guard is absent: `/api/c12/extension/check` is mounted and answering (401) on the live
   backend, but the portal's `routes.tsx` at the live commit contains zero references to it. The
   database unique index `users_company_extension_unique` does currently catch it — so the failure
   mode is a raw DB error rather than a helpful "already in use, held by X", not a duplicate.

8. **The whole company/office extension-numbering scheme does nothing**, because its data is absent:
   `companies.extension_pool_start/end` are NULL on all 73 companies and
   `sites.extension_prefix/extension_range_start/extension_range_end` are NULL on all 99 sites. The
   logic in `dist/lib/c12/extensionPool.js` is live and correct, and `hasPool()` returns false for
   every company on the platform.

9. **"Longest Idle" does not ring whoever has been free longest**, because a group has no idle figure —
   that exists only for queues, on the agent picker at :9006. **This one is already labelled honestly
   on the screen** ("not in effect, rings in the saved order"), so it is a known gap, not a lie.

10. **The next operator to restart `fs-directory-manager` from its config files will point extension
    lookups at a dead database**, because the correct DSN is absent from both on-disk config files:
    `/opt/fs-directory-manager/.env` and `config.yaml` name two different, non-local DigitalOcean
    clusters with different credentials, while the running process uses `os.environ` →
    `127.0.0.1:3306`. Nothing is broken today. This is one `open()` away from the defect that was
    just closed in `queue_media.py`.

11. **Whether emergency codes are actually refused when assigning an extension is undetermined**,
    because the enforcement call is absent from the screen (item 7). The backend list exists
    (`EMERGENCY_CODES`, plus a per-country frontend list) but the Add-User path was not traced end to
    end. **This overlaps the open no-emergency-call-path item and should not be closed casually.**

## Explicitly could not determine

- **L1** — whether the missing `MCM_TENANT_INTERNAL_AUTH_V1` marker is a real regression. Auth
  middleware is present under a different shape; settling it needs an authenticated department
  upsert, which was out of scope.
- **L2** — whether the missing `"company_uuid is not optional"` tenant-scope marker matters. The
  control proved the grep and the file are fine; the patch may have targeted a since-rebuilt file.
- **R17** — whether the two missing welcome `.mp3` files exist in Wasabi. **Wasabi was not checked**
  (same open item carried forward from the voicemail work). They are lazily fetched, so local absence
  is not loss.
- **Everything marked WORKS** is proven by markers, routes, schema and source reading only.
  **No call was placed.** Nothing here is TESTED or CONFIRMED.
