# IVR menus: why they are dead on 695, and the fix

Status, 16 Oct 2026: **kit ready and tested on copies only. Nothing installed.**
Kit: `server/services-104/apply-ivr-config-service.sh` with the folder
`server/services-104/ivr-config-service/`. Change class T2. It goes in through a
change window.

This page is written so that Unified (96) and Acepeak (157) can review the design
and build the same thing in their own code. Nothing here connects one platform to
another.

---

## 1. What is broken

Every call that should reach an IVR menu is hung up as soon as it gets there. That
includes:

- the 3 phone numbers that route straight to a menu,
- the internal extension of each of the 47 menus,
- a queue exit, an after-ring rule or a menu key that sends the call to another menu.

The FreeSWITCH log shows the same thing every time (1, 2 and 5 Oct; there is no
other IVR traffic in the log):

```
EXECUTE [depth=0] loopback/13159616248-b ivr(<menu-uuid>)
[ERR] mod_dptools.c:2201 Open of ivr.conf failed
[NOTICE] ... has executed the last dialplan instruction, hanging up.
```

## 2. Root cause

```
FreeSWITCH (docker mcm-freeswitch, host network)
  ivr <menu-uuid>
    -> switch_xml_open_cfg("ivr.conf", params: Menu-Name, channel variables)
    -> mod_xml_curl, binding "configuration"  http://localhost:9002/v1/configuration
         -> callcenter-config-shim (pm2)       answers callcenter.conf itself,
                                               forwards everything else to
         -> http://localhost:9012              fs-configuration-manager: NOTHING LISTENS
         <- shim: "upstream unreachable, answering not found"
    <- not found, and there is no local ivr.conf  ->  "Open of ivr.conf failed"
```

**The service that renders `ivr.conf`, `fs-configuration-manager`, has never run
on this host.** Evidence:

| Check | Result |
|---|---|
| `pm2 jlist`, `~/.pm2/dump.pm2` (saved 3 Oct) | no entry for it, never; no `~/.pm2/logs/*configuration*` file |
| systemd | no unit (`systemctl list-unit-files`, `/etc/systemd/system`) |
| `ss -ltnp` | nothing on `:9012` |
| shim log since its first line (26 Sep 15:31, the start of every log on this host) | `"upstream": "http://localhost:9012"` at start, then 141 + 132 + 6 "upstream unreachable" lines, every one for `/v1/configuration` |
| `/opt/fs-configuration-manager` | binary (3 Sep), `.env` (edited 26 Sep), templates (27 Jul): installed, never started |
| `/etc/freeswitch/sounds/ivr/` | 2 tenant folders of converted prompts dated **3 and 5 Sep**, older than this host: copied in with `/etc/freeswitch` from the sister host, where the service last ran |

The host was assembled from the sister host's files. The shim was started under
pm2, but the service behind it was not. Nobody noticed, because the shim turns
the failure into a quiet "not found", and because the service has no health
check. The 29 Sep audit (CA-Q36/37) and a runbook for 96 found the same gap on
the sister host. The 695 greetings spec lists it as gap G1.

Two more facts matter here:

- **The binary does not read its own `.env`.** It uses viper `BindEnv` only:
  operating-system environment, no dotenv loader. Started bare, it would listen on
  `localhost:9000`, which is the dialplan service's port, with no database. The
  `.env` also cannot be `source`d by a shell, because the MySQL DSN contains
  `tcp(...)`.
- **The binary that is installed would not have been safe to start as it is**
  (see section 4). It answers sections it does not own with an empty 200. It
  answers any miss with an HTTP 400. It never renders the Welcome prompt. It
  needs an `ffmpeg` that is not on the host or in the container.

## 3. What the service serves (proved on a copy)

The kit's `--check` ran the rebuilt service on `127.0.0.1:19012` against the live
databases. The connection is read-only: the source only runs `SELECT`, and the
checker's own connection is `SET SESSION TRANSACTION READ ONLY`. The copy cached
prompts in a scratch folder. It was asked for every menu, the way FreeSWITCH asks.

