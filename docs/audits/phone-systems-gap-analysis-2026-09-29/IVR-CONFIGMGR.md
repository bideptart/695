# Phone systems: IVR menus + fs-configuration-manager dependency map
**Read-only investigation, 2026-09-29.** No writes, no deploys, no restarts, no calls placed, no switch config touched.

## Hosts and build, verified this pass

| Thing | Value | How verified |
|---|---|---|
| Backend | 104.131.68.96 "Unified-Backend" (`mcm-backend-new`) | `hostname`, `hostname -I` |
| Frontend | 215, `/home/mycountrymobile-web/dist` | local `stat` |
| Live entry bundle | `assets/index-BcKB9qOT.js` | `dist/index.html` |
| Built from | commit `4f417b84` (`fix/session-cascade-on-live-dd5f4998`), deployed 2026-09-29T06:17:22Z | `/var/log/mcm-web-deploys.log` last line |
| Current-build file set | 494 `.js` of 45,140 files in `assets/` | `find assets -newermt '2026-09-29 06:02' -not -newermt '2026-09-29 06:32'`; control = entry bundle present in the list |

Every frontend grep below ran against that 494-file list, never `assets/*.js`.

---

## Table: component | what it expects | what's actually present | control used | verdict

### Part 1 — IVR menus

| Component | What it expects | What's actually present | Control used | Verdict |
|---|---|---|---|---|
| **Portal IVR API calls** | `POST /api/tenant/ivr/upsert`, `POST /api/tenant/ivr/list`, `DELETE /api/tenant/ivr/delete` | All three present in live entry bundle `index-BcKB9qOT.js` as `UPSERT_IVR` / `IVR_LIST` / `IVR_DELETE` | `greeting/create` (known-good endpoint) found in same file set | OK |
| **Route `/api/tenant/ivr/info/:uuid`** | A caller | Route is registered in live `dist/routers/tenantRoute.js:57`, but **no string `ivr/info` anywhere in the 494-file current build** | `ivr/upsert` found in the same grep | Dead route, unused |
| **Routes answering on live backend** | 401 not 404 | `/ivr/list` 401, `/ivr/upsert` 401, `/ivr/info/:uuid` 401, body `{"message":"Authorization header missing"}` | Bogus route `/api/tenant/definitely-not-a-route-xyz` → **404**; `greeting/create` → 401 | OK — routes mounted and live |
| **Controller** | `TenantController` methods `upsertIvr`, `ivrList`, `ivrDelete`, `ivrInfo` | All four destructured at live `dist/routers/tenantRoute.js:24` | n/a (direct read of live compiled JS on 104.131) | OK |
| **Table `ivrs`** | Present per tenant | **84 of 84** tenant DBs | `voicemail_actions` → **33 of 84**, exactly matching the established prior finding | OK |
| **Table `ivrfiles`** | Present per tenant | **84 of 84** tenant DBs | same | OK |
| **Per-tenant column drift** | Risk flagged in prior pass | **Zero drift.** One single column signature for `ivrs` across all 84; one for `ivrfiles` across all 84 | `GROUP BY` on the signature would have shown >1 row if drift existed; the same query shape returned the 33/84 control correctly | OK — drift risk not realised |
| **`ivrs` dedicated columns** vs controller | `greetings`, `greeting_short`, `invalid_sound`, `no_input_sound`, `exit_sound`, `timeout_limit`, `max_failures`, `max_timeouts`, `inter_digit_timeout`, `exec_on_max_failures`, `exec_on_max_timeouts`, `confirm_*` | **All NULL** on every sampled row. Real config lives entirely in the `settings` JSON blob and `ivr_option` / `generic_keys` JSON | Sampled 5 real menus in `mcm_1789462060143`, plus row reads in `mcm_1785223442786`, `mcm_1785312032037` | Columns are vestigial; harmless but misleading |
| **Live DB the switch actually uses** | `/opt/fs-xml-api-1.2.5/.env` says `unified-ucaas-do-user-11297133-0.g.db.ondigitalocean.com:25060` | That host **refuses connection from 104.131** (errno 110). The running process's own env (`/proc/1586336/environ`) says `MYSQL_DSN=...@tcp(127.0.0.1:3306)/...` — local, and it works | `SELECT 1` against the DO host failed; `SELECT 1` against 127.0.0.1 returned 1 | **Same stale-`.env` class as today's fixed Mongo defect.** Currently harmless (process env is correct) but the file is a live trap |
| **Menu count** | — | **47 IVR menus** across 29 tenant DBs; 55 tenants have zero | Summed `COUNT(*)` per DB across all 84 | — |
| **Live numbers pointing at a menu** | — | **3 of 69** `did_numbers` have `forward_call_actions.call_handling.business_hours.type = "IVR"` | Same query returned `EXTENSION 45`, `QUEUE 14`, `AI 3`, `NULL 4` — sums to 69 = total rows | 3 numbers are directly exposed |
| **Dialplan: menu hours** | Something reads `ivrs.settings.operational_hours` | `ivr_operational_hours()` at `dialplan_service.py:2445-2474` reads `SELECT settings FROM <db>.ivrs`; called at line 5534-5549, diverting a shut menu to its `closed_hour_action` | Read the live file on 104.131 | **Wired** — this one is genuinely read |
| **Dialplan: menu-key transfers** | Handling around 4682-4751 | Confirmed. `build_transfer_dialplan()` at `dialplan_service.py:4681`+, with `menu_key_outside_refusal()` at 4655 enforcing `company_calling_permissions.ivr_external_forwarding`, high-risk ranges and international rules before a menu key may dial out | Read the live file | Wired — but only reachable **after** a key press |
| **Dialplan: running the menu** | Something that plays the greeting and collects a digit | `dialplan_service.py:5766-5778`: on `route_type == "IVR"` it emits `answer` then `{"application": "ivr", "data": <ivr_uuid>}`. That is FreeSWITCH's **native `ivr` application**, which resolves the menu name out of `ivr.conf`. The dialplan itself contains **no** `play_and_get_digits` for menus (the only occurrence, line 6170, is the campaign call-confirm prompt) | `grep -n "play_and_get_digits"` returned exactly one hit in a file where `grep -i ivr` returned 40+ hits | **The switch delegates the whole menu to `ivr.conf`** |
| **`ivr.conf` on disk** | A static file, or a generated one | **Neither.** No `ivr.conf.xml` in `/etc/freeswitch/autoload_configs/` (33 files listed, sofia/switch/modules/etc. all present); no `/etc/freeswitch/ivr_menus/` directory | The same `ls` listed `sofia.conf.xml`, `modules.conf.xml`, `xml_curl.conf.xml` — so the directory read works | **Absent** |
| **`ivr.conf` over XML-curl** | `configuration` binding serves it | `/etc/freeswitch/autoload_configs/xml_curl.conf.xml` binds `configuration` → `http://localhost:9002/v1/configuration` → `callcenter-config-shim`. The shim answers **only** `callcenter.conf` itself and proxies everything else to `http://localhost:9012` | Same file shows `dialplan` → :9000 and `directory` → :9001, both of which have live listeners | Chain confirmed |
| **Upstream :9012 (fs-configuration-manager)** | Listening | **Nothing listens on 9012.** `ss -lntp` shows 9000, 9001, 9002, 9004, 9006 — no 9012. No process matches `fs-configuration-manager` in `ps`. No systemd unit. Never under pm2 | `ss` in the same call returned five other ports correctly | **Dead** |
| **What the shim returns instead** | — | FreeSWITCH's `<result status="not found" />`, by design (`_proxy()` exception branch). Log: **75** × `"upstream unreachable, answering not found"`, `"url": "http://localhost:9012/v1/configuration"`, `"error": "Connection refused"`; most recent 2026-09-29T05:37:17Z | Same log has 2 × `"served callcenter.conf"` and 3 × `"shim listening"` — the log is being written and parsed correctly | **Every IVR menu definition request is answered "not found"** |
| **IVR prompt audio on disk** | Each menu's `settings.media.menu.value` playable by FreeSWITCH | 42 distinct menu-greeting filenames across the 47 menus. Searched all of `/etc/freeswitch` (the only host directory bind-mounted into `mcm-freeswitch`, confirmed by `docker inspect`): **3 present, 39 absent** | `find /etc/freeswitch -name recording-announcement.wav` → found at `/etc/freeswitch/sounds/mcm/recording-announcement.wav` | **39 of 42 absent** |
| **IVR audio cache dir** | Populated | `/etc/freeswitch/sounds/ivr/` holds **2 company folders, 2 real files** (+2 `.fs.wav` transcodes). Newest write **2026-09-05 12:31** | `ls -la` of the parent showed sibling dirs `greetings/` (21 folders, 41 files) and `queue/` | Cache froze the day fs-configuration-manager last ran |
| **Template path handling** | A path FreeSWITCH can open | `/opt/fs-configuration-manager/templates/ivr.conf.xml` emits `greet-long="{{ .Setting.Media.Menu.Value }}"` — a **bare filename, no directory**. `sound_prefix` is `/etc/freeswitch/sounds/en/us/callie` (`vars.xml:12`), where none of these files exist | Read the template directly | Whether the Go binary rewrote this to a full cached path is **UNDETERMINED** (stripped binary, no source on the machine) |
| **Audio formats** | Decodable | Mostly `.mp3`, several `.wav`, one `.m4a` (`mcm_1787814329776` / "akash"). `mod_shout`, `mod_av` and `mod_sndfile` are all in `modules.conf.xml` | Same grep found `mod_avmd` too | Not a blocker |
| **Queue audio, for contrast** | — | `queue_media.py` **does** fetch greetings from object storage onto disk at `/etc/freeswitch/sounds/mcm/greetings/<company_uuid>/<file>` before play, and fails open to stock audio. There is **no equivalent fetcher for IVR audio** anywhere in `fs-xml-api` | `queue_media.py` read in full | IVR has no fetch-to-disk path at all |

