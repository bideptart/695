# Where in-call verbs reach the switch on 104.131.68.96 ("Unified-Backend")

READ-ONLY trace, 26 September 2026. Every line of evidence below is from host
**104.131.68.96** (`ssh mcm-backend-new`, `hostname` = `Unified-Backend`) unless the
row says otherwise. No file was written, no process restarted, no config changed.
No fix is proposed — a scope decision is pending with the owner.

---

## The one-paragraph answer

On 104.131.68.96 the in-call verbs do **not** reach the switch at all, except recording.
`call-hangup`, `call-transfer`, `park-call`, `add-call-conf`, `remove-call-conf`,
`call-seperate` and `merge-call` still travel browser → socket-api (pm2, port 3003) →
`NatsController.eslPublishConfernceEvents` → NATS subject `callfsevents`, and on this host
**nothing subscribes to `callfsevents`**: the only file anywhere on the box containing
`subscribe("callfsevents")` is `/opt/esl-manager/lib/index.js`, and no process runs it (no
systemd unit, no pm2 entry, zero matches in `/root/.pm2/dump.pm2` against a control of 11
for `fs-xml-api`, and nothing in `/proc/*/cmdline`). The messages are published into a live
NATS server with no consumer, so they are dropped. The ESL socket on `127.0.0.1:8021` is held
by `python3 /opt/fs-xml-api-1.2.5/dialplan_service.py` (pid 458059) for two unrelated jobs —
a `MESSAGE_QUERY` event listener for the voicemail lamp, and one-shot `api` commands through
`esl_api()` in `call_waiting.py` for park-slot state and call waiting — and fs-xml-api exposes
**no** HTTP route that accepts hangup/transfer/park (its `:9000` server answers FreeSWITCH's
`mod_xml_curl` dialplan POSTs plus `/liveness|/health` only). `call-manager-api` is a red
herring for call control: it is a compiled Go rating/LCR service (`POST /v1/rates`, Kamailio
tier/agent endpoints) whose binary contains no ESL or call-control strings at all. The single
verb that *does* reach FreeSWITCH is the record button, and it takes a completely different
road: browser → `https://api2.mycountrymobile.com/api/internal/recording-control/toggle` →
nginx → `127.0.0.1:9100` → `/opt/recording-control/recording_control.py` →
`docker exec mcm-freeswitch fs_cli -x 'uuid_record …'`. Consequently a per-tenant gate has
**two** distinct things to wrap, not one: (a) the `socket.on(event, …)` fan-out loop in
`/var/www/prod/socket-api/dist/src/index.js` (plus its HTTP twin `router.post("/api/v1/transfer-call")`),
where tenant identity *is* available (`socket.user.domain / .uuid / .extension`, already read
by the existing rescue-PIN and transfer blocks) but where the tenant of the *target call uuid*
is unknowable because socket-api never talks to FreeSWITCH; and (b) `Handler.do_POST` in
`/opt/recording-control/recording_control.py`, which is the only handler on this host that
both verifies a caller's JWT *and* can read the channel's `company_uuid` (its `find_call()`
already fetches it) — and today it compares the two not at all.

---

## Evidence table

### Step 1 — Inventory

