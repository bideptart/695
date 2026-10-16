# 695 Greetings and Audio Prompts: Reference Spec

Written 16 Oct 2026 from read-only checks on the 695 server. It describes how 695 handles greetings, prompts, hold music and announcements today, so that **Unified and Acepeak can rebuild the feature in their own code**.

**Rebuild it; do not connect to 695.** Do not call 695's APIs. Do not read 695's database, bucket or FreeSWITCH. Do not reuse 695's keys. Every app needs its **own** storage bucket, its **own** TTS key and its **own** media service (see section h).

Redaction: `<tenant>` is a company uuid or tenant database, `<ext>` an extension, `<number>` a phone number, `<uuid>` any other id. No secrets, names, numbers or emails appear here. Settings appear by NAME only.

## Sources and what the line numbers refer to

| Tag | What | Version the line numbers refer to |
|---|---|---|
| **FE** | Portal source, `/home/695-web` | `origin/staging` = **1424f78c3** (live portal, 15 Oct 2026) |
| **DA** | default-api, live compiled JS `/var/www/prod/default-api/dist` | live files on 16 Oct 2026; `routers/mediaRoute.js` changed 16 Oct 05:40 UTC |
| **TA** | tenant-api, live `/var/www/prod/tenant-api/dist` | live 16 Oct 2026 |
| **MA** | media-api, live `/var/www/prod/media-api/dist/src/index.js` (webpack bundle) | live 16 Oct 2026 |
| **FX** | Dialplan service, live `/opt/fs-xml-api-1.2.5/dialplan_service.py` and `queue_media.py` | `dialplan_service.py` changed 15 Oct 09:15, sha256 starts `1a1bfebb78e6d729`; `queue_media.py` changed 25 Sep, sha256 starts `24105a80e970bc32` |
| **FS** | FreeSWITCH config `/etc/freeswitch`, bind-mounted into the docker container `mcm-freeswitch` | live 16 Oct 2026 |
| **LUA** | `/etc/freeswitch/scripts/callcenter-queue.lua`, `functions.lua`, `config.lua` | live 16 Oct 2026 |

There is no `src/` next to any backend `dist/`. Only compiled JS is live, so backend line numbers refer to compiled files.

---

## The model in one paragraph

Each company has **one media library**: the per-tenant MySQL table `ivrfiles`, served by the API `/api/tenant/greeting/*`. The **audio bytes** live in an S3-compatible bucket (Wasabi) under `<tenant>/greeting/<file>`. The platform's stock recordings live under `default/recording/<file>`.

Every screen that has a greeting slot (company, person, IVR, queue, department, number, campaign, closed hours) stores only a small JSON block: `{enabled, value: <filename>, ...}`. That block lives in that screen's own record. Nothing is copied.

At call time, the dialplan service (Python, behind FreeSWITCH `mod_xml_curl`) reads the block and downloads the file **once** from the bucket into a directory FreeSWITCH can see (`/etc/freeswitch/sounds/mcm/greetings/<tenant>/<file>`). It then emits plain `playback` or `set` actions with that local path.

FreeSWITCH never fetches over HTTP: there is no http_cache and no shout:// URLs. Files are played exactly as uploaded (mp3 through `mod_shout`, wav through `mod_sndfile`). **No conversion happens anywhere.**

---

## a) Greeting types 695 has