### Part 2 — fs-configuration-manager / native mod_callcenter dependency

| Component | What it expects | What's actually present | Control used | Verdict |
|---|---|---|---|---|
| **`callcenter.conf`** | A queue list | Shim serves it locally: valid XML, **empty `<settings>` and empty `<queues>`**. `mod_callcenter` therefore loads but holds nothing | Shim log shows `"served callcenter.conf"` | Loads, empty — matches the established finding |
| **`sofia.conf`** | SIP profiles | **Static on disk**: `/etc/freeswitch/autoload_configs/sofia.conf.xml` (+7 dated backups). Does **not** traverse the dead upstream | Listed alongside 32 other static confs | **SIP is not at risk** from fs-configuration-manager |
| **All other FreeSWITCH config** | — | 33 static files in `autoload_configs/`. Only `ivr.conf` and `callcenter.conf` were ever served over HTTP | Directory listing | `ivr.conf` is the **sole** real casualty |
| **Queue calls at call time** | Native `mod_callcenter`? | **No.** `dialplan_service.py:5825`, `:6183`, `:6196`, `:6356` all emit `{"application": "lua", "data": <scripts>/callcenter-queue.lua}`. That script calls `http://localhost:9006/api/callcenter/...` = **queue-agent-service** (listening, confirmed in `ss`). **Zero** `callcenter_config` / native queue-API calls in the script | `grep -c cc_queue` on the same file → 19, so the file is being read | **Queues do not depend on mod_callcenter.** The name is misleading |
| **Live queue state in the portal** | Native queue API? | **No.** `default-api/dist/services/alerts/liveQueueState.js` asks ESL `show channels as json` then `uuid_dump` per channel. No `callcenter_config` | `wc -l` = 178 lines, file read and non-empty | Independent of mod_callcenter |
| **Frontend `callcenter.*` strings** | Native module? | **No.** They are socket/NATS event names (`callcenter.agent-status-change`, `callcenter.member-offered`, …) emitted by esl-manager → NATS → socket-api | Found in `index-BcKB9qOT.js` alongside the `ivr/list` control | Not a dependency |
| **esl-manager queue load/unload** | `callcenter_config queue load <uuid>@<domain>` to succeed | Live `/opt/esl-manager/lib/index.js` (the file pm2 runs) `CallCenterController.addQueue` / `updateQueue` / `removeQueue` issue exactly that over ESL, on NATS actions `add-queue` / `update-queue` / `remove-queue`. `callcenter.conf`'s `<queues>` is empty, so there is nothing to load | 3 `callcenter_config` occurrences extracted with surrounding bytes from the minified live bundle | **Fails silently.** No call-path consequence found — the call path never reads native queues |
| **esl-manager `/queue-stats`, `/queue-stats/:queue`** | Native `callcenter::info` events | Served from in-memory `QueueStatsController`. **Nothing in the 494-file current frontend build requests `queue-stats`** | `ivr/list` found in the same file set | No user-visible surface found today |