| Host | Command | Result |
|---|---|---|
| 104.131.68.96 | `hostname; hostname -I` | `Unified-Backend`; `104.131.68.96 10.17.0.6 10.108.0.2 172.17.0.1` |
| 104.131.68.96 | `pm2 jlist` (names/status) | 25 apps, all `online`. Relevant: `socket-api` (pid 198038, `/var/www/prod/socket-api/dist/src/index.js`), `socket-presence-api` (304636), `call-manager-api` (304658, `/opt/call-manager-api/run.sh`), `fs-xml-api` (458059, `/opt/fs-xml-api-1.2.5/dialplan_service.py`), `fs-directory-manager` (306439), `queue-agent-service` (306478), `callcenter-config-shim` (306506), `recording-control` (298148, `/opt/recording-control/recording_control.py`). **No `esl-manager` entry.** |
| 104.131.68.96 | `systemctl list-units --type=service --state=running \| grep -iE "fs-\|esl\|call\|manager\|kamailio\|freeswitch"` | `kamailio.service`, `nats.service` ("NATS message bus (campaign-api depends on it)"), plus unrelated `*Manager*` units (ModemManager, polkit, udisks2, systemd-udevd, user@0). **No esl-manager, no freeswitch unit.** Control: `--no-legend \| wc -l` = **33** running services, so the filter is working. |
| 104.131.68.96 | `systemctl status esl-manager` / `is-active` | `Unit esl-manager.service could not be found.` / `inactive`. Control: `ls /etc/systemd/system/*.service \| wc -l` = **20** unit files present. |
| 104.131.68.96 | `docker ps` | one container: `mcm-freeswitch`, image `safarov/freeswitch`, `Up 25 hours (healthy)`, no published ports (host networking). |
| 104.131.68.96 | `docker inspect mcm-freeswitch` | `net=host pid=170659 started=2026-09-25T13:02:17Z`; mounts `/etc/freeswitch -> /etc/freeswitch`, `/opt/call-recordings -> /opt/call-recordings`. |
| 104.131.68.96 | `ss -tnp \| grep 8021` | `LISTEN 127.0.0.1:8021` = `freeswitch pid=170680`; exactly **one** established client: `127.0.0.1:57208 -> 127.0.0.1:8021  python3 pid=458059`. |
| 104.131.68.96 | `tr '\0' ' ' < /proc/458059/cmdline` | `python3 /opt/fs-xml-api-1.2.5/dialplan_service.py` — fs-xml-api is the sole ESL client. |
| 104.131.68.96 | `ss -tlnp` filtered to 3000-3010 / 9000-9010 / 8021 / 4222 | 3000 default-api, 3001 tenant-api, 3002 notification-api, 3003 **socket-api**, 3004 sms-api, 3005 media-api, 3006 contact-api, 3008 campaign-api, 3010 video-api; 9000 fs-xml-api (pid 458059), 9001 fs-directory-manager, 9002 callcenter-config-shim, **9004 call-manager-api** (pid 304658), 9006 queue-agent-service, 9100 **recording-control** (pid 298148); 8021 freeswitch; 4222 `nats-server` pid 206263. |
| 104.131.68.96 | `find / -maxdepth 4 -type d -iname "*call-manager*"` | `/opt/call-manager-api` (deployed), `/opt/mcm-repos/call-manager-api` (source), `/root/from121/opt/call-manager-api` (copy from the retired 121 host). |
| 104.131.68.96 | `ls -la /opt/call-manager-api` + `cat run.sh` | Go binary `call-manager-api`, 26,049,480 B, dated **30 Jul 2026**; started by pm2 via `run.sh` which hand-parses `.env` (the comment says sourcing it aborts bash because the Go DSN contains parentheses). **No package.json — not a Node service.** |
| 104.131.68.96 | `grep -oE "^[A-Za-z0-9_]+=" /opt/call-manager-api/.env` (key names only) | `MONGODB_DATABASE, MONGODB_URI, MYSQL_DSN, HTTP_LISTEN_ADDR, TEMPLATES_DIRECTORY, NATS_URL, LOG_LEVEL, ESL_HOST, ESL_PORT, ESL_PASSWORD, BASE_DOMAIN` |
| 104.131.68.96 | `ls -la /opt/esl-manager` + `stat` | tree present: `.env`, `lib/`, `src/`, `package.json` (11 Sep). `/opt/esl-manager/lib/index.js` = **194,143 B, 2026-09-11 06:03:05**. |
| 104.131.68.96 | `ps aux \| grep -i esl-manager \| grep -v grep` | exit 1 — **no process**. |
| 104.131.68.96 | `grep -l "esl-manager" /proc/*/cmdline` | only `/proc/self` and `/proc/thread-self` (grep's own argv). **Positive control:** the same search for `fs-xml-api` returns `/proc/458059/cmdline`, so the method finds a process that is really there. |
| 104.131.68.96 | `grep -c "esl-manager" /root/.pm2/dump.pm2` | **0**. Control: `grep -c "fs-xml-api"` = **11**. esl-manager is not even in pm2's saved process list, so a `pm2 resurrect` would not bring it back. |

### Step 2 — socket-api on this host

| Host | Command | Result |
|---|---|---|
| 104.131.68.96 | `stat /var/www/prod/socket-api/dist/src/index.js` | 106,786 B, **2026-09-25 09:06:46**. `dist/` holds this one webpack bundle plus 20 `.d.ts` files. |
| 104.131.68.96 | `grep -c` per verb literal in that bundle | `call-hangup` 1, `call-transfer` 2, `park-call` 1, `add-call-conf` 1, `remove-call-conf` 1, **`conf-member-control` 0**, **`record-control` 0**, `call-mute` 0, `call-hold` 0. Control literals: `socket.on` 2, `connection` 3, `disconnect` 2, `io.on` 1 — the file is searchable. |
| 104.131.68.96 | `grep -oE '.{240}call-hangup.{400}'` | The verbs are one array iterated once: `for (let event of ["add-call-conf","remove-call-conf","call-seperate","merge-call","presence","call-hangup","park-call","call-transfer"]) { socket.on(event, async (_event) => { let data = _event?.data; … data.type = event; … }` — **a single fan-out loop, not seven handlers.** |
| 104.131.68.96 | same grep, later in the block | `if (event === "call-hangup" && data.rescue) { const u = socket?.user \|\| {}; data.domain = String(u.domain\|\|"").trim(); data.requested_by = u.uuid \|\| u.user_uuid \|\| u.userUuid \|\| ""; data.supervisor_extension = String(u.extension\|\|"").trim(); …}` — identity from the token is already read here (comment marker `MCM_RESCUE_PIN`). |
| 104.131.68.96 | same grep, `call-transfer` branch | `if (event === "call-transfer") { const u = socket?.user \|\| {}; data.value = String(u.extension\|\|"").trim(); data.domain = String(u.domain\|\|"").trim(); data.requested_by = …}` with the comment *"…their own tenant. Never a name the browser chose — the call manager would move any call anywhere."* So a partial, per-verb tenant hardening already exists at this exact point. |
| 104.131.68.96 | `grep -oE '.{200}\.publish\(.{200}'` | `static async eslPublishConfernceEvents(event) { if (nc) { nc.publish("callfsevents", jc.encode(event)); } }`. Other subjects in the same controller: `sip.domain.oncall.user`, `zoho.user.info`, `asr.update`, `campaign`, `sip.zoho.user.lookup`. |
| 104.131.68.96 | `grep -oE 'router\.(get\|post\|…)\(\\"[^\\]+\\"'` | 22 HTTP routes, including **`router.post("/api/v1/transfer-call", InternalServerCall, …)`** whose body is `data.type = "call-transfer"; NatsController.eslPublishConfernceEvents(data);` — a second, server-to-server entry into the same dead subject. Also `router.post("/api/v1/monitor-call")` (supervisor listen/whisper/barge, same trust model). |
| 104.131.68.96 | NATS running? `ss -tlnp` + `systemctl` | Yes: `nats-server` pid 206263 `LISTEN 127.0.0.1:4222`; `nats.service` active. 9 client connections established, including socket-api (198038), socket-presence-api (304636), campaign-api (669569), chat-api (304614), contact-api (257911 + its worker 257925), video-api (88232), call-manager-api (304658), and `/root/contact-preflight` (257564). |
| 104.131.68.96 | `grep -rl "callfsevents" /var/www/prod/*/dist /opt/esl-manager/{lib,src} /opt/fs-xml-api-1.2.5 /opt/call-manager-api /opt/recording-control /opt/queue-agent-service /opt/fs-directory-manager /opt/callcenter-config-shim` | `socket-api` bundle, `socket-presence-api` bundle, `/opt/esl-manager/lib/index.js` **and 14 of its `.bak-*` siblings**, `/opt/esl-manager/src/controllers/NatsController.ts`. Control: the same search for `sip.domain.oncall.user` returns the two socket bundles, so the search works. |
| 104.131.68.96 | `grep -rnoE 'subscribe\("[^"]+"' /var/www/prod/*/dist /opt/*/lib` | `subscribe("callfsevents")` appears **only** in `/opt/esl-manager/lib/index.js` and its `.bak-*` copies. Across all of `/var/www/prod/*/dist` the only subscriber of any kind is `default-api/dist/controllers/NatsController.js -> subscribe("main.>")`. |
| 104.131.68.96 | `grep -oE '.{120}callfsevents.{120}' socket-presence-api/dist/src/index.js` | socket-presence-api **publishes** to `callfsevents` too (`eslPublishConfernceEvents`); it does not subscribe. |
| 104.131.68.96 | `grep -oE '.{100}subscribe\("callfsevents".{700}' /opt/esl-manager/lib/index.js` | The dead consumer's dispatch, verbatim: `switch(n.type){ case"add-call-conf": CallController.addCallToConf(n); case"remove-call-conf": …removeCallToConf; case"call-hangup": …hangupUuid; case"park-call": …parkCall; case"call-transfer": …transferUuid; case"call-seperate": …seperateCall; case"merge-call": …mergeCall }`. Its ESL command strings: `uuid_kill` ×2, `uuid_transfer` ×7, `uuid_setvar` ×5, `conference` ×23, `conference-end`, `conference-member`, `conference-update`, `conference::maintenance`. |

**Conclusion for step 2:** socket-api publishes; NATS accepts; no subscriber exists. The five
socket verbs and the `/api/v1/transfer-call` HTTP route all terminate in NATS on this host.

### Step 3 — fs-xml-api (the process that actually holds 8021)

| Host | Command | Result |
|---|---|---|
| 104.131.68.96 | `stat dialplan_service.py` vs `/proc/458059` | file mtime **2026-09-26 05:10:41**, process directory ctime **2026-09-26 05:11:23** — the running process is 42 s *newer* than the file, so it is running the current code. 302,981 B. |
| 104.131.68.96 | `grep -nE "ESL\|8021\|bgapi\|\bapi\("` in `dialplan_service.py` | 4 hits only: line 32 (log of `ESL_HOST/ESL_PORT/ESL_PASSWORD`), line 5028 `xml = api("valet_info %s" % lot)` inside `park_slot_state`, lines 6670-6673 `socket.create_connection((ESL_HOST, ESL_PORT))` + `auth` in `mwi_query_listener`. **No `bgapi` anywhere.** |
| 104.131.68.96 | `grep -rnoE "uuid_kill\|uuid_transfer\|uuid_park\|uuid_bridge\|uuid_hold\|uuid_record\|conference "` over `/opt/fs-xml-api-1.2.5/*.py` | **zero hits.** Control: `grep -cE '^\s*def '` on the same file = **163** definitions, and the ESL greps above did hit, so the tree is being read. |
| 104.131.68.96 | read of lines ~6636-6730 | `mwi_query_listener()` opens its own event socket, authenticates, sends `event plain MESSAGE_QUERY`, and answers voicemail-lamp subscriptions forever. This is the persistent 8021 connection seen in `ss`. |
| 104.131.68.96 | `grep -nE "def esl_api" -A30 /opt/fs-xml-api-1.2.5/call_waiting.py` | `def esl_api(command, host=ESL_HOST, …)` — opens a socket, `auth`, sends `api <command>`, returns the body, closes. Imported at `dialplan_service.py:29` with the comment *"call waiting (10 Sep 2026); esl_api for park pickup (15 Sep)"*. One-shot, read-mostly; the only command passed to it in this tree is `valet_info`. |
| 104.131.68.96 | `grep -rnE "@app\.route\|add_url_rule\|do_POST\|do_GET\|self\.path ==" /opt/fs-xml-api-1.2.5/*.py` | Only `do_POST` (line 6403) and `do_GET` (6480) on a `BaseHTTPRequestHandler`. There is **no Flask, no route table**. |
| 104.131.68.96 | read of `DialplanHandler.do_POST` (lines 6403-6500) | It parses a form-encoded `mod_xml_curl` request and branches on `Caller-Context` (`TRANSFER_CONTEXT`, `internal`/`default`, `campaign`, `public`, `TRANSFER_CONTEXTS`) to return dialplan XML. `do_GET` answers only `/liveness` or `/health`, else 404. **It accepts no verb and no call uuid from any caller but FreeSWITCH.** |
| 104.131.68.96 | `/etc/freeswitch/autoload_configs/xml_curl.conf.xml` (bind-mounted into the container) | `dialplan -> http://localhost:9000/v1/dialplan`, `directory -> http://localhost:9001/v1/directory`, `configuration -> http://localhost:9002/v1/configuration`. mtime 2026-08-28. This is how fs-xml-api is reached — by the switch, not by the browser. |
| 104.131.68.96 | `/etc/freeswitch/autoload_configs/event_socket.conf.xml` | `listen-ip 127.0.0.1`, `listen-port 8021`, `apply-inbound-acl my_esl_acl`; `acl.conf.xml` → `<list name="my_esl_acl" default="deny"><node type="allow" cidr="127.0.0.1/24"/></list>`. (Password param withheld.) |

### Step 4 — call-manager-api

| Host | Command | Result |
|---|---|---|
| 104.131.68.96 | `cat /opt/mcm-repos/call-manager-api/README.md` | *"SIP User Data API"* — a rating/routing service. Error codes: `INVALID_DESTINATION`, `NO_RATE`, `IN_ACTIVE_DESTINATION`, `LOW_BALANCE`. Env includes `NATS_RATE_DATA_SUBJECT` default **`rate.lookup`**. |
| 104.131.68.96 | `cat main.go` | Wires a datastore (MySQL/Mongo), BadgerDB cache, `rate.New(...)`, then `serverhttp.ListenAndServeWithKamailio(...)`. Nothing call-control. |
| 104.131.68.96 | `grep -nE "HandleFunc\|Handle\(" internal/serverhttp/serverhttp.go` | `requestPath = "/v1/*"`; `v.HandleFunc(pat.Post("/rates"), h.ratesHandler)` — **one route**. |
| 104.131.68.96 | `grep -rniE "hangup\|transfer\|park\|conference\|uuid_kill\|esl" --include="*.go"` over the repo | Only `RatesLookup` false positives. Control: `grep -n "rate" internal/serverhttp/rates.go` returns the expected request-parsing code. |
| 104.131.68.96 | `strings /opt/call-manager-api/call-manager-api \| grep -aiE "uuid_kill\|uuid_transfer\|uuid_park\|call-hangup\|call-transfer\|park-call\|conf-member\|record-control\|bgapi"` | **zero hits** in the deployed binary. Control: the same `strings` finds `/v1`, `/rates`, `ratesHandler`, and `…/internal/serverhttp/rates.go`. |
| 104.131.68.96 | `KAMAILIO_API.md` | Documents `POST /kamailio/tiers`, `PUT /kamailio/tiers/:id` etc. — queue tier/agent rows for Kamailio, gated on a `KAMAILIO_DSN` env var that is **not** in the deployed `.env`. Source dated 31 Aug; deployed binary dated 30 Jul, so the binary may predate these endpoints. |
| 104.131.68.96 | `ss -tnp \| grep 304658` | exactly one connection: `-> 127.0.0.1:4222` (NATS). **No connection to 8021.** Its `.env` carries `ESL_HOST/ESL_PORT/ESL_PASSWORD` key names but the binary has no ESL strings and holds no ESL socket — those keys are inert here. |
| 104.131.68.96 | `pm2 logs call-manager-api --nostream --lines 200` | 200 lines of `{"level":"debug","msg":"running badger gc"}` on a 5-minute tick, through 14:00:20Z today. `grep -icE "hangup\|transfer\|park\|conference"` = **0**; `grep -icE "rate\|http"` = **0** too, i.e. it has served no rate request in the window either. |
| 104.131.68.96 | Frontend actually served by this host: nginx `server_name ucaas2.mycountrymobile.com` → `root /var/www/web-portal/dist` | `grep -rl` over `/var/www/web-portal/dist/assets`: `call-hangup` 5 files, `add-call-conf` 2, `remove-call-conf` 1, **`call-transfer` 0, `park-call` 0, `conf-member-control` 0, `recording-control/toggle` 0, `transfer-call` 0, `callTransfer` 0, `parkCall` 0, `uuid_transfer` 0**. Control: `socket.io` 1 file. `grep -rhoE 'emit\("[a-z-]+"'` gives `call-hangup` ×5 and `add-call-conf` ×3 but **no transfer/park emit at all**. Bundle mtime 2026-09-25 11:04. |
| **215 (this workstation)** | same greps over `/home/mycountrymobile-web/dist/assets` | `call-hangup` 526 files, `call-transfer` 103, `park-call` 103, `add-call-conf` 256, `remove-call-conf` 115, `recording-control/toggle` 103; control `socket.io` 103. **The build on 215 has transfer, park and the record button; the build deployed on 104 does not.** |
| 104.131.68.96 | nginx `ucaas-lb.conf` | `socket2.mycountrymobile.com` `location /` → `127.0.0.1:3003` (websocket upgrade headers, 3600 s timeouts) = socket-api. `api2.mycountrymobile.com` `location /api/internal/recording-control/` → `127.0.0.1:9100` = recording-control. Other server names on this box: `ucaas2`, `admin-ucaas2`, `admin-unified`. |

### Step 5 — Live evidence

| Host | Command | Result |
|---|---|---|
| 104.131.68.96 | `pm2 logs fs-xml-api --nostream --lines 200` | Dominated by `"msg": "voicemail light answered on request"` lines, latest `2026-09-26T14:02:21Z`. `grep -icE "hangup\|transfer\|park"` over the window = **0**; and `grep -ic "dialplan lookup"` over the same 200 lines = **0** as well, so the window is too small to be a control. |
| 104.131.68.96 | `grep -c "dialplan lookup" /root/.pm2/logs/fs-xml-api-out.log` (1,919,500 B, mtime 14:02 today) | **119** — positive control: real calls are being routed on this host today, latest three at `09:44:08Z` (`dest +919987312800`), `10:00:37Z` (`+918591964633`), `12:52:51Z` (`+918149461034`), all `context internal`, `cid 1000_web` (i.e. web-phone calls). |
| 104.131.68.96 | `grep -ciE "uuid_kill\|uuid_transfer\|call-hangup\|park-call" /root/.pm2/logs/fs-xml-api-out.log` | **0** over the whole file. |
| 104.131.68.96 | `pm2 logs socket-api --nostream --lines 200` | 405 lines returned (control: the log is live). `grep -icE "call-hangup\|call-transfer\|park-call\|add-call-conf"` = **0**. Whole-file `grep -rciE` over `/root/.pm2/logs/socket-api-out.log` (616 lines) = **0**. The visible traffic is a continuous stream of `socket authentication failed: Main server: Unauthorized: invalid signature` / `Your session has been logged out` at ~1/second through 14:02:44Z — i.e. browsers on this host are largely failing to establish the socket in the first place. The verb path is therefore untested by traffic, not merely unexercised. |
| 104.131.68.96 | `pm2 logs recording-control --nostream --lines 50` | both out and error logs **empty** — the record endpoint has never been called on this host (consistent with the served bundle containing no `recording-control/toggle` string). |
| 104.131.68.96 | `docker logs --since 24h mcm-freeswitch \| wc -l` | **0**. Control: `docker logs mcm-freeswitch \| wc -l` = **7**, all container-start noise (`ERROR: Could not set nice level`, `Failed to set SCHED_FIFO scheduler`, …). FreeSWITCH's own log is inside the container and `/etc/freeswitch/log` does not exist on the host, so **`docker logs` cannot serve as switch-side evidence here** (and `docker exec` is outside this trace's permitted commands). |

