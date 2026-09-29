# Phone systems — call routing half — 104.131.68.96 ("Unified-Backend")

**Status: PAUSED, NOT FINISHED.** Investigation was stopped by the coordinator
partway through. Roughly one component of five was measured across more than one
dimension. Everything not measured is marked so explicitly below. Nothing here
should be read as a clean bill of health for anything not named.

Diagnosis only. No fixes proposed, nothing written, changed or restarted on any
host. No calls placed. FreeSWITCH live call state was never touched.

## Ground truth established first

| Thing | Value | How it was established |
|---|---|---|
| Live unified frontend root | `/home/mycountrymobile-web/dist` on 215 | `server_name unified.mycountrymobile.com` → `root` in `/etc/nginx/sites-available/unified.mycountrymobile.com`, symlinked live from `sites-enabled` |
| Live entry bundle | `/assets/index-EYdYyWPc.js` (4.47 MB, mtime 28 Sep 14:09) | read from the deployed `dist/index.html` |
| Built from commit | `9bda58c4` "Captain Channels, rebuilt on top of what is actually live", branch `build/captain-channels-on-live-20260928`, served 2026-09-28T14:33:22Z | last line of `/var/log/mcm-web-deploys.log`; commit confirmed present in this checkout with `git log 9bda58c4` |
| Current-build asset set | 575 files, 494 of them `.js` | `find dist/assets -newermt '2026-09-28 14:00' -not -newermt '2026-09-28 15:00'`; the directory holds 44,265 files in total, so this list (saved to `scratchpad/build-files.txt` / `build-js.txt`) is the only safe grep target |
| Frontend API base | `https://api2.mycountrymobile.com` | `VITE_API_BASE_URL:"https://api2.mycountrymobile.com"` in the live entry bundle |

A note on the trap warned about: extracting a Vite chunk manifest from the entry
bundle returned **zero** chunk filenames. That is not a finding — it is my regex
failing, so I fell back to the mtime window, which is why the 575-file list above
is the control-bearing one. Any later grep must use that list, not `assets/*.js`.

## What is actually running on 104.131.68.96

Host confirmed by `hostname` = `Unified-Backend`, up 3 days 22 h (booted 25 Sep).

| Routing component | State |
|---|---|
| `fs-xml-api` = `/opt/fs-xml-api-1.2.5/dialplan_service.py` | **pm2-managed** (pm id 29, interpreter python3), pid 1427880, started 28 Sep 17:56, listening `127.0.0.1:9000`. It is NOT systemd, and the Go binary `fs-xml-api` in the same directory (Aug 24) is not the running thing. |
| `fs-directory-manager` | pm2, pid 306439, `127.0.0.1:9001`, running |
| `callcenter-config-shim` | pm2, pid 306506, `127.0.0.1:9002`, running |
| `queue-agent-service` | pm2, pid 306478, `127.0.0.1:9006`, running |
| `fs-configuration-api` | **does not exist on this host under that name** |
| `fs-configuration-manager` | binary present at `/opt/fs-configuration-manager/fs-configuration-manager`, `.env` binds `localhost:9012` — **not running, nothing listening on 9012** |
| FreeSWITCH | docker `mcm-freeswitch`, `NetworkMode=host`, started 25 Sep 13:02, healthy |
| Kamailio | systemd, active running |
| `cdr-ingest.service` | systemd unit present, **inactive (dead)** — noticed in passing, not measured |

`/etc/freeswitch/autoload_configs/xml_curl.conf.xml` binds dialplan→9000,
directory→9001, configuration→9002. Because the container is `network_mode=host`,
`localhost:9000` from inside the container is the host's service. So the dead
`fs-configuration-manager` is **not** a live gap: the `configuration` binding was
moved to the shim on 9002 (its `.env.bak-preshim` dates that change).

## Measured findings