### Part 1.5 — Lineage gap (`docs/` and `backend-patches/` in this checkout)

| Item | Then | Now | Verdict |
|---|---|---|---|
| `backend-patches/callcenter-config-shim/README.md` | "**Applied and live on `mcm-switch` (167.99.4.91) on 30 August 2026**"; states the upstream "answers `ivr.conf` and `sofia.conf` with **200**" and that a shim was chosen deliberately so as not to risk "directory and IVR lookups **that work today**" | On 104.131 that upstream is dead. The shim was carried to the new host; the service it depends on was not | **The shim's stated precondition no longer holds.** Its own design comment is now false on this host |
| `backend-patches/ivr-cleanup/` | Dry run listed key 7 in `mcm_1785223442786` ×2 menus, key 6 in `mcm_1785312032037`, and 5 security-test menus in `mcm_1785148080251` | `mcm_1785148080251` now has **ivrs = 0** — those 5 are gone. `mcm_1785312032037` / "IVR SALEs" still exists. README says the script was never run (safety classifier blocked it) | Partially overtaken by events; no record of who removed the 5 |
| `backend-patches/ivr-announcement/` | — | Contains only `install.sh`, **no README** | Undocumented |
| `backend-patches/ivr-digits/` | `backfill_digits_dialed.py`, `patch_digits_dialed.py` | **No README** | Undocumented |
| `backend-patches/ivr-menu-ai/` | `patch_ai_menu_key.py` | **No README**. The live dialplan (4695-4710) now refuses AI menu keys with a spoken message and `call_blocked=menu-ai-not-available` | Superseded by live code |
| `backend-patches/fs-xml-api/patch_ivr_transfers.py` + `apply-ivr-transfers.sh` + `apply-ivr-route.sh` | — | Corresponding live backup exists on 104.131: `dialplan_service.py.bak-ivr-transfers-20260905-165001` | Applied |
| **`ivr.conf` generation** | Was fs-configuration-manager's job | **Nothing in `docs/` or `backend-patches/` covers it.** No generator, no patch folder, no replacement, no mention of port 9012 needing to run | **The one missing counterpart that matters.** `docs/call-queues-and-ivr-sheet.md` exists but no build/patch artefact addresses the config manager |