---

## The actual path, per verb, in this host's own vocabulary

```
call-hangup, add-call-conf, remove-call-conf, call-seperate, merge-call,
park-call, call-transfer   (socket events)

  browser (/var/www/web-portal/dist, served for ucaas2.mycountrymobile.com)
    │  socket.emit("<verb>", {data})   [only call-hangup / add-call-conf /
    │                                   remove-call-conf exist in THIS bundle]
    ▼  wss://socket2.mycountrymobile.com
  nginx  (ucaas-lb.conf, location /)
    ▼  http://127.0.0.1:3003
  socket-api  (pm2 id 13, pid 198038, /var/www/prod/socket-api/dist/src/index.js)
    │  the single fan-out loop:  socket.on(event, …) → data.type = event
    │  → NatsController.eslPublishConfernceEvents(data)
    ▼  nc.publish("callfsevents", …)
  nats-server  (pid 206263, 127.0.0.1:4222)
    ▼
  ✗  NO SUBSCRIBER.  The only subscribe("callfsevents") on this host is in
     /opt/esl-manager/lib/index.js, which no process runs.  Message dropped.
       ( never reaches → FreeSWITCH )

/api/v1/transfer-call   (server-to-server HTTP twin, InternalServerCall auth)
  caller → nginx → socket-api router.post("/api/v1/transfer-call")
         → data.type="call-transfer" → same publish → same dead end.

record-control  (the Record button — the ONE verb that reaches the switch)

  browser
    ▼  POST https://api2.mycountrymobile.com/api/internal/recording-control/toggle
    │  Authorization: Bearer <login JWT>,  body {sip_call_id, action}
  nginx  (ucaas-lb.conf, location /api/internal/recording-control/)
    ▼  http://127.0.0.1:9100
  recording-control  (pm2 id 27, pid 298148, /opt/recording-control/recording_control.py)
    │  verify_jwt() → find_call(sip_call_id) → uuid, company_uuid
    ▼  subprocess: docker exec mcm-freeswitch fs_cli -x 'uuid_record <uuid> start|stop …'
  FreeSWITCH  (container mcm-freeswitch, net=host, pid 170659/170680)   ✓ REACHED

(side channels into the switch, not driven by the web phone)
  FreeSWITCH ──mod_xml_curl POST──► fs-xml-api  :9000/v1/dialplan   (routing XML)
  FreeSWITCH ──mod_xml_curl POST──► fs-directory-manager :9001      (directory)
  FreeSWITCH ──mod_xml_curl POST──► callcenter-config-shim :9002    (configuration)
  fs-xml-api ──ESL client 8021──►  event plain MESSAGE_QUERY  (voicemail lamp)
  fs-xml-api ──ESL one-shot──►     api valet_info <lot>       (park slot state)
  Kamailio  :5060 / :8080  ──► call-manager-api :9004  POST /v1/rates  (rating/LCR only)
```