| Asked for | Answer |
|---|---|
| `ivr.conf`, `Menu-Name=<uuid>` of each of the **47 menus** (28 tenants) | **47 of 47** well-formed, one `<menu>` each, the name matching, every entry and action valid, and every referenced sound a real wav or mp3 on disk. First pass slowest 0.59 s, second pass (cached) 0.14 s |
| `ivr.conf` for a menu id that does not exist | `not found` (the old binary rendered an empty, nameless menu) |
| `sofia.conf`, `conference.conf`, `switch.conf`, `acl.conf`, `event_socket.conf`, `xml_cdr.conf`, `local_stream.conf`, `modules.conf`, `callcenter.conf`, `shout.conf`, plus a directory and a dialplan request | **all `not found`**: exactly what FreeSWITCH gets from the shim today, so it keeps using its own files |

Here is a shortened menu (ids cut; the welcome is played once, then the menu prompt):

```xml
<menu name="f355658e-…"
  greet-long="file_string:///etc/freeswitch/sounds/ivr/a5bd159a-…/644e72a8-….mp3.fs.wav!/etc/freeswitch/sounds/ivr/a5bd159a-…/246dba1a-….mp3.fs.wav"
  greet-short="/etc/freeswitch/sounds/ivr/a5bd159a-…/246dba1a-….mp3.fs.wav"
  invalid-sound="/etc/freeswitch/sounds/en/us/callie/ivr/8000/ivr-that_was_an_invalid_entry.wav"
  exit-sound="/etc/freeswitch/sounds/en/us/callie/voicemail/8000/vm-goodbye.wav"
  timeout="5000" inter-digit-timeout="3000" max-failures="4" max-timeouts="3" digit-len="4"
  exec-on-max-failures="execute_extension …,transfer:'… XML message' inline"
  exec-on-max-timeouts="execute_extension …,transfer:'… XML number' inline">
  <entry action="menu-exec-app" digits="1" param="execute_extension export:ivr_digit_pressed=1,export:forward_name='…',export:sip_h_X-ForwardType='EXTENSION',export:sip_h_X-ForwardValue='1794',set:call_timeout=45,transfer:'1794 XML extension' inline"/>
  …
  <entry action="menu-exec-app" digits="/^([1-9][0-9][0-9][0-9])$/" param="execute_extension export:ivr_digit_pressed=E,transfer:'$1 XML extension' inline"/>
  <entry action="menu-top" digits="*"/>
  <entry action="menu-back" digits="#"/>
</menu>
```

Each key transfers into a context that the dialplan service already answers
(`TRANSFER_CONTEXTS` in `dialplan_service.py`: extension, number, voicemail,
queue, ivr, message, department, ai). That context then runs the normal routing
for the target.

**Real FreeSWITCH, isolated.** The rendered menus were loaded into a throwaway
container of the **same image and version as the live switch** (FreeSWITCH
1.10.12), with `--network none` and read-only mounts. Calls were then driven
through them on a loopback channel. Results:

- The welcome and menu prompt played as one `file_string`.
- A wrong key played the invalid prompt and then the menu again.
- Key 1 matched, the `execute_extension … inline` parsed (labels with spaces
  included), and the call transferred to `XML[1794@extension]`.
- No input: the prompt played 3 times, then "Maximum timeouts", the goodbye, and
  a hang-up.
- After a successful transfer the goodbye is **not** heard (the transfer cuts it).
- Stock-prompt menus and menus with a missing recording also passed.

The kit repeats this on every `--check`.

## 4. The design

### 4.1 Run the existing service, fixed, not a new one

The Go service is the platform's own design for `ivr.conf`. The dialplan service
already names each menu by its uuid in `ivr <uuid>`, and the menus are stored for
exactly this renderer. So the fix restores the missing piece and repairs what we
found while proving it. It does not reimplement the piece in the shim. The source
(`/root/UCAAS/mcm-repos/fs-configuration-api`, the same path the installed binary
was built from) is copied into the kit as `ivr-config-service/src`. Every change
is in `ivr-config-service.patch`.