| Component | What it expects | What's actually on 104.131.68.96 | The control I used | Verdict |
|---|---|---|---|---|
| **Call queues — queue record lookup** | `queue_media._queues_collection()` opens MongoDB and reads collection `queues`; every queue feature on the call path depends on it | The loader reads **`/opt/fs-xml-api-1.2.5/.env` off disk**, not the process env. That file still holds `MONGODB_URI=mongodb+srv://doadmin:…@db-mdb-sfo3-13875-ee598b11.mongo.ondigitalocean.com/…`. The **running process env** (`/proc/1427880/environ`) holds `MONGODB_URI=mongodb://…@127.0.0.1:27017/` — the file wins for this code path. | Read both: `.env` on disk and the live `/proc/<pid>/environ`. Same read on pids 306439 / 306478 / 306506 for comparison. | **BROKEN — wrong database, and unreachable anyway** |
| **Call queues — can that URI even open?** | `mongodb+srv://` needs `dnspython` under pymongo | `python3 -c "import dns"` → `ModuleNotFoundError: No module named 'dns'`. pymongo **3.11.0 is installed** (positive control), `pymysql` imports fine (second positive control), and `/usr/lib/python3/dist-packages` contains no `dns*`. pymongo 3.11 raises `ConfigurationError` on an `srv` URI without dnspython. The exception is swallowed by a bare `except Exception: pass`, and the `if _MONGO:` memo means it **never retries** for the life of the process. | Two positive controls (pymongo, pymysql) both imported, so the zero is real. | **BROKEN — `_queues_collection()` returns `None` permanently** |
| **Call queues — is the DO cluster reachable at all?** | TCP 27017 to the managed cluster | `getent hosts db-mdb-sfo3-13875-ee598b11.mongo.ondigitalocean.com` → rc=2 (no A record; it is SRV-only, `host -t SRV` does return `db-mdb-sfo3-13875-515ae2c2.mongo.ondigitalocean.com:27017`). TCP connect to that resolved host: **refused/blocked**. | Control: `getent hosts unified-ucaas-do-user-11297133-0.g.db.ondigitalocean.com` → resolves to 143.244.179.188; control: TCP to `127.0.0.1:27017` → **open**. | **BROKEN — even with dnspython installed it would not connect** |
| **Call queues — where the portal actually writes queues** | Same store the dialplan reads | `campaign-api` `.env`: `DB_CONNECTION_STR=mongodb://…@127.0.0.1:27017/mycountrymobile_db`, `TENANT_DB_HOST=127.0.0.1:27017`. The portal writes to the **local** mongod; the dialplan's queue code points at the **remote, dead** cluster. | Compared the two config sources directly. | **SPLIT-BRAIN — writer and reader are on different databases** |
| **Call queues — live behavioural proof** | Campaign legs land in their queue | `/root/.pm2/logs/fs-xml-api-out.log`, 29 Sep: `"campaign call has no queue to land in"` at 05:04:30, 05:06:55, 05:07:41, 05:15:29, 05:27:18, 05:38:48, 05:46:38 — seven times in under an hour, for four different queue ids. In `dialplan_service.py:6219-6225` that is exactly the `campaign_queue_record() is None` branch, and it answers with `hangup NO_ROUTE_DESTINATION`. | Positive control in the same log file: `"inbound call" route_type=QUEUE` lines are being written continuously, so the logger and the file are live, and the grep finds things it should. | **CONFIRMED BROKEN IN PRODUCTION TODAY — callers are being hung up** |
| **Call queues — the "queue greeting is working" counter-evidence** | — | The same log shows `"cached queue greeting"` at 28 Sep 14:53 / 17:52 and 29 Sep 00:43. That message is emitted by `queue_media.fetch_greeting` **for every caller of that function**, including the MySQL-sourced company-greeting and campaign-media paths (`greeting_file_for`, `campaign_media_path` → `SELECT filename FROM \`%s\`.ivrfiles`). It is therefore **not** evidence that Mongo works. | Traced the log string to `queue_media.py:236` and read all three call sites in `dialplan_service.py` (≈5994, 6283, 6303). | Counter-evidence examined and **rejected** |
| **Business hours — is the old "inert `closed_hour_action`" still true?** | My standing brief says `closed_hour_action` appears zero times in the dialplan | **No longer true on this host.** `dialplan_service.py` has `closed_hour_action_route()` and a full resolution chain: number-level hours → company/site/user policy via `site_policy_sections` (`effective_operational_hours`, `user_policy_record`, `site_operational_hours`, `company_operational_hours`), then per-queue hours, then per-IVR hours. | Read the code at 5390-5560 directly on the live host. | **The old worked example is stale — do not repeat it.** Superseded by the queue finding below. |
| **Business hours — the queue's own hours** | `queue_closed_route()` reads the queue's `settings.operational_hours` | It reads them **from the Mongo record that never loads**. `queue_closed_route` → `queue_record` → `_queues_collection()` → `None`. | Read `queue_media.py:672` and its call chain. | **BROKEN — a queue's own opening hours are unreadable** |
| **Business hours — the IVR's own hours** | `ivr_operational_hours(db_name, route_value)` | Reads MySQL `\`<tenant_db>\`.ivrs.settings` — a live, local, reachable store. Not affected by the Mongo fault. | Table reference read from the source. **Not verified against real tenant databases — see gaps.** | **Looks sound at the code level, NOT verified against data** |

## Ordered plain statements — most visible to a real user first