| # | Type | Where it is set (FE, origin/staging) | Stored as | Played by (FX live) | Works today? |
|---|---|---|---|---|---|
| 1 | **Media library** (all uploads) | `/admin-settings/phone/media[/greetings\|prompts\|voicemail]` (`src/router/index.tsx:1691-1697`), page `src/pages/greetings/greetings-content/index.tsx` (tabs `:112-117`) | `ivrfiles` row + bucket object | n/a | yes |
| 2 | **Company welcome message** (`welcome_greeting`) | Company › Greetings, `/admin-settings/company/greetings` (`router :865`), `src/pages/admin-settings/company/cra-greetings.tsx:43-73` | `company_settings` section `greetings` | `call_audio_actions` `dialplan_service.py:3686-3736` (answer + playback) | yes: 3 company welcomes applied, per the dialplan log of 4-16 Oct |
| 3 | **Company on-hold music** (`on_hold_music`; hidden on Starter `cra-greetings.tsx:211`) | same page | same | `set hold_music=<path>` `:3725` | yes |
| 4 | **Company ringback tone** (`ring_tone`) | same page | same | `set ringback / transfer_ringback / instant_ringback` `:3716-3722` | yes |
| 5 | **Company voicemail message** (`voicemail`) | same page | same | `person_greeting_actions` `:2965-2989` | yes |
| 6 | **Personal greetings** (the same four slots per person; company can **lock** a slot) | `/admin-settings/account/greetings` (`router :1009`), `src/pages/settings/greetings/personal-greetings.tsx:61-101`; admin editor `src/pages/admin-settings/people/update-forwarding/greetings/index.tsx:19-47`; user template `.../templates/user-settings/add-edit-user-settings/greetings/index.tsx:111-141` | `users.greetings` JSON | `greeting_file_for` `:3639-3683` (person, else company; a company `locked` slot wins) | yes |
| 7 | **IVR menu prompt** (`menu`, always on), **IVR welcome**, **IVR invalid** | IVR › Media tab, `src/pages/.../phone-systems/ivr-menus/add-edit-ivr/media/index.tsx:13-41` | `ivrs.settings.media.{welcome,menu,invalid}` | `ivr <ivr-uuid>` `:5928-5940` → menu comes from `ivr.conf` | **NO**: `ivr.conf` cannot be loaded (section i, gap G1) |
| 8 | **IVR key "Play an announcement"** (type `MESSAGE`, optional return to menu) | `key-presses/index.tsx:126-146`, `forwarding-actions.tsx:43,295-315` | `ivrs.ivr_option[]` `{key,type:'MESSAGE',value,return_to_menu}` | inside the IVR menu | **NO** (same cause) |
| 9 | **Closed-hours / after-hours announcement** (number, queue, IVR) | the closed-hours action, type `MESSAGE` (`forwarding-actions.tsx`) | `closed_hour_action {enabled,type:'MESSAGE',value:<file>}` | `closed_hour_action_route` `:2420-2440` → GREETING/MESSAGE branch `:6037-6052` | yes (copy test, section g) |
| 10 | **Holiday** | same action; a holiday is a closed day | `operational_hours.holidays[] {from,to,...}` | `business_hours_state` `:2204` (holiday checked first, `:2235-2248`) | yes (copy test); **no per-holiday greeting** |
| 11 | **Number announcement route** (number routed straight to a recording) | number routing type GREETING/MESSAGE | `did_numbers.forward_call_actions.call_handling.business_hours {type,value}` | `:6037-6052`: answer, playback, hangup | yes (copy test) |
| 12 | **Queue welcome** (`welcome`, labelled "Business hour") | `add-edit-call-queue/greetings/index.tsx:29-66` | Mongo `queues.settings.media.welcome` | `queue_media.welcome_actions` `queue_media.py:128-146` (playback before the queue script) | yes |
| 13 | **Queue hold music** (`hold`) | same | `settings.media.hold` | `set cc_hold_music` `queue_media.py:32-43` | yes: 4 company hold-music plays logged |
| 14 | **Queue waiting message** (`waiting`) | same, `:221` in common-greetings | `settings.media.waiting` | `cc_waiting_media`, mixed in with `uuid_displace` (`callcenter-queue.lua:889-905`) | yes |
| 15 | **Queue periodic announcement** (`delay`, `interval_seconds`, default 60) | same `:84-111` | `settings.media.delay` | `cc_repeat_media` + `cc_repeat_interval` (10-600 s; `queue_media.py:45-48,715`) | yes |
| 16 | **Queue ring tone** (`ring_tone`) | same | `settings.media.ring_tone` | `cc_ring_tone` (`lua:151`) | yes |
| 17 | **Queue no-agent message** (`no_agent_available`) | the UI row is commented out (`:56-65`), but the value is still saved | `settings.media.no_agent_available` | `cc_no_agent_available_media`, `lua:1908`; default `vm-no_agents.wav` **does not exist** | partly (gap G4) |
| 18 | **Queue all-busy message** (`all_agent_busy`) | UI row commented out | `settings.media.all_agent_busy` | resolved at `lua:146` but **never played** | **NO** |
| 19 | **Queue position / estimated wait announcements** | queue settings `settings.waiting` | `cc_announce_position`, `cc_announce_interval`, `cc_announce_wait` | stock files `/etc/freeswitch/sounds/mcm/queue/position-*.wav` + digit wavs, `uuid_broadcast` | stock audio only |
| 20 | **Queue callback offer** | queue settings | `cc_callback_*` | stock callie prompts (`ivr-please_return_our_call_at` etc.); custom `mcm/queue/callback-offer.wav` does not exist | stock audio only |
| 21 | **Department / ring group welcome + hold** | `departments/new-department/media.tsx:33-48` | `forward_call_actions.media.{welcome,hold}` | `call_audio_actions(..., extension=None)`, `:5898` (company greetings only, see gap G7) | partly |
| 22 | **Department mailbox greeting** | `media.tsx ~:167-190`, `lib/department-mailbox.ts:111-118` | `forward_call_actions.voicemail.greeting` | department voicemail path | not proven |
| 23 | **Number media** (welcome on/off, hold) | `numbers/set-number-forwarding/media/index.tsx:10-25` | `did_numbers.forward_call_actions.media` | `welcome_greeting_disabled` `:3660-3683` (welcome off also drops the early `answer`) | yes (copy test) |
| 24 | **Campaign welcome / hold / no-agent** | `auto-dialer/add-edit-campaign/greetings/index.tsx:21-35`, `inbound/index.tsx:63-66` | campaign record | `:6454,6474` (`fetch_greeting`), `abandoned_call_actions` `:6113` | yes, per the campaign kits |
| 25 | **Call-recording notice** (stock, or the company's own TTS file) | Company › Policies, "Make the audio" (`company-policies.tsx:1028-1057`, `lib/company-policies-announcement.ts:76-131`) | `company_policies.call_recording.announcement_file` | `company_recording_notice` `:3766-3784`, `company_recording_notice_actions` `:3799-3830` (custom file `:3815`), stock `/etc/freeswitch/sounds/mcm/recording-announcement.wav` `:3852-3857` | yes: 34 stock plays since 2 Oct |
| 26 | **On-demand recording start/stop beeps** | n/a | stock | `/etc/freeswitch/sounds/mcm/recording-on-demand-{start,stop}.wav` | yes |
| 27 | **Bulk TTS voicemail greetings** (Call coverage) | `admin-settings/call-coverage/index.tsx:209-216`, script `lib/voicemail-greeting.ts:34-37` | `users.greetings.voicemail` (flat filename) | person voicemail path | yes |
| 28 | **Meeting waiting-room music** | `meetings/.../waiting-screen/index.tsx:26-41` (first `on_hold_music` row) | n/a | played in the browser, not by FreeSWITCH | yes |
| 29 | **Unknown number** | n/a | stock | `/etc/freeswitch/dialplan/public.xml:5-20` (`ivr-call_cannot_be_completed_as_dialed.wav`, then `UNALLOCATED_NUMBER`) | yes |
| 30 | **Outbound call-failure prompts** | n/a | stock | `/etc/freeswitch/scripts/outbound_call_failure_handler.lua`: **dead code**, nothing references it, and its sound directory does not exist | **NO** |

**695 does NOT have** (do not copy expectations from Dialpad here):

- separate voicemail greetings for **busy**, **unavailable** and **spoken name**. There is one voicemail greeting per person.
- a separate IVR **timeout** prompt (only counts and actions) or a separate IVR **after-hours** prompt (the closed-hours action is used instead).
- per-holiday greetings.
- any TTS or language selection on the switch side.

### Built-in (stock) recordings

These are seeded into every tenant's `ivrfiles` with `is_default=1` by `default-api/seeders/20241112114111-demo-ivr.js`, run per new tenant (`TenantDatabaseService.js:68`). The objects live in the bucket under `default/recording/`.

Files:

- `mcm-default-welcome.mp3` (hidden in the UI)
- `mcm-default-hold-music.mp3`
- `mcm-default-vm-default.mp3`, `mcm-default-vm-after-hours.mp3`, `mcm-default-vm-busy.mp3`, `mcm-default-vm-holiday.mp3`
- named voices `mcm-default-welcome-{jenny-female-us, andrew-male-us, davis-male-gb, victoria-female-gb}.mp3`
- `mcm-default-hold-arabesque.mp3`, `mcm-default-hold-bach-prelude.mp3`
- four legacy `<uuid>.mp3` rows

DB census, counts only, all 84 tenant schemas, 16 Oct:

| Type | Stock rows (`is_default=1`) | Customer rows |
|---|---|---|
| `voicemail` | 672 (8 per tenant) | 11 |
| `welcome_greeting` | 672 (8 per tenant) | 5 |
| `on_hold_music` | 252 (3 per tenant) | 2 |
| `greeting` | none | 106 |
| `prompt` | none | 64 |

- No library rows were created in the last 14 days.
- There are 47 IVR rows platform-wide.
- `company_settings` rows: `greetings` 30, `operational_hours` 31, `company_holidays` 23.

The FE also keeps a hard-coded fallback list of stock uuids (`DEFAULT_RECORDING_UUIDS`, `src/lib/utils.ts:1245-1280`) and a hidden list (`HIDDEN_RECORDING_UUIDS`, `:1295-1317`). A rebuild should rely on an `is_default` flag only.

---

## b) Upload, record, TTS

### Upload (FE `src/pages/greetings/add-greeting/`)

**Accepted:** `AUDIO_FILE_ACCEPT = 'audio/*,.aac,.aif,.aiff,.flac,.m4a,.mp3,.oga,.ogg,.opus,.wav,.weba,.webm'` (`src/lib/utils.ts:443-459`). `isAudioFile` accepts any `audio/*` MIME or one of those extensions (`:461-471`). Drag and drop works. The error text is "Please upload an audio file."

**Limits:** **none client-side** on size or length. On the server, media-api decides the MIME from the **file extension only** (`mime-types`, MA MediaRepository L28-31, L57-76):

- `greeting` and `voicemail` must be `audio/*`.
- `prompt` has **no audio check**.
- **File content is never inspected.**
- There is no per-file size limit, because the browser PUTs straight to a presigned URL.
- Only the plan storage quota applies: `plans.free_storage + companies.extra_storage_space` against bucket usage, otherwise **422 "Storage limit exceeded"** (DA `controllers/Media/MediaController.js:74-118`).

**Server-side duration and size:** not measured. The browser decodes the file with `AudioContext`, sends `duration = ceil(seconds)` and `size` (`add-greeting/index.tsx:222-233`), and the server stores them as given.

**Virus or malware scan:** **none**.

**Upload sequence** (`add-greeting/index.tsx:205-263`):

1. `POST /api/media/upload/url` with `{uuid:<tenant>, type:'greeting', file_name}`. The response is `data.result.{url, file_name}`. The server **renames** the file to `<uuid-v4><ext>`, so the client must keep the returned `file_name`.
2. `PUT <url>` with the raw file. Only HTTP 200 counts as success.
3. `POST /api/tenant/greeting/create` with `{name (sanitised, max 50), filename, size, duration, type, is_default:false}`.

**Every upload goes to the `greeting` folder**, whatever its library type (`add-greeting/index.tsx:198-209`). The switch only looks there (see c).

### Record in the browser

- Library `mic-recorder-to-mp3`, `new MicRecorder({ bitRate: 128 })` (`src/pages/greetings/recorder/index.tsx:11`). The output is **MP3, 128 kbit/s**, at the browser's capture sample rate.
- The file is named `greetingRecording<unix>.mp3` (`record.tsx:35`).
- No maximum duration. Microphone errors go only to the console.

### TTS

- **Provider:** **Microsoft Azure Speech (neural voices)**.
  - DA `helpers/azureTtsHelper.js:38-54` calls `https://<region>.tts.speech.microsoft.com/cognitiveservices/v1`.
  - Output format `audio-16khz-128kbitrate-mono-mp3`, one `<voice>` SSML element, 30 s timeout.
- **Voice catalogue:** main-DB table `azure_tts_voices`: 970 rows, of which **45 are enabled**.
  - The UI offers locales en-US, en-GB, hi-IN, es-ES and ar-SA (`text-to-speech.tsx:21-27`).
  - It prefers en-US-Jenny/Guy and en-GB-Sonia/Ryan (`:82-85`).
- **Routes:**
  - `POST /api/tenant/greeting/voice-list {locale}` lists the voices.
  - `POST /api/tenant/greeting/upload-v2 {text, locale, short_name}` returns **base64 MP3**. The server defaults are `hi-IN` / `hi-IN-AaravNeural` (DA `controllers/Tenant/TenantController.js:996`).
  - The browser previews the MP3 from a blob, then uploads it through the normal 3-step sequence.
- **Text limits:** the UI textarea allows **500** characters (`text-to-speech.tsx:255`), but the server refuses more than **300** (`TenantController.js:1003`). That is gap G9. The UI filters input to the locale's script (`:29-47`).
- **Dead path:** tenant-api `greeting/tts` (Deepgram `aura-asteria-en`, `TA controllers/IvrFilesController.js:127-160`) is not exposed by default-api.
- The FreeSWITCH side has **no TTS**: `mod_flite` and `mod_tts_commandline` are commented out (`FS autoload_configs/modules.conf.xml:64,67`).

### Conversion

**There is none.**

- `which ffmpeg sox lame ffprobe` on the host returns nothing.
- No `ffmpeg-static` or sox package is present in default-api, media-api or tenant-api.
- Files are stored and played **exactly as uploaded**: mp3 at any rate (TTS gives 16 kHz mono, the recorder 128 kbit/s), wav, and in theory ogg/m4a/webm.
- FreeSWITCH plays mp3 through `mod_shout` (`modules.conf.xml:54`) and wav through `mod_sndfile` (`:50`). Live logs show only `.mp3` and `.wav` greetings being played.

Legacy leftovers that are **not** in the greeting path:

- `/etc/freeswitch/functions.lua:149` (`ffmpeg -ar 8000`) and `/opt/transcode.py` (transcription only).
- The stopped Go `fs-configuration-manager` wrote `.fs.wav` copies for IVR menus. 2 menu folders under `/etc/freeswitch/sounds/ivr/<uuid>/` still hold them.

### Preview playback in the UI

- Company file: `${VITE_API_BASE_URL}/api/media/<tenant>/greeting/<file>` (`MEDIA_URL`, `utils.ts:408`; `greeting-select.tsx:110`).
- Stock file: `${VITE_API_BASE_URL}/api/media/default/recording/<file>` (`greeting-select.tsx:109`).
- The UI treats a row as stock when `is_default` is true/1 or its uuid is in `DEFAULT_RECORDING_UUIDS` (`greeting-select.tsx:103-106`).
- The player fetches the URL with `Authorization: Bearer <session token>` (`use-authenticated-media.ts:4-11,26-42`), follows the **302** to a presigned bucket URL, and plays a blob. A failure shows "Unable to load this audio."

---

## c) Storage

**Bucket:** Wasabi (S3 API). Setting NAMES in media-api `.env`: `WASABI_BUCKET`, `WASABI_BUCKET_REGION`, `WASABI_ENDPOINT`, `WASABI_KEYS`, `WASABI_SECRETS`. On 16 Oct the bucket name equals **`mcm-live`**, the bucket listed as possibly shared with Unified (register row C12). Only that equality was checked; no value was printed.

**Keys** (MA MediaRepository L33, 121, 149):

- `<tenant>/<type>/<file>`. For greetings this is always `<tenant>/greeting/<uuid-v4>.<ext>`.
- Stock: `default/recording/<file>`.
- No per-user prefix and no versioning. A new upload is a new object, and an edit only renames the library row.

**Access:**

- media-api answers only loopback peers (MA bundle line 89).
- default-api calls `http://localhost:${MEDIA_PORT}/api/v1/...` (DA `services/MediaApiService.js:84`, 30 s timeout, circuit breaker).
- GETs are answered with a **302** to a presigned URL (3600 s), not proxied (DA `MediaController.js:280`; `.zip` is proxied).
- Uploads use a presigned PUT (3600 s).

**Tenant scoping:**

- `GET /api/media/:uuid/:type/:file` requires `:uuid == session company`, otherwise 403 (DA `MediaController.js:261-270`).
- `POST /api/media/upload/url` forces the session company (`helpers/exposure.js:216-223`).
- `GET /api/media/default/:type/:file` needs only a signed-in user, with **no type or filename validation** (`MediaController.js:345-381`; gap G10).

**How FreeSWITCH reaches files** (the important part):

- The dialplan service calls `queue_media.fetch_greeting` (`queue_media.py:191-247`). It uses **boto3 directly** against the bucket, with credentials read from media-api's `.env` (`:149-185`): 2 s connect, 4 s read, no retry.
- It tries `<tenant>/greeting/<file>` first, then `default/recording/<file>` (`:215-216`).
- It writes `<file>.part` and then renames it into `/etc/freeswitch/sounds/mcm/greetings/<tenant>/<file>` (`:27`, `cache_path :96-102`). That directory is the one host folder mounted into the container.
- A cached file larger than 0 bytes is reused **forever**. Uuid filenames make that safe, because a new upload gets a new name.
- On 16 Oct the cache held 14 tenant directories and 35 files.
- `safe_name()` (`:57-68`) admits only `[A-Za-z0-9._-]`, at most 128 characters, a mandatory dot, and no `..`.
- **No http_cache, no shout:// streaming and no signed URLs reach FreeSWITCH.** `mod_http_cache` is not loaded.
- `GET /api/media/direct/:uuid/:type/:file` (Bearer `PRIVATE_CALL_SECRET`, DA `routers/mediaRoute.js:39-59`) exists, but the dialplan service does not use it. Only the stopped Go `fs-configuration-manager` used it, for IVR menus.

**Deletion** takes two calls from the UI (`greetings-content/index.tsx:232-236`):

1. `DELETE /api/tenant/greeting/delete {uuid}` (the row).
2. `DELETE /api/media/delete {uuid:<tenant>, type, file_name}` (the object; S3 DeleteObject, no soft delete).

Rules (DA `MediaController.js:392-466`): stock rows cannot be deleted, and only an admin or the uploader can delete. A failure of call 2 is only logged, so orphan objects are possible. The cached copy on the switch is **never** removed.

The UI checks IVRs, queues and company greetings for use before deleting (`lib/greeting-in-use.ts`), but **not people or departments** (gap G8).

**Other local audio paths:**

- Voicemail messages: `/opt/call-recordings/storage/voicemail/default/<tenant>/msg_<uuid>.wav` (`functions.lua:333`).
- Call recordings: `/opt/call-recordings/{cdr,storage,tmp}`, uploaded via `/api/media/direct/upload/url`.

---

## d) Assignment, data model, API

### Tables and collections (structure only, from one tenant schema)

```sql
-- per-tenant MySQL: the media library
CREATE TABLE `ivrfiles` (
  `id` int NOT NULL AUTO_INCREMENT,
  `uuid` varchar(36) NOT NULL,
  `user_uuid` varchar(36) DEFAULT NULL,          -- uploader
  `name` varchar(36) DEFAULT NULL,               -- display name
  `filename` varchar(160) DEFAULT NULL,          -- object name in <tenant>/greeting/
  `duration` varchar(50) DEFAULT NULL,           -- client-supplied seconds
  `size` int DEFAULT NULL,                       -- client-supplied bytes
  `is_default` tinyint(1) DEFAULT '1',           -- stock row
  `type` varchar(50) DEFAULT NULL,               -- greeting|prompt|voicemail (+ seeded welcome_greeting|on_hold_music)
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
);

-- per-tenant MySQL: IVR menus
CREATE TABLE `ivrs` (
  `id` int NOT NULL AUTO_INCREMENT, `uuid` varchar(36) NOT NULL, `created_by` varchar(36),
  `name` varchar(30), `greetings` text, `settings` text,          -- settings JSON: media.{welcome,menu,invalid}, operational_hours
  `greeting_short` varchar(40), `invalid_sound` varchar(40), `no_input_sound` varchar(40), `exit_sound` varchar(40),
  `confirm_macro` varchar(20), `confirm_key` varchar(20), `confirm_attempts` varchar(20),
  `inter_digit_timeout` int DEFAULT '0', `max_failures` int, `max_timeouts` int NOT NULL,
  `exec_on_max_failures` varchar(100), `exec_on_max_timeouts` varchar(100), `timeout_limit` int,
  `ivr_option` json,                                              -- [{key,type,value,label,return_to_menu}]
  `generic_keys` text,                                            -- JSON: timeout_action, failure_action
  `language` text, `site` text, `did_number` varchar(15), `extension` varchar(6),
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP, `updated_at` datetime DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
);

-- per-tenant MySQL: one row per settings section ('greetings', 'operational_hours', 'company_policies', ...)
CREATE TABLE `company_settings` (
  `id` int unsigned NOT NULL AUTO_INCREMENT, `section` varchar(64) NOT NULL, `settings` json NOT NULL,
  `version` int unsigned NOT NULL DEFAULT '1', `updated_by` varchar(36), `updated_by_name` varchar(120),
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`), UNIQUE KEY `company_settings_section` (`section`)
);