---

## Ordered list: "X cannot work because Y is absent"

Most user-visible first.

1. **No IVR menu can play or answer a keypress on 104.131, for any tenant, because `ivr.conf` is never produced.** The live dialplan (`/opt/fs-xml-api-1.2.5/dialplan_service.py:5766-5778`) answers the call and hands it to FreeSWITCH's native `ivr` application with the menu UUID. That application resolves the menu out of `ivr.conf`, which does not exist as a static file and is only ever fetched over the XML-curl `configuration` binding → `:9002` (`callcenter-config-shim`) → `:9012` (`fs-configuration-manager`, **not running, nothing listening, no systemd unit, never under pm2**). The shim answers `<result status="not found" />` — 75 such log lines, latest 2026-09-29T05:37:17Z. **47 menus across 29 tenants; 3 live `did_numbers` point straight at one.** A caller on those 3 numbers is answered and then gets whatever FreeSWITCH does with an unknown menu — not the menu.

2. **Even if `ivr.conf` were produced today, 39 of the 42 distinct menu greetings could not play, because the audio files are not on the switch's disk.** Searched all of `/etc/freeswitch` — the only host directory bind-mounted into `mcm-freeswitch` (`docker inspect`) — for every `settings.media.menu.value` across all 84 tenant databases: **3 present, 39 absent** (control: `recording-announcement.wav` found). This is the "caller hears nothing" class, and it is independent of defect 1.

