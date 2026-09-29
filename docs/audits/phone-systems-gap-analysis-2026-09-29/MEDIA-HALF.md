# Phone systems — media/voicemail half — 104.131.68.96 ("Unified-Backend")

**Date:** 2026-09-29
**Scope:** voicemail, greetings, music on hold, and the settings behind them.
**Status: PAUSED, NOT COMPLETE.** The coordinator halted this investigation part-way
through dimension 2 (DATABASE). Roughly 40% of the brief was measured. Everything
not measured is named as such below — do not read an absent row as a clean row.

**Hosts every piece of evidence came from**
- `104.131.68.96` (ssh alias `mcm-backend-new`, hostname `Unified-Backend`) — all
  backend, switch-config, disk and MySQL evidence.
- `215` (this machine) — the deployed unified frontend at
  `/home/mycountrymobile-web/dist`, confirmed as the document root in
  `/etc/nginx/sites-available/unified.mycountrymobile.com` line 23, symlinked live in
  `sites-enabled`. Entry bundle `/home/mycountrymobile-web/dist/assets/index-EYdYyWPc.js`
  (from `index.html`, mtime 2026-09-28 14:33). Current build = the 575 files under
  `assets/` with mtime ≥ 2026-09-28 14:00 (494 of them `.js`); I grepped that
  explicit file list, never `assets/*.js`.
- `ucaas2.mycountrymobile.com` was NOT examined, as instructed.

**How requests reach the backend:** the frontend's `VITE_API_BASE_URL` is baked in as
`https://api2.mycountrymobile.com`. On 104.131 `/etc/nginx/conf.d/ucaas-lb.conf`
(server block at line 161) proxies `/api/media/` and `/` alike to `127.0.0.1:3000`,
which is **default-api 1.2.9** at `/var/www/prod/default-api/dist/app.js`. So
default-api is the single API gateway; `media-api` on :3005 is NOT in the browser path.

---

## Table