## What a per-tenant gate would have to wrap

Two separate places, because there are two separate roads.

**(a) The socket road — `/var/www/prod/socket-api/dist/src/index.js` (built from `src/server.ts`).**
The single function to wrap is the callback inside the fan-out loop —
`socket.on(event, async (_event) => { … })` for the array
`["add-call-conf","remove-call-conf","call-seperate","merge-call","presence","call-hangup","park-call","call-transfer"]`
— together with its HTTP twin `router.post("/api/v1/transfer-call", InternalServerCall, …)`.
One wrap covers all seven verbs, because they share one callback.
*Identity at that point:* **available.** `socket.user` carries `domain`, `uuid`/`user_uuid`/`userUuid`
and `extension`, set by the `io.use(...)` handshake middleware from `req.socketUser` /
`req.socketAuthToken`; the existing `MCM_RESCUE_PIN` (`call-hangup` + `data.rescue`) and
`call-transfer` branches already read exactly those fields and overwrite `data.domain` /
`data.value` with them.
*The limit to be honest about:* socket-api never talks to FreeSWITCH and holds no channel table,
so at this point the tenant of the **target call uuid** is not knowable — a gate here can only
check the *claimed* domain/extension against the token, which is what the two existing branches
already do for their own fields. Binding a uuid to a tenant needs whichever process ends up
consuming `callfsevents`; on this host that process does not exist, so there is nothing to wrap
on the consumer side today.