3. **IVR prompt audio has no fetch-to-disk path at all, because nothing equivalent to `queue_media.py` exists for menus.** Queue greetings are downloaded from object storage into `/etc/freeswitch/sounds/mcm/greetings/<company_uuid>/` before play, and fail open to stock audio. IVR audio was only ever cached by the dead Go binary into `/etc/freeswitch/sounds/ivr/`, which holds **2 files, last written 2026-09-05**. Nothing in `fs-xml-api` will ever populate it.

4. **`fs-configuration-manager` cannot be restored by reading its source, because the binary is stripped and no source exists on the machine** — stated in the shim's own header comment and its README, and confirmed: `/opt/fs-configuration-manager/` holds only the two binaries, five `.env` backups and three templates.

5. **`callcenter_config queue load <uuid>@<domain>` fails for every queue, because `callcenter.conf`'s `<queues>` block is empty.** Live `/opt/esl-manager/lib/index.js` (`CallCenterController.addQueue`/`updateQueue`/`removeQueue`) issues these over ESL whenever a queue is created, edited or deleted in the portal. **This has no effect on whether queue calls work** — see item 9 — but it means native `mod_callcenter` holds zero queues, zero agents, zero tiers permanently.

6. **`/api/tenant/ivr/info/:uuid` cannot be exercised from the product, because no caller exists.** The route is registered at live `dist/routers/tenantRoute.js:57`, but the string `ivr/info` appears in **none** of the 494 files of the current build `index-BcKB9qOT.js` (control: `ivr/upsert` found in that same set).

7. **The `ivrs` table's 16 dedicated menu columns cannot influence anything, because nothing writes them.** `greetings`, `greeting_short`, `invalid_sound`, `no_input_sound`, `exit_sound`, `timeout_limit`, `max_failures`, `max_timeouts`, `inter_digit_timeout`, `exec_on_max_failures`, `exec_on_max_timeouts`, `confirm_attempts`, `confirm_key`, `confirm_macro`, `did_number`, `language` are NULL on every row sampled. All real configuration lives in the `settings` / `ivr_option` / `generic_keys` JSON blobs. The `ivr.conf` template reads the Go struct's `.Timeout`, `.MaxFailures`, `.DigitLen` etc., whose mapping to those NULL columns is **undetermined** (stripped binary).

8. **`/opt/fs-xml-api-1.2.5/.env` cannot be trusted as a description of the running service, because the process's own environment differs.** The file names a DigitalOcean managed MySQL host that **refuses connections from 104.131** (errno 110); `/proc/1586336/environ` shows the live process using `127.0.0.1:3306`, which works. This is the identical defect class to today's fixed campaign-queue Mongo URI. Harmless right now; a restart that picked up the file would not be.