-- per-tenant MySQL: departments / ring groups (media lives in forward_call_actions JSON)
CREATE TABLE `ring_groups` (
  `id` int unsigned NOT NULL AUTO_INCREMENT, `uuid` varchar(36) NOT NULL, `site` text, `name` varchar(30),
  `created_by` varchar(36), `manager` text, `members` json, `description` text, `caller_id` text,
  `extension` varchar(6), `forward_call_actions` json, `missed_call_sms_settings` text,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP, `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`), UNIQUE KEY `uuid` (`uuid`)
);

-- main MySQL: TTS voice catalogue (admin enables voices)
CREATE TABLE `azure_tts_voices` (
  `id` int unsigned NOT NULL AUTO_INCREMENT, `uuid` char(36) NOT NULL, `name` varchar(255) NOT NULL,
  `display_name` varchar(255) NOT NULL, `local_name` varchar(255) NOT NULL, `short_name` varchar(255) NOT NULL,
  `gender` varchar(32) NOT NULL, `locale` varchar(32) NOT NULL, `locale_name` varchar(255) NOT NULL,
  `sample_rate_hertz` int unsigned NOT NULL, `voice_type` varchar(64) NOT NULL, `status` varchar(64) NOT NULL,
  `voice_tag_model_series` json NOT NULL, `voice_tag_source` json NOT NULL, `enabled` tinyint NOT NULL DEFAULT '0',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`), UNIQUE KEY `uuid` (`uuid`), UNIQUE KEY `short_name` (`short_name`)
);
```

(Charset and collation clauses are trimmed. Migration: `default-api/migrations/tenant/20241206080341-create-ivr-file-table.js`. The Sequelize model `TA/models/GreetingModel.js:61` claims `filename` is 30 characters, but the database column is 160.)

**Elsewhere:**

| Store | Location | Greeting-related fields |
|---|---|---|
| Person record | `users.greetings` JSON (DA `models/User.js:55-75,165-178`) | default keys `welcome, voicemail, ring_tone, hold` |
| Queues | Mongo collection `queues` (DA `models/QueueModel.js:75-87`) | `settings.media.<slot>`, `settings.operational_hours`, `settings.waiting`, `moh_sound` (default `$${hold_music}`) |
| Numbers | `did_numbers.forward_call_actions` | `.media` and `.call_handling` |
| Company defaults | user_template row "Company Default" (`TA/helpers/companySettingsSections.js:28`) | `greetings` section |

### The assignment block (the one shape to copy)

```json
{ "enabled": true,
  "value": "<uuid>.mp3",            // or {"label": "...", "value": "<uuid>.mp3"} - the switch accepts both (FX dialplan_service.py:3617-3636)
  "label": "Front desk welcome",
  "uuid": "<library row uuid>",     // FE only, for preview; queues must NOT send it (schema rejects it)
  "is_default": false,              // FE only, picks the /default/recording/ preview URL
  "locked": true                    // company slot only: person cannot override (FX :3639-3683)
}
```

Slot keys used by each record:

| Record | Slot keys |
|---|---|
| Company / person | `welcome_greeting`, `on_hold_music`, `ring_tone`, `voicemail` (voicemail aliases `voicemail_greeting`, `vm`: `GREETING_SLOT_KEYS :3612`) |
| IVR | `settings.media.{welcome,menu,invalid}` |
| Queue | `settings.media.{welcome,hold,waiting,ring_tone,no_agent_available,all_agent_busy,delay}` (`delay` also carries `interval_seconds`) |
| Department | `forward_call_actions.media.{welcome,hold}` |
| Number | `forward_call_actions.media.{welcome,hold,voicemail}` |
| Closed-hours action | `{enabled,type:'MESSAGE',value:<file>,value_label}` |

Personal greetings are written under **both** long and legacy short keys (`welcome_greeting`+`welcome`, `on_hold_music`+`hold`), by FE `lib/personal-greetings-payload.ts:63-68,130-152`. The switch reads only the long keys (see f, item F5).

### API routes

All routes below are on default-api. Auth is `AuthMiddleware`: a session JWT, from which the company comes. No `/greeting/*` route has a `RequirePermission` check (gap G11). default-api forwards to tenant-api with the headers `x-db-name`, `x-user-uuid`, `x-user-company_uuid`, `x-user-role` (TA `routers/api.js:70-75`).

| Method + path | DA router line | Request | Response used |
|---|---|---|---|
| POST `/api/media/upload/url` | `routers/mediaRoute.js:17` | `{uuid, type, file_name}` | `{success, data:{message, result:{url, file_name, get_bucket_size, storage:{plan_free_storage_gb, extra_storage_gb, total_allowed_gb, total_used_gb}}}}`; 403 for another company; 422 over quota |
| GET `/api/media/default/:type/:file_name` | `mediaRoute.js:24` | n/a | 302 to presigned URL |
| GET `/api/media/:uuid/:type/:file_name` | `mediaRoute.js:28` | n/a | 302; 403 when not your company; `type=recording` also needs `reports.action.call_recording_listen` |
| GET `/api/media/direct/:uuid/:type/:file_name` | `mediaRoute.js:59` | Bearer `PRIVATE_CALL_SECRET` (fax and video_recording are public) | bytes |
| DELETE `/api/media/delete` | `mediaRoute.js:60` | `{uuid, type, file_name}` | n/a |
| POST `/api/tenant/greeting/create` | `routers/tenantRoute.js:46` | `{name, filename, size, duration, type, is_default:false}` | `data.message` |
| POST `/api/tenant/greeting/update` | `tenantRoute.js:47` | `{greeting_uuid, name}` (name only) | n/a |
| POST `/api/tenant/greeting/list` | `tenantRoute.js:48` | `{page, limit<=200, search, type:'all'\|..., sort}` | `data.result.rows[] {uuid,name,filename,type,size,duration,is_default,created_at}` |
| POST `/api/tenant/greeting/voice-list` | `tenantRoute.js:49` | `{locale}` | voices |
| POST `/api/tenant/greeting/upload-v2` | `tenantRoute.js:50` | `{text<=300, locale, short_name}` | base64 mp3 |
| POST `/api/tenant/greeting/voice-upload-base64` | `tenantRoute.js:51` | base64 audio (5 MB body cap, `app.js:114,132,179`) | n/a (gap G12) |
| DELETE `/api/tenant/greeting/delete` | `tenantRoute.js:52` | `{uuid}` | n/a |
| POST `/api/tenant/ivr/upsert` | (tenant router) | IVR record; `settings` is a JSON **string** | n/a |
| POST `/api/call-queue/save` | `routers/callQueueRoute.js:27` | queue with `settings.media` | n/a |
| POST `/api/tenant/user/company-settings/save` | n/a | `{section:'greetings', settings:{...}}` | n/a |
| POST `/api/update-user-setting` | n/a | column `greetings` | n/a |
| POST `/api/tenant/department/upsert` | n/a | `forward_call_actions.media` | n/a |

---

## e) Dialplan: how each call path picks and plays audio

**Plumbing:**

- FreeSWITCH `mod_xml_curl` (`FS autoload_configs/xml_curl.conf.xml`) has three bindings:
  - dialplan → `http://localhost:9000/v1/dialplan`: the dialplan service, pm2 app `fs-xml-api`, Python stdlib `HTTPServer` with `DialplanHandler`, `dialplan_service.py:6569`
  - directory → `:9001`
  - configuration → `:9002`: the callcenter-config-shim, which forwards everything except `callcenter.conf` to `:9012`
- The handler reads a form POST. It uses `Caller-Context`, `Caller-Destination-Number`/`Hunt-Destination-Number`, `Caller-Caller-ID-Number`, the domain from `variable_sip_h_X-Domain` → `variable_domain_name` …, plus `variable_company_uuid` and `variable_sip_h_X-DID`.
- It answers `text/xml` built by `build_internal_xml` (`:828`), or `<result status="not found"/>` (`NOT_FOUND_TPL :57`).
- Context `public` → `lookup_did` (`:235`) → `build_inbound_dialplan` (`:5445`). Transfers into the contexts in `TRANSFER_CONTEXTS` (`:4601`) re-enter through `build_transfer_dialplan` (`:4695`).

### Order of decisions on an inbound call (`build_inbound_dialplan`)

1. Blocked caller and geographic routing.
2. **Hours** (`:5545-5630`): `business_hours_state` (`:2204`) answers open, closed or **unknown**. Unknown is treated as open.
   - Holidays come first: an exact date or a yearly month-day, optionally with reduced hours.
   - Then `24_hours`, or `weekly` with day `open`/`periods`/`start`-`end`, in the timezone `settings.regional.timezone.value`.
   - Sources: number hours (`condition.operational_hours`, `:2405`), otherwise the effective company/site/user hours (`:2372`).
   - When closed: `closed_hour_action_route` (`:2420`), else `call_handling.closed_hours`, else an EXTENSION route becomes VOICEMAIL.
   - Transfers skip hours.
3. Queue's own hours (`queue_closed_route`, `queue_media.py:672`) and IVR's own hours (`ivr_operational_hours :2446`, applied at `:5696-5720`).
4. Dispatch on `route_type`:

| Route | Code (FX) | Actions emitted (in order) | Missing file |
|---|---|---|---|
| EXTENSION | `:5798-5816` (`call_audio_actions` at `:5809`) | `set ringback=`, `set transfer_ringback=`, `set instant_ringback=true` (ring_tone); `set hold_music=<path>`; `answer` + `playback <welcome>` last; then bridge | the slot is skipped and logged "greeting could not be fetched, skipped"; the call rings normally |
| DEPARTMENT | `:5817-5904` (`:5898`, extension=None, so company slots only) | same as EXTENSION | same |
| VOICEMAIL | `:5905-5927` | `set vm_target_extension`, `answer`, `playback <greeting>` (person › company › stock `mcm-default-vm-default.mp3`, `:2946-2989`), `set vm_max_seconds` (`:3739-3764`, 1-15 min policy), `lua save-voicemail.lua` → beep `tone_stream://L=1;%(1000, 0, 640)` (`functions.lua:331`), record | stock prompt; if even that fails, beep only |
| IVR | `:5928-5940` | `answer`, recording notice, `ivr <ivr-uuid>` | **menu config cannot be loaded today** (G1) |
| QUEUE | `:5942-5990` | sets, `answer`, `set cc_*` media vars (`queue_media.py:32-43`), `playback <welcome>`, recording, `lua callcenter-queue.lua` | no var is set, and the Lua uses stock `ivr-to_wait_stay_on_the_line.wav` (`lua:143`) |
| GREETING / MESSAGE (also closed-hours MESSAGE) | `:6037-6052` | `answer`, `playback <path>`, `hangup NORMAL_CLEARING` | answer then hang up (logged "ending the call") |
| Unknown DID | `public.xml:5-20` | `answer`, `sleep 500`, `playback ivr-call_cannot_be_completed_as_dialed.wav`, `hangup UNALLOCATED_NUMBER` | n/a |

**Queue script behaviour** (`callcenter-queue.lua`):

- `mod_callcenter` is loaded but gets an empty queue list from the shim. Queueing is custom.
- `resolve_media_file` (`:123-141`): a bare name gets `.wav` appended and is looked up under `.../callie/ivr/8000/`; an absolute path or a URL is used as given.
- The waiting message is mixed in with `uuid_displace` as `file_string://silence_stream://500!<file>!silence_stream://500` (`:877-905`).
- Repeat, position and wait announcements use `uuid_displace stop` + `uuid_broadcast ... playback::<file> aleg`.
- On timeout it plays `cc_no_agent_available_media`, else `vm-no_agents.wav` (`:1908`). That file is missing (G4).
- Queue exits (`take_queue_exit :1769-1815`): voicemail, extension or IVR.

**Default system prompts and language:**

- `FS vars.xml`: `sounds_dir=/etc/freeswitch/sounds`, `sound_prefix=$${sounds_dir}/en/us/callie`, `hold_music=local_stream://moh`.
- `local_stream.conf.xml` maps `default` and `moh/8000` to `/etc/freeswitch/sounds/music/8000` (4 tracks, shuffle). There are also 16/32/48 kHz folders.
- **One language only:** `en/us/callie` at 8 kHz (`ivr/8000` 315 files, `voicemail/8000` 96 files).
- `/etc/freeswitch/lang/en/en.xml` names `tts-engine cepstral`, which is not loaded.
- There is no per-tenant, IVR or queue language. The `ivrs.language` column is not read by the switch.
- Numbers are spoken by chaining `digits/8000/N.wav`.
- 695-made stock prompts live in `/etc/freeswitch/sounds/mcm/` (`recording-announcement.wav`, `recording-on-demand-{start,stop}.wav`, `queue/position-*.wav`, `queue/mcm-*.wav`).

---

## f) What was broken and what fixed it

These are listed so other apps can check their own builds for the same faults. Dates are 2026.

| # | Fault | Cause | Fix (where) | Status |
|---|---|---|---|---|
| F1 | **Built-in recordings could not be previewed.** Victoria/Davis/Andrew/Jenny, hold music and stock voicemail all said "Unable to load this audio" in Company Rules › Greetings and every greeting picker. | In DA `routers/mediaRoute.js`, `GET /:uuid/:type/:file_name` was registered **before** `GET /default/:type/:file_name`. So `/api/media/default/recording/<file>` matched with `uuid="default"`, and the company-ownership check (added in the round-3 security work on 2 Oct) answered **403** "That file does not belong to your company." Calls were not affected, because the switch reads the bucket directly. | Kit `server/services-104/apply-builtin-audio-fix.sh` (untracked in `/home/695-web`, 69 lines). It moves the `/default/...` route above `/:uuid/...` (marker `MCM_BUILTIN_AUDIO_ROUTE_V1`, live `mediaRoute.js:20-24`) and restarts default-api. Backup `mediaRoute.js.bak-builtin-audio-20261016`, `--rollback` supported. | **LIVE since 16 Oct 05:40:33 UTC** (file mtime 05:40:32; pm2 default-api restart 05:40:33). nginx `access.log`: 6× **403** at 05:20, then 12× **302** from 06:14 (section g). |
| F2 | **Company greetings never played.** Company › Greetings stored four slots that no call read. Of the personal slots, only voicemail was read. | The dialplan had no reader for them. | Live dialplan change of 9 Sep (backup `dialplan_service.py.bak-company-greetings-20260909-181909`): `company_db_name`, `company_greetings`, `greeting_file_for` (person › company, `locked` wins) and `call_audio_actions` (`dialplan_service.py:3592-3736`); also `voicemail_limit_actions`. | live; covered by the copy test (g) |
| F3 | **A person with no voicemail greeting gave the caller a bare beep.** | No stock fallback. | `STOCK_VOICEMAIL_GREETING = "mcm-default-vm-default.mp3"` and `stock_voicemail_greeting_actions` (`:2946-2962`), 5 Sep, with the `default/recording/` fallback in `fetch_greeting` (`queue_media.py:215-216`). | live: 45 stock plays since 2 Oct |
| F4 | **IVR "Add a recording" had no visible Upload button**, and IVR pickers hid most library files. | The nested drawer sat 64 px off-screen, and the pickers filtered by type. | FE commit **199495578** / **d744ef08e** "IVR: show the Upload button in Add a recording, list all recordings" (21 Sep; `add-edit-ivr/media/index.tsx`, `src/layout/mobile-layout.css`), merged by `cf75c3c2a` / `8824d1637`. | in staging |
| F5 | **Personal welcome and hold saved under names the switch ignored** (`welcome`, `hold` instead of `welcome_greeting`, `on_hold_music`). | Key names differed between screens. | FE `lib/personal-greetings-payload.ts:63-68,130-152` now writes both names (in source imported 1 Oct, `261f9ebe3`). The admin person editor writes only the long names. | in staging. **Check your own key names.** |
| F6 | **Queue greetings did nothing**: ring tone used the waiting message, the repeat message was never played, and "Ring all" never rang all. | The queue script read variables nothing set. | `queue_media.py` rounds, 1-25 Sep (backups `queue_media.py.bak-before-{strategy,cap,repeat}`, `-position-`, `-defaultkey-`, `-waitannounce-`, `-callbacks-`). It maps `settings.media` to `cc_*` variables and sends the strategy, wrap-up, cap, announcements and callback. | live |
| F7 | **Holidays never closed the line.** | The code read `value` (the action's extension) as the date. | `_holiday_dates` reads `from` and `to` (`dialplan_service.py:2131-2145`); backups `.bak-holidayfix-20260901`, `.bak-holidayorder-20260901` (holiday beats weekly and 24 h). | live; covered by the copy test |
| F8 | **Number welcome switched off still answered the caller before ringing**, so the caller was billed early. | The welcome carried its own `answer`. | `welcome_greeting_disabled` (`:3660-3683`) drops the welcome and its `answer`. | live; covered by the copy test |
| F9 | **mod_callcenter would not load** ("Open of callcenter.conf failed"). | The upstream config service answered 400. | `/opt/callcenter-config-shim/callcenter_config_shim.py` answers `callcenter.conf` itself and passes all else to `:9012`. | live, but see G1 |
| (open) | **IVR entirely non-functional** (audit CA-Q36/37, 29 Sep) | see G1 | **not fixed** | open |

To check another app for F1: request a stock file through the same API path a company file uses, signed in as a normal tenant user, and look for 403. Then check the order your router registers the routes in. In general, specific routes must be registered before parameter routes.

---

## g) Proof

### Real playbacks, FreeSWITCH log in the container

Source: `/var/log/freeswitch/freeswitch.log`, covering 26 Sep to 16 Oct with no rotation. These are `EXECUTE` lines dated 2 Oct to 16 Oct (14 days), with paths redacted:

| Played | Count |
|---|---|
| `/etc/freeswitch/sounds/mcm/greetings/<tenant>/mcm-default-vm-default.mp3` (stock voicemail greeting) | 45 |
| `/etc/freeswitch/sounds/mcm/greetings/<tenant>/<uuid>.mp3` (customer upload) | 7 |
| `.../mcm-default-welcome-victoria-female-gb.mp3` (stock welcome voice) | 3 |
| `.../mcm-default-welcome-male-gb.mp3` | 1 |
| `local_stream://moh` (stock hold) | 47 |
| `set hold_music=` customer `<uuid>.mp3` / `mcm-default-hold-bach-prelude.mp3` (whole log) | 2 / 4 |
| `set ringback=%(2000,4000,440,480)` (internal stock ringback, whole log) | 45 |
| `/etc/freeswitch/sounds/mcm/recording-announcement.wav` | 34 |
| `recording-on-demand-start.wav` / `-stop.wav` | 13 / 3 |
| callie digits plus `ivr-im_sorry` / `ivr-please_return_our_call_at` / `ivr-thank_you` (campaign abandoned-call message) | 230 / 24 / 23 / 23 |
| `ivr(<uuid>)` (IVR menu) | 2 in the 14 days (4 in the whole log), **every one followed by `[ERR] mod_dptools.c:2201 Open of ivr.conf failed` and a hang-up** (1, 2 and 5 Oct) |

Greeting, hold and IVR plays per day: 2 Oct 25, 3 Oct 5, 5 Oct 19, 6 Oct 8, 7 Oct 3, 8 Oct 4, 9 Oct 23, 10 Oct 5, 12 Oct 1, 13 Oct 1, 14 Oct 8, 15 Oct 3.

**Missing-file errors** in the same window:

- `/usr/share/freeswitch/sounds/en/us/callie/voicemail/vm-goodbye.wav`: 18 times, once after every voicemail (G5).
- `/etc/freeswitch/sounds/en/us/callie/vm-no_agents.wav`: 2 times (G4).

### Dialplan service decisions

From `/root/.pm2/logs/fs-xml-api-out.log*`, 4 to 16 Oct:

- 68 "person rule applied" (voicemail greeting 6, busy or no answer 27, ring time 27, do not disturb 8)
- 51 "stock voicemail greeting"
- 9 "greeting applied": company `on_hold_music` 4, `welcome_greeting` 3, `ring_tone` 2
- 8 "cached queue greeting" (first fetch from the bucket into the switch cache)
- 0 "greeting could not be fetched"

### Preview fix (F1)

From nginx `/var/log/nginx/access.log`, 16 Oct, counting `/api/media/default/recording/*` requests:

| Time (UTC) | Status | Count | Note |
|---|---|---|---|
| 05:20:47-05:20:57 | **403** | 6 | before the fix |
| 05:28 | 401 | 1 | session expired |
| 06:14-06:17 | **302** | 12 | after the fix; files: Victoria, Davis, Andrew, Jenny welcomes, Arabesque, after-hours and holiday voicemail, 3 legacy stock rows |

### Copy test (synthetic data, nothing live touched)

The test script is committed next to this file as `docs/greetings-spec/greetings_copy_test.py`. Method:

1. The live `*.py` modules of `/opt/fs-xml-api-1.2.5` (tests excluded) were copied to a scratch folder.
2. `dialplan_service` was imported **from the copy**. The script asserts this.
3. **All networking was disabled** (`socket.connect` raises), so there was no DB, Mongo, ESL or bucket access.
4. DB lookups were stubbed with a synthetic company, person, queue and number.
5. `fetch_greeting` was faked for the dialplan checks. The real `fetch_greeting` was then run against a fake S3 client, with its cache directory moved to scratch.

Command:

```
python3 -I greetings_copy_test.py <copy-dir> <empty-cache-dir>
```

Result: **23/23 PASS**. Checks:

- Company welcome → `answer` + `playback`, emitted after the sets; hold → `set hold_music`; ring tone switched off → no ringback.
- Number welcome off → no early `answer`. Missing welcome file → slot skipped, no empty playback.
- Voicemail: person beats company; a company `locked` slot beats the person; nothing set → stock `mcm-default-vm-default.mp3`.
- Queue: `cc_hold_music`, `cc_repeat_media` and welcome `playback` are emitted; `../etc/passwd` as a filename is refused.
- Full XML from the copy's real `build_inbound_dialplan`:
  - a number routed to a GREETING → `answer, playback, hangup NORMAL_CLEARING`
  - a number closed all week with an after-hours MESSAGE → playback and no bridge
  - a holiday today on a 24-hour schedule → closed → MESSAGE playback
  - an IVR route → `answer` + `ivr <uuid>`
- Real `fetch_greeting`: the company file comes from `<tenant>/greeting/<file>`; a stock file falls back to `default/recording/<file>`; the second call is served from the disk cache; a file stored only under `<tenant>/voicemail/` is **not found** (this proves G3); no `.part` file is left behind.

**Not tested:**

- A live call. Not allowed tonight.
- The IVR menu's own audio. `ivr.conf` cannot be served, and the Go service that rendered it is not running.
- Real bucket reads. Done only through the fake client.
- The browser upload, record and TTS flow end to end.
- Department mailbox greetings.
- Whether `ogg`/`m4a`/`webm` uploads play on the switch. They would need `mod_shout`/`mod_sndfile` support, and media-api labels them `image/jpeg` on `/direct/`.

---

## h) Configuration (names only) and storage separation

| Where | Setting NAMES |
|---|---|
| media-api `.env` | `WASABI_BUCKET`, `WASABI_BUCKET_REGION`, `WASABI_ENDPOINT`, `WASABI_KEYS`, `WASABI_SECRETS`, `PORT`, `NODE_ENV`, `API_NAME` |
| default-api `.env` | `MEDIA_PORT`, `PRIVATE_CALL_SECRET`, `AZURE_GLOBAL_SPEECH_KEY`, `AZURE_GLOBAL_SPEECH_REGION`, `DB_HOST`/`DB_USER`/`DB_PASSWORD`/`DB_NAME`/`DB_PORT`, `DB_CONNECTION_STR`, `DB_NAME_MONGO` |
| tenant-api `.env` | `MEDIA_PORT`, `TEXT_TO_SPEECH_KEY` (Deepgram, unused), `PRIVATE_CALL_SECRET` |
| fs-xml-api `fs-xml-api.env` | `MYSQL_DSN`, `MONGODB_URI`, `HTTP_LISTEN_ADDR`, `BASE_DOMAIN`, `DATABASE_PREFIX`, `SERVER_IP`, `LOG_LEVEL` |
| fs-xml-api `.env` (queue_media) | `MONGODB_URI`, `MONGODB_DATABASE` |
| callcenter-config-shim | `SHIM_LISTEN_ADDR`, `SHIM_UPSTREAM`, `SHIM_UPSTREAM_TIMEOUT` |
| fs-configuration-manager (stopped) | `MONGODB_URI`, `MYSQL_DSN`, `HTTP_LISTEN_ADDR`, `HTTP_MEDIA_ADDR`, `TEMPLATES_DIRECTORY`, `NATS_URL`, `BASE_DOMAIN`, `PRIVATE_CALL_SECRET` |
| esl-manager | `MEDIA_URL`, `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION`, `DEEPGRAM_API_KEY` |
| portal build | `VITE_API_BASE_URL` |

**Where 695's audio lives:**

- Bucket objects `<tenant>/greeting/*` and `default/recording/*` in the Wasabi bucket named by `WASABI_BUCKET`, which equals **`mcm-live`** on 16 Oct.
- A switch-side cache at `/etc/freeswitch/sounds/mcm/greetings/<tenant>/`.
- Stock FreeSWITCH sounds at `/etc/freeswitch/sounds/{en,music,mcm,ivr}`.

**Shared with another app?**

- `docs/SHARED-CONFIG-REGISTER.md` row **C12** lists Wasabi bucket `mcm-live` as possibly shared with **Unified** (to be confirmed).
- Row **C7** lists **Azure Speech** keys as the same as the MCM/Unified organisation's.
- This check did not prove whether Unified writes to the same bucket. It is treated as **shared until proven otherwise**.

**Rule for Unified and Acepeak:**

- Use **your own bucket and keys**. Do not read `mcm-live`, and do not copy objects out of it at runtime.
- Use your own TTS account.
- Ship your own copy of the stock recordings: get the source audio from your own product team, or take a one-off, owner-approved copy.
- Run your own media service.
- Never call 695's `/api/media/*`, `/direct/*` or the dialplan service.
- Nothing in this spec needs a runtime link to 695.

---

## i) Known gaps (695 today)

| # | Gap | Evidence | Effect |
|---|---|---|---|
| **G1** | **IVR menus do not work at all.** `ivr <uuid>` needs `ivr.conf`. The shim forwards it to `:9012`, where nothing listens, because the Go `fs-configuration-manager` is not running (not in pm2, no systemd unit). The shim answers "not found". | FS log `Open of ivr.conf failed` on 1, 2 and 5 Oct; shim log "upstream unreachable" 138 times from 5 to 12 Oct; `ss` shows no `:9012` listener | every IVR number, a queue exit to IVR and an after-ring IVR hang up. IVR prompts, IVR welcome and invalid sounds and IVR announcement keys are never heard. |
| G2 | The IVR template (`/opt/fs-configuration-manager/templates/ivr.conf.xml:7-9`) uses the **menu** file for both greet-long and greet-short, ignores the IVR welcome slot, and hard-codes `exit-sound=voicemail/vm-goodbye.wav`. Its fetch path `/direct/<tenant>/greeting/<file>` has no `default/recording/` fallback. | template; binary strings | stock prompts on IVRs would 404 even if the service ran |
| G3 | **Folder mismatch**: the switch reads only `<tenant>/greeting/` and `default/recording/`. A file uploaded with media type `voicemail` or `prompt` (any direct API caller) is stored in another folder and never found. Delete passes the row type, so the object can be left in `greeting/`. | `queue_media.py:215-216`; copy test | silent fallback to stock |
| G4 | Queue no-agent default `vm-no_agents.wav` does not exist; the `all_agent_busy` message is never played; custom `mcm/queue/callback-offer.wav` does not exist. | `lua:1908,146`; FS log | silence before the queue exits |
| G5 | Voicemail "goodbye" never plays: `scripts/config.lua:10` points at `/usr/share/freeswitch/sounds/...`, which is empty in the container. | FS log, 18 times | the caller hears nothing after recording |
| G6 | No conversion or normalisation, and no content check. The format is decided by the extension; no server-side size or duration validation; no virus scan. ogg/m4a/webm uploads are accepted but may not play, and media-api labels them `image/jpeg`. | MA MediaRepository; no ffmpeg on host | broken or odd audio reaches calls |
| G7 | A department's own `media.welcome/hold` blocks are only used to switch the welcome off. `call_audio_actions(..., None)` plays **company** greetings, not the department's files. Department pickers drop `uuid` and `is_default`, so stock previews fail. | `dialplan_service.py:5898`; FE `new-department/media.tsx:106-109` | the department greeting is ignored |
| G8 | The pre-delete in-use check skips people and departments. Dangling references are possible, and the call then falls back silently. | FE `greetings-content:204-210` | silent fallback |
| G9 | TTS limit: UI 500 characters, server 300. | FE `text-to-speech.tsx:255`, DA `TenantController.js:1003` | an error after typing |
| G10 | `/api/media/default/:type/:file` accepts any type or filename under `default/` for any signed-in user. | DA `MediaController.js:345-381` | over-broad read |
| G11 | No permission check on any `/api/tenant/greeting/*` route; any signed-in user of the company can create, rename, delete (subject to the uploader rule) or run TTS. | DA `tenantRoute.js:46-52` | role bypass |
| G12 | `voice-upload-base64` PUTs straight to media-api: it skips the quota check and the path-company check. `createGreeting` swallows DB errors yet answers 200. | DA `TenantController.js:~1032`; TA `IvrFilesRepository.js:39-44` | quota bypass; phantom success |
| G13 | Queue UI: the "After hour" row reuses the `waiting` key; the `no_agent_available` and `all_agent_busy` rows are commented out; queues cannot store `uuid`/`is_default`, so stock previews rely on the hard-coded uuid list. | FE `add-edit-call-queue/greetings/index.tsx:56-74`, `index.tsx:411-431` | wrong slot saved |
| G14 | Library `type` differs by screen (`welcome_greeting` from Company Rules vs `greeting` from the uploader). `createGreeting` coerces to `greeting\|prompt\|voicemail` (`TA helpers/mediaOwnership.js:32-47`). | FE `lib/greeting-slots.ts:38-73` | filtering gaps |
| G15 | One language (en-US callie, 8 kHz). No switch-side TTS. The `ivrs.language` column is unused. No busy, unavailable or name voicemail greetings. No per-holiday greeting. | FS sounds; `vars.xml` | product gap |
| G16 | Dead code: `outbound_call_failure_handler.lua` (its sound folder is missing too), tenant-api Deepgram TTS, legacy `functions.lua` ffmpeg path. Unused FE assets `src/assets/audio/*-General-Audio.wav`. | as listed | confusion |
| G17 | The "Given to everyone" company flag is saved but nothing copies it to people; only "Locked" works. Labelled "soon" in the UI. | FE `cra-greetings.tsx:319-335` | n/a |
| G18 | The switch cache is never pruned, and deleted files stay playable from it. | `queue_media.py:201` | stale audio after a delete |

---

## How to rebuild on another stack (checklist)

1. **Own storage.** Create your own bucket or volume. Use keys `<tenant>/greetings/<uuid>.<ext>` for customer files and `system/<file>` for stock files. Never point at `mcm-live`.
2. **Library table**, one per tenant or tenant-scoped, with these fields:
   - `uuid`, `tenant`, `uploader`, `name`, `filename`, `type` (one enum for everything), `is_system`
   - `duration_ms` and `size_bytes`, **measured by the server**
   - `format`, `sample_rate`, `created_at`
3. **Upload flow:** ask for a presigned PUT, the client uploads, the server confirms. The **server renames** the object to a uuid. Check the quota before handing out the URL.
4. **Validate and convert on the server** (this is what 695 lacks):
   - Sniff the content, not the extension.
   - Cap size (for example 10 MB) and length (for example 10 min).
   - Scan for malware if you accept files.
   - Transcode once to the switch's native format, for example `ffmpeg -i in -ac 1 -ar 8000 -c:a pcm_s16le out.wav`, or 16 kHz if you use wideband. Keep the original next to it.
5. **Record in the browser** (MP3 or webm/opus), then put it through the same server conversion.
6. **TTS** through **your own** provider account. Store the voice catalogue in a table with an `enabled` flag, and use **one text limit** in UI and API. Save the result as a normal library file.
7. **One assignment shape** everywhere: `{enabled, file_uuid, locked?}`. Prefer the file uuid over the filename. Use **one name per slot** across all screens:
   - company and person: `welcome`, `hold_music`, `ringback`, `voicemail`
   - IVR: `menu`, `invalid`, `timeout`, `exit`
   - queue: `welcome`, `hold`, `waiting`, `periodic` (+ interval), `no_agent`, `all_busy`
   - hours: `closed`, `holiday`
8. **Resolution rule** at call time: person › company unless the company slot is locked, then the system default. Skip the slot when the file is missing; never play silence or a missing file.
9. **Switch access:** pre-fetch or sync files to a path the switch can read, or use your switch's HTTP cache with **short-lived signed URLs from your own media service**. Write atomically (temp file + rename). Invalidate on delete.
10. **Hours:** holiday first, then the weekly timetable in the tenant's timezone. When unsure, treat it as open. The closed action can be "play announcement then hang up", voicemail or a transfer.
11. **IVR:** render menu config from your own service. If you run FreeSWITCH, serve `ivr.conf` yourself and supervise that service; 695's IVR failed because nobody supervised it. Use the system fallback for stock prompts.
12. **Queue audio:** welcome as playback before queueing; hold, waiting, periodic and no-agent as variables your queue engine reads; and ship every default file you reference (695 references two that do not exist).
13. **Routes and auth:** register `/media/system/...` **before** `/media/:tenant/...` (695 fault F1). Check tenant ownership on every read. Require a permission for greeting writes. Audit-log deletes.
14. **Delete:** block or warn when a file is referenced by any person, department, IVR, queue, number or campaign. Delete the row and the object together, and evict the switch cache.
15. **Tests:** unit-test the resolution rules and hours with synthetic data, as in `docs/greetings-spec/greetings_copy_test.py`. Check that a stock-file preview returns 2xx or 302 for a plain tenant user. Make a live test call per slot before release.