**(b) The recording road — `/opt/recording-control/recording_control.py`.**
The function is `Handler.do_POST` (the `/api/internal/recording-control/toggle` branch), helped by
`find_call(sip_call_id)`.
*Identity at that point:* **available on both sides, and not compared.** `verify_jwt(token)` returns
the caller's claims (HMAC-SHA256 against `JWT_SECRET` read out of
`/var/www/prod/default-api/.env`), and `find_call()` already returns the live channel's
`company_uuid` from `uuid_getvar <uuid> company_uuid`. The code then passes `company` only into the
`api_hangup_hook` upload command; it never checks it against the caller's claims. So this handler
is the one place on the host where a real uuid-to-tenant comparison is already technically possible.

## What is NOT known

- **Whether esl-manager is meant to run here at all.** It is absent from systemd *and* from
  `/root/.pm2/dump.pm2` (0 vs a control of 11 for fs-xml-api), which is consistent with "never
  installed on this host" rather than "installed and crashed". I found no migration note saying
  it was deliberately dropped or deliberately replaced. Unresolved.
- **Switch-side confirmation.** `docker logs mcm-freeswitch` yields 7 lines ever (container-start
  noise), FreeSWITCH's own log lives inside the container, and `/etc/freeswitch/log` does not exist
  on the host. So I could not prove *from the switch* that no `uuid_kill`/`uuid_transfer` arrived —
  only that no process on the host issues them. Reading inside the container needs `docker exec`,
  which is outside this trace's permitted commands.