9. **Nothing else in phone systems depends on native `mod_callcenter` or on the missing configuration** — stated as a negative finding, with controls:
   - **Queue calls do not.** Every queue branch in the live dialplan (lines 5825, 6183, 6196, 6356) executes `lua callcenter-queue.lua`, which calls `http://localhost:9006/api/callcenter/...` = **queue-agent-service** (listening). Zero `callcenter_config` calls in that script (control: `cc_queue` matched 19 times in the same file).
   - **Live queue state in the portal does not.** `default-api/dist/services/alerts/liveQueueState.js` uses ESL `show channels as json` + `uuid_dump`.
   - **SIP does not.** `sofia.conf.xml` is static in `/etc/freeswitch/autoload_configs/` alongside 32 other static configs. Only `ivr.conf` and `callcenter.conf` ever traversed the dead upstream.
   - **The frontend does not.** Its `callcenter.*` strings are NATS/socket event names, not module calls; nothing in the current build requests `/queue-stats`.

10. **The shim's own documented justification no longer holds, because it was written for a different host.** `backend-patches/callcenter-config-shim/README.md` says "Applied and live on **`mcm-switch` (167.99.4.91)** on 30 August 2026" and that the upstream "answers `ivr.conf` and `sofia.conf` with **200**", choosing a shim so as not to risk "IVR lookups **that work today**". On 104.131.68.96 that upstream is dead, so the shim now guarantees the opposite of its stated purpose. **No document or patch folder in this checkout covers `ivr.conf` generation or port 9012 at all.**

---

## Explicitly could not determine

- **Whether FreeSWITCH's runtime log records the `ivr.conf` lookup failing.** `docker logs mcm-freeswitch` returns **7 lines** of container-start noise; a control grep for the literal `freeswitch` in that output returned **0**, so docker logs is not the runtime log here. `/var/log/freeswitch` is not bind-mounted (only `/etc/freeswitch` and `/opt/call-recordings`), `.GraphDriver` is not exposed by `docker inspect` on this daemon, and I did not `docker exec`.
- **`fs_cli -x 'callcenter_config queue list'` — not run, deliberately.** It requires `docker exec` into `mcm-freeswitch`. The task's absolute constraint ("do NOT touch the switch/FreeSWITCH config") and its later named permission for this one query point in opposite directions, and the instruction was not to guess at the boundary. Stating it rather than assuming. The conclusion in item 5 rests on the shim serving a verifiably empty `<queues>` block, not on this command.
- **Whether `fs-configuration-manager` rewrote `{{ .Setting.Media.Menu.Value }}` into a full cached path at render time.** The template emits a bare filename; `sound_prefix` is `/etc/freeswitch/sounds/en/us/callie`, where none of these files exist; the binary that would answer is stripped with no source. So it is unknown whether IVR audio would have resolved even when the service ran.
- **Whether the 39 missing audio files still exist in Wasabi object storage.** Not checked — no object-storage credentials were used and it was out of scope. Absence from the switch is proven; loss is not.
- **How the Go struct fields in the template (`.Timeout`, `.MaxFailures`, `.DigitLen`, `.MaxFailureExec`, …) mapped to the all-NULL `ivrs` columns versus the `settings`/`generic_keys` JSON.** Stripped binary.
- **Whether `/queue-stats` has any consumer outside the current frontend build** (another service, a dashboard, an external poller). Only the 494-file current build was searched.
- **Who deleted the 5 security-test menus from `mcm_1785148080251`.** The `ivr-cleanup` README says its script was never run, yet `ivrs` is now 0 for that tenant.

---

## Status

**CLAIMED — not CONFIRMED.** No live call was placed (constraint), so nothing here is LIVE VERIFIED. Every finding is from live bytes on 104.131.68.96 and the live `dist` on 215, each with a stated positive control. Hand to the Auditor.