| # | Change | Why |
|---|---|---|
| 1 | Answers **only `ivr.conf`** (with a `Menu-Name`); every other section gets an explicit `not found` | FreeSWITCH sends **every** configuration file it loads to this binding. The old code answered the rest with an empty 200, which FreeSWITCH logs as a parse error, and it is one template change away from overriding `sofia.conf`. "Not found" makes the switch use its local file, which is identical to today's behaviour. |
| 2 | The not-found template path is set, and there is a built-in fallback | The field was never set, so every miss became an HTTP 400. That is the "400 for callcenter.conf" in the shim's docstring. |
| 3 | **Welcome prompt** rendered: `greet-long = file_string://<welcome>!<menu>`, `greet-short = <menu>` | The portal saves a Welcome slot (10 menus have one), but the template never used it. mod_ivr plays greet-long on the first pass and greet-short on every repeat, so the welcome is heard once. |
| 4 | Prompt fetch: the tenant's own `greeting/` first, then the platform's stock folder `default/recording/` | 3 menus use a stock recording by bare name. The old fetch path made those 404. The dialplan service already uses the same two-step lookup (`queue_media.fetch_greeting`). |
| 5 | **Missing recording: 1.5 s of silence, not an empty prompt** | Tested: with an empty `greet-long`, mod_ivr leaves the menu at once, plays goodbye and hangs up. 8 recordings referenced by 7 menus no longer exist in the bucket. With silence, those menus still take key presses. |
| 6 | Prompt conversion to 8 kHz mono PCM (`<file>.fs.wav`) with ffmpeg; if ffmpeg is missing or fails, the original is used when it is mp3/wav | The switch plays mp3 (mod_shout) and wav (mod_sndfile) natively. m4a, ogg and webm need conversion, and 1 menu prompt is m4a. Without ffmpeg the old code returned "", which meant a silent menu. |
| 7 | Call-path budget: a 1.5 s HTTP timeout per prompt (there was none). A prompt that is late is finished **in the background** (60 s, once per file) and cached for the next call | FreeSWITCH waits 10 s for `ivr.conf` and the shim waits 5 s. A slow media API must not cost the caller the menu. One prompt hit this on the first pass of every check run, and the second pass had it. |
| 8 | Unique temporary files, then an atomic rename, for downloads and conversions | Two simultaneous first calls used to write the same `.download` file. |
| 9 | **Path traversal closed**: a media name must match `^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$` with no `..`, and a company id `^[A-Za-z0-9-]{1,64}$` | The stored names come from tenant-editable JSON. They were joined into a path that a root process writes to. |
| 10 | **SQL**: the menu id is a bound parameter, and the tenant schema name is validated against `^[A-Za-z0-9_]{1,48}$` after the `.mycountrymobile.com` suffix is removed | The id and the domain come from channel variables and were formatted into the query. |
| 11 | Labels are XML-escaped in every attribute (`xmlattr` template function); the response is rendered to a buffer first | A label with `&`, `<` or `"` made the whole document unreadable, or left half a document on a template error. |
| 12 | A menu not in the table returns `false`, and so `not found` | The old code always returned true and rendered a nameless menu. |
| 13 | The health probe binds `127.0.0.1:9013` (`PROBE_ADDR`) | The default was `:45334` on **every interface**, and call-manager-api already holds that port. |
| 14 | One startup log line with the effective settings (no credentials); the stray `fmt.Printf` is removed | So "online" can be told apart from "running on compiled-in defaults". |

Unit tests: `internal/serverhttp/configuration_test.go` (sections not found,
unknown menu, valid XML with hostile labels, welcome, stock fallback, path
traversal) and `internal/datastore/mysql/ivr_test.go` (schema and id validation).

The build is **reproducible**: Go 1.23.12 in a pinned image, `-trimpath
-buildvcs=false -ldflags "-s -w -buildid="`, and `-mod=readonly` against `go.sum`.
The sha256 is pinned in `SHA256SUMS`. `build.sh` rebuilds from the kit source
and must produce the same hash.

### 4.2 ffmpeg without installing a package

The service converts audio and expects `ffmpeg`, and neither the host nor the
switch container has it. The kit therefore installs a **static ffmpeg 7.1** build
from the publisher, verified against the publisher's own checksum before it is
used. It lives at `/opt/fs-configuration-manager/bin/ffmpeg` and is named by
`FFMPEG_PATH`. No apt, no change to the container. Converting on the call path
cannot be done in a throwaway container, so a prebuilt binary is the choice.