- **No CDR evidence.** No database was queried, so I have not checked whether CDR rows show
  hangups attributed to a web-phone verb versus ordinary BYE.
- **No real call was placed**, per the read-only constraint. The verb path is therefore unproven
  in *both* directions by live traffic — and note `socket-api`'s log shows browsers currently
  failing the socket handshake at roughly one per second (`Unauthorized: invalid signature` /
  `session has been logged out`), so even a live attempt might fail before reaching the verb.
- **The served bundle mismatch is a fact but its cause is not.** The frontend on 104
  (`/var/www/web-portal/dist`, mtime 2026-09-25 11:04) emits only `call-hangup`,
  `add-call-conf` and `remove-call-conf`; the build on 215 (`/home/mycountrymobile-web/dist`) has
  transfer, park and the record toggle as well. Whether 104 is deliberately on an older portal
  build, or simply has not been updated, I cannot establish from files alone.
- **`call-manager-api`'s ESL keys.** `ESL_HOST/ESL_PORT/ESL_PASSWORD` are present in its `.env`
  and no ESL string is present in the deployed binary. Whether a newer build of that service is
  intended to use them (the repo source at `/opt/mcm-repos/call-manager-api` is a month newer than
  the binary) is unknown; I did not build or diff the source against the binary.
- **socket-api's `PRIVATE_CALL_SECRET`** has a hard-coded fallback baked into the deployed bundle,
  used to bypass the per-token connection limit and to mark `req.socketUser = {type:"transcribe"}`.
  Value withheld deliberately. Its blast radius is not part of this question and was not traced.

## No fix is proposed

This document deliberately stops at the trace. A scope decision is pending with the owner, and
nothing here should pre-empt it.