| Component | What it expects | What's actually on 104.131.68.96 | The control I used | Verdict |
|---|---|---|---|---|
| **Voicemail PIN challenge (`*97`)** | `dialplan_service.py` line 42: pepper at `/etc/freeswitch/.voicemail-pin-pepper`, or `$VOICEMAIL_PIN_PEPPER_FILE`. Without it `voicemail_pin_digest()` logs *"voicemail PIN pepper unavailable; challenge disabled"* and returns nothing. | **File does not exist.** `find /etc /opt /var/www -maxdepth 3 -name '*pepper*'` → nothing. No `PEPPER` key in `/opt/fs-xml-api-1.2.5/.env`. No `PEPPER`/`VOICEMAIL` var in the running process env (`/proc/1427880/environ`, the live `fs-xml-api` started Mon Sep 28 17:56:03). | The same `find`/`grep` pair found `/etc/freeswitch/sounds/mcm/greetings/...` and the 11 other `.env` keys, so the search works. | **BROKEN — silently disabled.** Any PIN set on the Voicemail screen is never asked for. |
| **Voicemail PIN rollout policy** | `dialplan_service.py` line 1886 selects `FROM voicemail_pin_rollout_policies`; rows drive whether PIN entry is mandatory. | Table **exists** in `mycountrymobile_db` (with `voicemail_pin_reminders`, `voicemail_pin_rollout_history`) but holds **0 rows**. | Same query shape returned 33 rows for `voicemail_actions`, so the information_schema/count path works. | Table present, **unconfigured**. Enforcement is optional-by-default everywhere. Moot while the pepper is missing. |
| **Voicemail workflow (assign / resolve / note)** | Frontend calls `POST /api/tenant/voicemail/action`, `GET /api/tenant/voicemail/action/:call_uuid`, `POST /api/tenant/voicemail/actions` (string found in `assets/index-EYdYyWPc.js`). Backend forwards to tenant-api; storage is a per-tenant `voicemail_actions` table. | Routes **are mounted**: `/var/www/prod/default-api/dist/routers/tenantRoute.js` lines 65–67, behind `AuthMiddleware`. `app.use("/api/tenant", tenantRoute)` at `app.js:282`. **But the table exists in only 33 of 84 tenant databases.** All 3 sampled tables hold **0 rows**. | `SELECT COUNT(*) ... information_schema.schemata LIKE 'mcm_%'` → 84; `... tables WHERE table_name='voicemail_actions'` → 33. Positive control: `user_template` exists in all 84. | **PARTIAL — 51 tenants have no table.** Assign/resolve on those tenants can only fail. Not yet proven what the error looks like to a user (not measured). |
| **Voicemail audio storage** | `recording-upload.sh` → `/opt/voicemail-process.py` writes/reads under the recording tree; the tree is bind-mounted into the switch (`docker inspect mcm-freeswitch`: `/opt/call-recordings -> /opt/call-recordings rw`). | `/opt/call-recordings/storage/voicemail/default/<uuid>/msg_<uuid>.wav` exists, 11 message directories, **14 .wav + 6 `.uploaded` markers = 20 files total**. Oldest 2026-09-25 (the move date) — **nothing pre-dates the move**. Sizes 98 B to 2.4 MB. | Directory listing + `find -printf` returned real byte counts and the newest file is from 2026-09-29 00:43, so the tree is live and being written. | **WORKING but empty of history.** The ~1,914 files the old host held have no counterpart here (see lineage note). One file is **98 bytes** — header-only, no audio. |
| **Greeting fetch to the switch (`fetch_greeting`)** | `/opt/fs-xml-api-1.2.5/queue_media.py`: reads Wasabi creds from `/var/www/prod/media-api/.env`, pulls key `<company>/greeting/<file>` then `default/recording/<file>`, caches to `/etc/freeswitch/sounds/mcm/greetings/<company>/<file>` — the only host dir mounted into the container. | `/var/www/prod/media-api/.env` present with all 5 `WASABI_*` keys. Cache dir present with **20 company subdirectories**, files dated 2026-09-01 through **2026-09-29 00:43** — i.e. written *after* the move. `docker inspect` confirms `/etc/freeswitch -> /etc/freeswitch rw`. | The cache directory being written on 28–29 Sep is itself the positive control: the Wasabi path demonstrably still works on this host. | **WORKING.** This is the one part of the chain that clearly survived the move intact. |
| **Stock voicemail greeting file** | `dialplan_service.py` line 2936: `STOCK_VOICEMAIL_GREETING = "mcm-default-vm-default.mp3"`, fetched via the same helper; fallback when a person has no recording. Without it the caller "hears only the beep" (the code's own words). | Present on disk at `/etc/freeswitch/sounds/mcm/greetings/1b3974fd-56ed-488f-9377-5a8e53bfbb30/mcm-default-vm-default.mp3`, **233,280 bytes** — for exactly one company. | Directory listing of all 20 cached company dirs; only this one holds the stock name. | **PARTIAL / UNPROVEN.** The file is real, but it is cached for one tenant only. Whether the Wasabi `default/recording/` key still exists for every other tenant to fetch **was not measured — investigation paused before reaching this.** |
| **Music on hold — stock audio** | `vars.xml:13` sets `hold_music=local_stream://moh`; `local_stream.conf.xml` points `moh/8000`, `moh/16000`, `moh/32000`, `moh/48000` at `/etc/freeswitch/sounds/music/<rate>`. | All 4 rate directories present, **16 .wav files**, 2.2 MB – 37 MB each (4 classical tracks × 4 rates). `mod_local_stream` is listed `<load .../>` in `modules.conf.xml:29`. | `find -printf "%s %p"` gave real byte counts; the same command found the 98-byte voicemail, so it is not rounding up. | **PRESENT on disk.** Whether `mod_local_stream` is actually loaded in the *running* switch **was not verified** — that needs `fs_cli`, which was out of bounds for this read-only pass. |
| **Music on hold — per-company choice** | `dialplan_service.py` line 3690 loops slots `("ring_tone", "on_hold_music", "welcome_greeting")`, and line 3713 emits `set hold_music=<local path>` from `greeting_file_for(...)`. So the switch **does** read the setting. | Code is present in the live file (`/opt/fs-xml-api-1.2.5/dialplan_service.py`, mtime 2026-09-28 17:55:30, **older than** the running process started 2026-09-28 17:56:03 — so what is on disk is what is running). | Grep for `on_hold_music` found it; the same grep found `closed_hour_action`-style absences elsewhere, and found `greetings.on_hold_music` in the frontend bundle too. | **CODE PRESENT.** Whether any tenant actually has a value saved, and whether it plays, **was not measured — investigation paused before reaching this.** |
| **Greeting management screens** | Frontend calls `/api/tenant/greeting/{create,update,list,voice-list,upload-v2,delete}` and `/api/media/upload/url`, `/api/media/delete`. | All mounted in `tenantRoute.js` lines 46–52 behind `AuthMiddleware`; `mediaRoute.js` has `/upload/url`, `/direct/upload/url`, `/:uuid/:type/:file_name`, `/direct/:uuid/:type/:file_name`, `/default/:type/:file_name`, `/delete`, `/get-bucket-size`. Controllers `TenantController`, `Media/MediaController` are required at the top of each router and the processes are online. | Extracted 464 distinct `/api/...` strings from the 494 current-build chunks; `/api/admin/company/info` etc. came back, so the extraction works. | **ROUTES MOUNTED.** **No live HTTP probe was run** (404-vs-401) — not measured. Controller *behaviour* not read. |
| **`media-api` (pm2, :3005)** | Assumed by the brief to serve greetings/hold music. | **It does not sit in the browser path at all** — nginx sends `/api/media/` to :3000 (default-api). `media-api`'s whole dist is one 49 KB file, `/var/www/prod/media-api/dist/src/index.js`, which mounts a single `app.use("/", route.router)`. | nginx `location /api/media/ { proxy_pass http://127.0.0.1:3000; }` at `ucaas-lb.conf`, read directly. | **The brief's assumption is wrong.** What media-api actually does **was not determined — investigation paused before reaching this.** |
| **Voicemail-to-email / voicemail-to-text** | `/opt/voicemail-process.py` POSTs to `default-api` `/api/internal/voicemail-process`, which "reads the mailbox owner's and the company's *Voicemail to text* switch, transcribes when it is on, and emails". Frontend holds `settings.voicemail_pin.voicemail_to_text` and `voicemail_to_text_chosen`. | Script present and readable. `app.use("/api/internal", ...)` is mounted (`app.js:254`). | — | **NOT MEASURED.** I did not confirm the `/internal/voicemail-process` route exists inside `internalRoute.js`, nor that the notification/SendGrid leg works. Investigation paused. |
| **In-call voicemail inbox (`*97` listening)** | `dialplan_service.py:28` imports `unread_messages, inbox_actions` from `voicemail_inbox`; `VOICEMAIL_CODE = "*97"`. | Import line confirmed present in the live file. | — | **NOT MEASURED.** `voicemail_inbox.py` was never opened. Investigation paused. |
| **Personal / company greeting selection** | `greeting_file_for()` (line 3629) falls back person → company → stock, keyed on `users.greetings` (in shared `mycountrymobile_db`) and `user_template.greetings` / `ivrs.greetings` per tenant. | `greetings` column exists on `mycountrymobile_db.users` (alongside `settings`, `call_forwarding`) and on `user_template` and `ivrs` in **all 84** tenant DBs. Sampled non-empty `user_template.greetings` rows: `mcm_1785148080251` = 6, `mcm_1785223442786` = 0, `mcm_1789542880047` = 0. | First control (`table_name='users'` in `mcm_%`) returned **zero** — I did not accept that; chasing it showed `users` lives in the shared `mycountrymobile_db`, not per tenant. The dialplan's `FROM users` is therefore correct. | **SCHEMA INTACT.** Whether the 6 saved rows point at files that exist in Wasabi **was not measured.** |
| **Retention of voicemails** | Frontend string `retention_voicemails`; `app.use("/api/retention", ...)` mounted at `app.js:307`. | Mount confirmed. Nothing else checked. | — | **NOT MEASURED.** Investigation paused. |
| **LINEAGE GAP (dimension 5)** | grep `docs/` and `backend-patches/` in the 215 checkout for voicemail/greeting/MOH tables, routes, config keys, file-path conventions with no counterpart on 104.131. | — | — | **NOT DONE AT ALL.** This entire dimension was never started. The one lineage observation I can make is incidental, below. |

### The one lineage observation I can actually support

`docs/audits/RECORDING-DELIVERY-GAP-2026-09-24.md` records **1,914 voicemail files** in
`/opt/call-recordings/storage` on the old host 104.194.8.181. On 104.131.68.96 that exact
path exists and holds **20 files, none older than 2026-09-25** — the move date. How I tried
to find a counterpart: `find /opt/call-recordings/storage -type f | wc -l` (20),
`find ... -printf "%T@ %s %p" | sort -n | head` (oldest = 2026-09-25), and a full `/opt`
listing for any other voicemail-shaped directory (none). I did **not** check whether the
1,914 files are safe in Wasabi — that is the obvious next step and it was not taken.
**Do not treat this as data loss until Wasabi is checked.** Six of the 14 local `.wav`
files carry a sibling `.uploaded` marker; what writes that marker, and whether the other
eight are therefore un-uploaded, **was not determined**.

---

## Ordered: "X cannot work because Y is absent"

Ordered by how visible each is to a real person — caller or agent first, invisible
backend gaps last.

1. **The voicemail PIN cannot protect anybody's mailbox, because the pepper file
   `/etc/freeswitch/.voicemail-pin-pepper` is absent from 104.131.68.96 entirely.** The
   live router reads it at start-up and, when it cannot, disables the challenge and
   carries on. Anyone who dials `*97` reaches the mailbox without being asked for the PIN
   the Voicemail screen told them to set. Verified against the *running* `fs-xml-api`
   process (pid 1427880), not just the disk.

2. **Assigning, resolving or noting a voicemail cannot work for 51 of the platform's 84
   tenants, because the `voicemail_actions` table is absent from those 51 databases.** The
   routes are mounted and answer; the table they write to only exists in 33. Which error
   the agent actually sees was not measured.

3. **Voicemail history from before 2026-09-25 cannot be played from this host's disk,
   because none of it is here** — 20 files, all post-move, against 1,914 recorded on the
   old host. Whether the portal serves them from Wasabi instead was not checked, so this
   is a flagged risk, not a proven loss.

4. **At least one stored voicemail cannot contain audio, because the file is 98 bytes** —
   `/opt/call-recordings/storage/voicemail/default/a5bd159a-cdfd-42fc-9a8b-6b04a1ba8ff5/msg_5d72827e-16e6-4b51-80a6-60e2e9719aad.wav`.
   A caller left a message and there is nothing to play back. I did not run `file` on it
   (paused before the audio-sanity sweep), so "header-only" is inferred from size alone.

5. **Mandatory voicemail-PIN rollout cannot take effect for anyone, because
   `voicemail_pin_rollout_policies` holds zero rows.** The table and the code that reads
   it both exist; nothing has been configured. Invisible to users today and moot while
   item 1 stands.

### Explicitly not determined, and why

- **Whether any of the mounted routes actually answer** (404 vs 401 vs 500). No live HTTP
  probe was run — paused before dimension 1's probe step.
- **What `media-api` on :3005 does.** Proven only that it is *not* what serves greetings
  to the browser. Paused before reading its bundle.
- **Voicemail-to-email and voicemail-to-text end to end.** The `/api/internal` mount
  exists; the `voicemail-process` route inside it was never confirmed.
- **The `*97` listening experience.** `voicemail_inbox.py` was never opened.
- **Whether `mod_local_stream` is loaded in the running switch.** Needs `fs_cli`, which the
  brief placed out of bounds. Config and audio files are correct on disk; the running
  state is unverified.
- **Whether the stock `mcm-default-vm-default.mp3` is fetchable from Wasabi for the 19
  tenants that have not cached it.** Only one tenant's cache holds it.
- **Whether any tenant has a hold-music or welcome-greeting value saved, and whether the
  file behind it exists.** The switch-side code that reads the setting is present and
  running; the data behind it was never sampled.
- **Dimension 5 (lineage) as specified** — no grep of `docs/` or `backend-patches/` was
  performed. Nothing in this report should be read as "no other lineage gap exists".
- **Audio sanity (`file <path>`) on a sample of greetings, MOH and voicemail.** Sizes only.

No fixes are proposed. Nothing here is CONFIRMED; this is a paused diagnosis for the
Auditor to retest.