| Item | Value |
|---|---|
| Publisher | BtbN/FFmpeg-Builds (https://github.com/BtbN/FFmpeg-Builds), the build source linked from ffmpeg.org's download page |
| Release (fixed, not "latest") | `autobuild-2026-07-31-14-10`. It is the newest autobuild that still carries the 7.1 branch; BtbN dropped 7.1 from its daily builds after it |
| Build | `ffmpeg-n7.1.5-12-g1fdbca85aa-linux64-gpl-7.1.tar.xz` (GPL, linux64, 7.1 branch, 119,007,364 bytes) |
| Download URL | https://github.com/BtbN/FFmpeg-Builds/releases/download/autobuild-2026-07-31-14-10/ffmpeg-n7.1.5-12-g1fdbca85aa-linux64-gpl-7.1.tar.xz |
| Archive sha256 | `c1e6caf48923dd8e6bc5e54d51ba70c321175b8162ae9c414c392990e72f0e79` (the publisher's value in its `checksums.sha256`; GitHub's own asset digest shows the same) |
| Publisher checksum file | https://github.com/BtbN/FFmpeg-Builds/releases/download/autobuild-2026-07-31-14-10/checksums.sha256 (sha256 `8051fa7760c174bde7adedbf7b5e6a123d145846affc2a0e69c25b2c5cea7d54`, kept as `ffmpeg-btbn-autobuild-2026-07-31-14-10.checksums.sha256`) |
| Extracted binary | `ffmpeg-n7.1.5-12-g1fdbca85aa-linux64-gpl-7.1/bin/ffmpeg` only, 139,397,096 bytes |
| Binary sha256 (ours, pinned) | `be59d8a5989ce0593343c0a8e3c36dd02ce523ecdc4b9ebc04437b2aa9ad2fe6` |

All of it is pinned in `ivr-config-service/ffmpeg-pin.env`; the binary is also in
`SHA256SUMS`. Files are kept in `/root/UCAAS/ivr-fix-artifacts/`.

**What `--check` and `--apply` refuse.** `verify-ffmpeg.sh` stops the run unless
all of these hold: the publisher checksum file is the pinned one, it lists the
archive exactly once with the pinned sha256, the archive on disk has that sha256,
and the binary has the pinned sha256. `--apply` checks the staged copy again
before it moves the binary into place. A file that is present and fails is never
replaced silently: delete it yourself to have `build.sh` fetch it again. Tested
with a flipped byte in the binary, an edited publisher file and a truncated
archive: each stopped with the reason and installed nothing.

**What it was tested on.** On this host (Ubuntu glibc 2.39, kernel 6.8) the
binary converts an mp3 and an m4a to 8 kHz mono 16-bit PCM wav with
`ffmpeg -i in -ar 8000 -ac 1 out.fs.wav`, and `--check` converted 40 prompts with
it. It is not fully static: it links the system libc, libm, libdl, libpthread, librt,
libmvec and libgcc_s, and needs glibc 2.28 or newer. This host has 2.39, so
nothing is missing.

**Fallback (documented only, not used by the kit).** The previous source was the
`/ffmpeg` binary of the image `mwader/static-ffmpeg:7.1.1@sha256:11a44711684c0b9f754c047dcd64235b8b52deab251bd0e0a86f22faa160749c`
(sha256 of the binary `810f94020e76e2b58fb44759a322e86bea5d213ebededad7471f3a15b0bf2c5c`).
That publisher gives no checksum file for the binary, so the kit no longer
accepts it. Using it would mean changing the pin and the binary hash by hand.

### 4.3 systemd, not pm2

The service runs as the unit `fs-configuration-manager.service` on
`127.0.0.1:9012`. Acepeak runs the same service as
`acepeak-fs-configuration-manager.service` on the same address.

- **The environment comes from the file at every start.** `EnvironmentFile=` reads
  `.env` directly, with no shell parsing, so the `tcp(...)` DSN is fine. A second
  file, `service.env`, holds the non-secret settings that the kit owns, and it
  wins. pm2 would freeze a snapshot of the environment at `pm2 start`. That
  snapshot is the trap below: a running value that is right only because pm2
  holds it, while the file says something else.
- **Supervision does not depend on a pm2 dump.** `Restart=always`,
  `StartLimitIntervalSec=0` and `WantedBy=multi-user.target` mean it comes back
  after a crash, a database restart or a reboot. Registering it in pm2 would mean
  a `pm2 save`, which rewrites the dump of all 29 processes on this host with
  whatever happens to be running at that moment. That is a side effect this
  change should not have.
- **A sandbox.** The service can only write to the prompt cache:
  `ProtectSystem=strict` and `ReadWritePaths=/etc/freeswitch/sounds/ivr`.
  `CapabilityBoundingSet` keeps only `CAP_DAC_OVERRIDE`, because that folder is
  owned by a uid with no account here. The unit also sets `NoNewPrivileges`,
  `PrivateTmp`, `PrivateDevices`, a 512 MB memory cap and restricted address
  families.
- Logs go to journald: `journalctl -u fs-configuration-manager`.

**The same choice is recommended for all three platforms.** Use a unit named
`<platform>-fs-configuration-manager.service` (on 695 it is
`fs-configuration-manager.service`, the name the services already use) on
`127.0.0.1:9012`, with `EnvironmentFile=` for the secrets, a kit-owned override
file, and the same sandbox.

### 4.4 What is deliberately unchanged

- **The shim is not touched.** With the service answering only `ivr.conf`, the shim
  forwarding everything is safe. It answers `callcenter.conf` itself, as it does
  today.
- No FreeSWITCH reload, no configuration change in the switch. fs-xml-api, the
  directory service and all pm2 apps are left alone.
- The menu behaviour the platform already had is kept: timeouts of 5 s, 3 tries and
  4 failures (these are hard-coded; the table columns `timeout_limit`,
  `max_failures` and `max_timeouts` are not read). The `*` (top) and `#` (back)
  keys are kept. So is the **4-digit "dial an extension directly"** entry on every
  menu. The per-key `return_to_menu` announcement (from the 15 Sep source) is also
  kept; no menu uses it yet.

## 5. Logic flow of one IVR call

1. The call arrives, or is transferred, and the dialplan service emits
   `set sip_h_X-Domain=<tenant>.mycountrymobile.com`,
   `set company_uuid=<tenant uuid>`, then `answer` and `ivr <menu-uuid>`.
2. mod_dptools `ivr` → `switch_xml_open_cfg("ivr.conf")` with `Menu-Name` and
   every channel variable. It goes to mod_xml_curl, then the shim on :9002, then
   the service on :9012. The result is not cached: it is asked again on every
   menu entry, which is why **no reload is ever needed**.
3. The service checks the key and the menu id, then runs `SELECT … FROM
   mcm_<tenant>.ivrs WHERE uuid = ?`.
4. For each prompt slot (welcome, menu, invalid, exit) it uses
   `/etc/freeswitch/sounds/ivr/<tenant>/<file>` if cached. Otherwise it does
   `GET 127.0.0.1:3000/api/media/direct/<tenant>/greeting/<file>` (Bearer
   `PRIVATE_CALL_SECRET`), and on a 404 or 422 it tries `…/direct/default/recording/<file>`.
   Then it converts with ffmpeg to `<file>.fs.wav`, falling back to the original
   for mp3/wav. If none of that works, it uses the stock invalid or goodbye
   prompt, or 1.5 s of silence for the menu prompt.
5. Each key becomes `execute_extension export:ivr_digit_pressed=…,export:forward_name=…,
   export:sip_h_X-ForwardType=…,export:sip_h_X-ForwardValue=…,transfer:'<value> XML <context>' inline`,
   or `hangup`.
6. mod_ivr plays greet-long, collects up to 4 digits (3 s inter-digit), and runs the
   entry. A transfer re-enters the dialplan service in the matching context.
   Wrong keys play invalid-sound. Running out of tries runs `exec-on-max-*` or
   plays exit-sound and hangs up.

## 6. Install, check, undo

```
bash server/services-104/apply-ivr-config-service.sh            # --check: copies only, changes nothing
bash server/services-104/apply-ivr-config-service.sh --apply    # check, install, start, probe; auto-rollback
bash server/services-104/apply-ivr-config-service.sh --restore <STAMP>
```

`--check` does the following:

- **Preflight.** `.env` keys are present (names only). The MySQL, MongoDB and
  media hosts must be local, or it stops (the separation rule). The switch's
  configuration binding must still point at :9002, and the shim must be online
  with upstream :9012. The stock prompts must exist.
- Artifacts checked against `SHA256SUMS`, or built by `build.sh`; the ffmpeg archive and binary
  checked against the publisher's checksum and our pin (4.2).
- A copy of the service on `127.0.0.1:19012`, which is asked for every menu
  twice, and for the 12 other sections.
- The throwaway FreeSWITCH smoke test: welcome, stock, silence and plain menus;
  a wrong key, then a right key.

The result of 16 Oct: **47/47 valid, 12/12 sections not found, unknown menu not
found, 4/4 smoke scenarios PASS, CHECK PASSED.**

`--apply` runs `--check` first, then the steps below. Any failure from the backup
step on rolls back automatically.

1. Backups in `/opt/fs-configuration-manager`: `fs-configuration-manager.bak-ivrfix-<STAMP>`,
   `templates.bak-ivrfix-<STAMP>/`, `.env.bak-ivrfix-<STAMP>` (mode 600) plus
   `.mode`, `unit.bak-ivrfix-<STAMP>` when a unit existed, and the manifest
   `.ivrfix-<STAMP>.manifest`.
2. Installs the binary, `bin/ffmpeg`, `templates/ivr.conf.xml` and `notfound.xml`
   (`callcenter.conf.xml` is untouched), `service.env`, and the unit. It runs
   `chmod 600 .env`; the file was world-readable with database credentials in it.
   It then runs `systemd-analyze verify`, `daemon-reload` and `enable --now`, and
   writes the marker `.ivrfix-applied` (`MCM_IVR_CONFIG_SERVICE_V1`).
3. Probes: :9012 is held by the unit's MainPID; liveness answers on :9013; a real
   menu is valid both directly and **through the shim on :9002**; the other sections
   are not found.
4. Pre-warm: every menu twice, so every prompt is cached and converted.
5. Self-probe: no new shim "upstream unreachable" line, and no service error
   except missing recordings.

`--restore <STAMP>` stops and disables the unit, removes it (or restores the old
one), and runs `daemon-reload`. It puts back the binary, templates and `.env`
mode, and removes `service.env` and `bin/ffmpeg` if they were new. It leaves the
uuid-named prompt cache in place (harmless). IVR calls then fail as they do today.

**Rehearsed, not run live.** `--apply`, `--restore` and the automatic rollback were
run end to end, with every path redirected to a scratch copy of
`/opt/fs-configuration-manager`, systemd replaced by a stub, and ports 29012 and
29013.

- The apply installed, started, probed and pre-warmed: 47/47 valid.
- The restore put the original binary (sha256 `6f2c6712…`) and templates back,
  and removed the unit, `service.env` and `bin/ffmpeg`.
- A forced start failure rolled itself back, including the `.env` mode.

The live `--apply` is the first time the real unit runs.

**Reload needed: none.** No `reloadxml`, no module reload. The switch asks for
`ivr.conf` on every menu entry. **Impact on live calls: none.** Starting the
service affects only calls that enter a menu from then on. Stopping it, or a
restore, affects only new menu entries. A caller already in a menu keeps the
menu they loaded.

## 7. Test plan for the window (not run)

Inbound PSTN does not reach 695 today (the DIDWW trunk points elsewhere), so
there are two carrier-free ways in:

- **Internal extension.** All 47 menus have one. From a 695 web phone signed in to
  the same company, dial the menu's extension. The dialplan service finds it
  (`internal_target_by_extension`) and transfers into context `ivr`.
- **On-net DID.** Dial one of the 3 numbers that route to a menu from any 695 phone.
  On-net routing sends it through `loopback/<number>/public`, which is the path
  of the calls logged on 1, 2 and 5 Oct.

Pick one menu with a welcome and a working recording (the check output lists them
as "OK … valid" with no warning), and the menu on the number the earlier calls
used. That second menu's recording is missing, so it tests the silence path.

| # | Do | Expect | Where to look |
|---|---|---|---|
| 1 | Call the menu, listen | Welcome, then the menu prompt; no hang-up | FS log: `Executing IVR menu`, `done playing file file_string://…`; the service journal: `served ivr.conf` |
| 2 | Press a key that goes to an extension | 3 s pause (inter-digit wait for longer input), then that person rings | FS: `matched 1`, `Transfer … to XML[<ext>@extension]`; fs-xml-api: `menu key transfer` |
| 3 | Press a key that is not set | "That was an invalid entry", then the menu prompt again | FS: `caught invalid input` |
| 4 | Press nothing | The prompt repeats 3 times (5 s apart), then the timeout action, or "goodbye" and a hang-up | FS: `Maximum timeouts` |
| 5 | Barge-in: press a key while the prompt is still playing | The prompt stops and the key is taken | FS: `RECV DTMF` during playback |
| 6 | A voicemail key, a queue key, an announcement key (GREETING) | Voicemail beep / queue music / the recording, then a hang-up | contexts `voicemail`, `queue`, `message` |
| 7 | A key to another menu | The second menu plays its own prompt | a second `served ivr.conf` |
| 8 | Dial a 4-digit extension at the menu | That extension rings | entry `/^([1-9][0-9][0-9][0-9])$/` |
| 9 | The silence menu (missing recording) | About 1.5 s of silence, keys still work | greet `silence_stream://1500` |
| 10 | After the calls | No new `Open of ivr.conf failed`; no shim "upstream unreachable"; no service errors other than missing recordings | three greps |

**Roll back if:** an IVR call is not answered with a menu after the install, any
**non-IVR** call shows a new configuration error, the unit restarts in a loop
(`systemctl status`), or the shim logs "upstream unreachable" again. Undo with
`--restore <STAMP>`. It takes a few seconds and needs no reload.

## 8. Risks and known limits

- **7 menus play silence instead of their prompt**, because 8 of the recordings they
  name are no longer in the bucket. The menus are on tenants `1b3974fd`,
  `4025c820`, `f0cf5eb8` (3 menus), `c385b0da` and `216a05a5`; for 5 of them the
  welcome is missing too. The keys work. The admins need to choose a recording
  again. The kit lists these on every run.
- The first call to a menu whose prompt is not yet cached waits for the fetch (normally
  0.1-0.6 s). A media API that answers slowly costs at most 1.5 s per prompt; the
  prompt is then fetched in the background. Pre-warm covers every existing menu.
- A key press needs a 3 s pause before it is acted on, because `digit-len=4` and
  the 4-digit dial-by-extension entry make mod_ivr wait for more digits. This is
  the platform's existing design, kept as it is.
- An apostrophe in a key's label is dropped from `forward_name` by FreeSWITCH's
  argument parser (for example "Bob's" becomes "Bobs" in that variable only). The
  call routes correctly.
- The 4-digit direct-dial entry lets any caller reach any 4-digit extension from a
  menu. It is on for every menu, and the MySQL schema has no
  `direct_extension_call` switch. This is a product decision to review, not
  changed here.
- The prompt cache is never pruned. A deleted recording stays playable from it
  (the same as greetings spec G18). The names are uuid-based, so a new upload is
  never shadowed.
- `.env` and four older `.env.bak-*` files in `/opt/fs-configuration-manager` are
  world-readable and contain database credentials. The kit makes `.env` mode 600;
  it leaves the old backups alone, and they should be tightened or removed separately.
- The database user in `.env` has full privileges. The service only reads, but a
  read-only MySQL user for it would be better (a separate change).

## 9. Found on the way, not fixed here

- **Trap: `fs-xml-api`'s `/opt/fs-xml-api-1.2.5/.env` has `SERVER_IP=142.93.121.121`,
  while the running process has `45.58.113.194` (injected by pm2).** The dialplan
  uses it in `sip_from_uri` for forwarded and outbound legs, and in the LiveKit
  host check. Anything that starts fs-xml-api from its `.env` would use an address
  that is not this host. `MYSQL_DSN` and `MONGODB_URI` are local in both places,
  so the database half of the sister host's trap is not present here. This kit
  never restarts fs-xml-api, and its preflight prints this warning.
- Stock prompts: the voicemail "goodbye" (G5) points at an empty `/usr/share/…`
  path in `config.lua`. The IVR is **not** affected: it uses
  `/etc/freeswitch/sounds/en/us/callie/voicemail/8000/vm-goodbye.wav`, which
  exists. The queue's no-agent prompt `vm-no_agents.wav` (G4) is missing; this
  affects a queue reached from a menu key, not the menu itself.
- Greeting route permission gaps (G10-G12) and department greetings ignored (G7).
  These are portal and dialplan issues, outside the menu itself.

## 10. For Unified (96) and Acepeak (157)

Adopt it in your own code and on your own host. No link to 695.

1. Check `.env`: on 96 it still points at a DigitalOcean cluster that no longer
   exists. Point it at the host's own MySQL and MongoDB first. The kit's preflight
   refuses non-local hosts.
2. Apply the same source patch (`ivr-config-service.patch`). Items 1, 2, 5, 9 and 10
   are the ones that matter most.
3. Run it as a systemd unit on 127.0.0.1:9012 with `EnvironmentFile=`, as in 4.3.
4. ffmpeg: use a pinned static binary named by `FFMPEG_PATH`, or rely on the
   mp3/wav fallback.
5. Prove it the same way. Ask for every menu, and expect `not found` for every
   other section. Then run the rendered menus through a throwaway FreeSWITCH of
   your live image with `--network none`.