1. **A campaign call that reaches a person cannot be connected to an agent, because the queue record it must land in is absent from the database the dialplan reads.** The caller is answered and then hung up with `NO_ROUTE_DESTINATION`. This happened seven times between 05:04 and 05:46 on 29 September 2026, in the live `fs-xml-api` log on 104.131.68.96.
2. **A queue's greeting, hold music, "all agents busy" message, position and wait announcements, and callback offer cannot play, because the queue record that names those files is absent** — `queue_audio_actions()` returns two empty lists and the caller silently hears the switch's stock behaviour instead of what the customer configured.
3. **A queue's ring strategy, wrap-up time, maximum callers and "hold with no agent" rule cannot take effect, because the queue record they are stored on is absent** — every one of those readers takes the same `queue_record() → None` path and falls back to a hard-coded default.
4. **A queue's own opening hours and its own closed-hours destination cannot divert a caller, because the queue record carrying `settings.operational_hours` is absent.** The company-level and number-level hours checks still run and still work; it is only the per-queue override that is dead. The live log says this out loud: `"outside opening hours but no closed-hours destination for this route type" route_type=QUEUE`.
5. **The dialplan cannot see any queue the portal has created since the move to this host, because the portal writes queues to the local MongoDB on 127.0.0.1:27017 while the dialplan's queue code reads a DigitalOcean managed cluster named in a stale `.env` file.** Even a perfectly configured queue is invisible.
6. **`mongodb+srv://` connections from the dialplan cannot open at all, because the `dnspython` module is absent from the host's Python.** pymongo 3.11.0 and pymysql are both installed, so the absence is real and not a broken check. The failure is swallowed silently and memoised, so nothing retries and nothing is logged.
7. **`fs-configuration-manager` is installed but not running, and nothing on the host listens on its port 9012.** I am *not* calling this a user-visible fault: FreeSWITCH's `configuration` binding was re-pointed at `callcenter-config-shim` on 9002, which is running. Recorded because it is exactly the shape of the "copied without the thing that used it" defect, and because the next person will otherwise find the binary and assume it matters.
8. **`cdr-ingest.service` is loaded but inactive/dead.** Noticed in passing while listing systemd units; whether that is by design (timer-driven) or a gap was **not measured**.

## What I did NOT determine, and why

The coordinator paused the work before these were reached. None of the following
was measured — this is not "looked and found nothing", it is "never looked".

- **Ring groups — not measured, investigation paused before reaching this.** The only thing observed is that `dialplan_service.py` references a MySQL per-tenant table `ring_groups` (twice). No portal route traced, no controller read, no `SHOW COLUMNS` against any tenant DB, no check that a `DEPARTMENT`/ring-group route type resolves.
- **IVR menus — not measured beyond the hours branch.** Observed only that per-tenant MySQL `ivrs` and `ivrfiles` tables are referenced and that `ivr_operational_hours` reads `ivrs.settings`. The menu-key handling at `dialplan_service.py:4682-4751` was read once in passing. No route check, no DB check against real tenants, **no check that any IVR prompt audio file actually exists on disk** (dimension 4 entirely unmeasured).
- **Extensions — not measured, investigation paused before reaching this.** `fs-directory-manager` is running on 9001 with a correct local DSN, and that is the whole of what was established. No registration check, no portal route, no schema check.
- **Dimension 1 (ROUTES) — not measured for any of the five components.** No portal screen was traced to an API route constant in the 575-file current build, and no route string was grepped in any mounted router on the live backend. The frontend chunk list is prepared (`scratchpad/build-files.txt`, with routing-named chunks `queue-details-view-DZC4I5Lx.js`, `use-queue-skills-CqD9kcOc.js`, `groups-BR9Ke1xh.js`, `bussiness-hours-dialog-BlQtMd2N.js`, `location-hours-Bg7ReM6q.js`, `extension-utility-jkYNNKDH.js`, `ring-claim-BPstH4DU.js` — note the "bussiness" typo) but nothing was read from it.
- **Dimension 2 (DATABASE) — not measured against any real tenant database.** No `SHOW TABLES` or `SHOW COLUMNS` was run against any tenant DB, let alone the 2-3 required to detect per-tenant drift, and no repo migration was compared against live schema. The class of defect the brief warned about (columns live-but-not-in-migrations and vice versa) is **unexamined** for routing tables.
- **Dimension 4 (FILES) — not measured at all.** No IVR prompt audio, no hold-music file, no on-disk asset was checked for existence.
- **Dimension 5 (LINEAGE GAP) — not measured.** `docs/` and `backend-patches/` in this checkout were never searched for queue/ring-group/IVR/extension/business-hours tables, services, routes or config keys that have no counterpart on 104.131 today. The one lineage observation made incidentally is `fs-configuration-manager` (item 7 above), found by listing `/opt`, not by searching the repo.
- **Whether the local MongoDB actually contains the four queue ids from today's failures.** A `mongosh` read was refused by the permission classifier ("Production Reads"). That read would have closed the loop from "the reader points at the wrong store" to "and the right store has the data". Without it, finding 5 rests on configuration comparison plus the live hang-up log, not on seeing the documents. **If one permission is worth granting to finish this, it is a read-only `mongosh --eval` against 127.0.0.1:27017.**
- **Voicemail, greetings and music-on-hold** were out of scope by instruction. In passing: the queue Mongo fault also takes out queue-specific hold music and the queue's "no agent available" recording, which the other agent should know reaches into their area.

## Lane

This is diagnosis handed over as **CLAIMED-as-observed, not CONFIRMED**. Every
finding above is reproducible read-only from 104.131.68.96 and from
`/home/mycountrymobile-web/dist` on 215. No call was placed, so there is no SIP
trace behind finding 1 — its evidence is the live service's own log plus the
source branch that writes that line. An auditor should retest finding 1 with a
real campaign call before anyone acts on it.
