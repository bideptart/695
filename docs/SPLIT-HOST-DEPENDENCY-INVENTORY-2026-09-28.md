# Split-Host Dependency Inventory — 104.131.68.96 (Unified-Backend)

Read-only inventory. Every fact below was pulled live from **104.131.68.96
(Unified-Backend)** via ssh alias `mcm-backend-new`, 28 Sep 2026. This is the
**current** runtime host. 104.194.8.181 (the old runtime) was never touched.
Nothing here proposes a target architecture — it only records what would break
if today's single host were split into five.

**No database was queried. No secret value is reproduced below** — one
verification step in this session (a MYSQL_DSN / MONGODB_URI grep with a
redaction regex that didn't match the connection-string format) briefly
printed two live credentials into my own tool output while gathering this
data. Those values do not appear in this document and were not reused; flagging
it here because the working agreement requires naming what didn't go clean.
Whoever owns those two credentials (MySQL user `mcmuser` on 127.0.0.1:3306,
and the DigitalOcean-managed Mongo `db-mdb-sfo3-13875`) should decide whether
that warrants rotation — same category as the September 19–20 incident in
memory, smaller blast radius (my own session log, not an external channel).

## Scan totals

- pm2 processes scanned: **27** running (all under `/var/www/prod/*` or `/opt/*`, none a git checkout — confirmed by `pm2 jlist` + `.git` presence check)
- 1 pm2 app referenced by leftover config but **not running**: `fs-configuration-manager` (`/opt/fs-configuration-manager/.env` exists with rotation history, but `pm2 describe` returns not-found and nothing owns its configured port 9012 — port 9002 in its old `.bak-preshim` env is now held by `callcenter-config-shim`, a different process). Dead-on-disk, included in "not determined" below, excluded from counts.
- systemd units scanned: **463** total (`systemctl list-units --all`), **196** of those are `.service` units; 9 are platform-relevant (kamailio, nats, mcm-livekit-sip, cdr-ingest.service+.timer, recording-upload.service+.timer, mcm-adminunified-allow.service+.path)
- docker containers scanned: **2** (`mcm-freeswitch`, `mcm-livekit-sip`), both `--network host`, neither has a bridge network — see §4
- nginx: 1 real vhost file (`sites-available/default`, unused catch-all) + 6 `conf.d/*.conf` files + `meet2.mycountrymobile.com.conf`, all read directly on 104.131.68.96

Control used throughout: every zero-result grep below was re-run for a known
hit in the same scope (e.g. `ENV_FILE` vs a random-looking `config.yaml` /
`.env.production` pattern) before being reported as absent. Two early full-tree
greps over `/opt /var/www/prod /root` timed out at 120s because they walked
`node_modules`, `.venv` and `.git` pack files; re-run with
`--exclude-dir={node_modules,.git,__pycache__,.venv}` they completed in
seconds. `/root/from121`, `/root/phone-695`, `/root/master-otp-rehearse` are
backup/rehearsal copies of old scripts, not live processes — hits inside them
are noted but not counted as dependencies.

---

## 1. Cross-service .env / config reads

| Consumer (104.131.68.96) | Reads | How | Owner | Breaks on split? |
|---|---|---|---|---|
| `/opt/cdr-ingest.py` (cdr-ingest.timer, every 60s) | `default-api`'s `.env` | hardcoded `ENV_FILE = "/var/www/prod/default-api/.env"` (line 79), reads `DB_*`, `JWT_SECRET`-adjacent vars | default-api | **yes** — needs default-api's DB creds and to be co-located with FreeSWITCH's CDR spool |
| `/opt/usage-meter.py` | `default-api`'s `.env` | same pattern, `ENV_FILE` hardcoded (line 42) | default-api | **yes** |
| `/opt/asr-transcript-link.py` | `default-api`'s `.env` | imports `cdr-ingest.py` as module (`ing.ENV_FILE`, `ing.load_env`) — transitive, not independently declared | default-api / metering | **yes** — inherits cdr-ingest's coupling, not previously documented as a separate consumer |
| `/opt/recording-control/recording_control.py` (recording-control pm2 app, port 9100) | `default-api`'s `.env` | hardcoded `ENV_PATH = "/var/www/prod/default-api/.env"`, reads `JWT_SECRET` (to verify tokens issued by default-api) and `DB_HOST` | default-api | **yes** — token verification breaks the moment JWT_SECRET diverges |
| `/opt/mcm-repos/metering/*.py` (cdr-ingest.py, usage-meter.py, cost-meter.py, charge-ledger.py — source twins) | same `ENV_FILE` pattern | git source tree mirroring the four `/opt` scripts above | default-api | same as above (this is the source twin, not a separate runtime dependency) |
| `/opt/mcm-adminunified-allow-sync` (triggered by `mcm-adminunified-allow.path`) | `/var/lib/mcm-admin-access/desired.json`, written by `default-api/dist/services/AdminPortalAccessService.js` | systemd `PathChanged=` watch on a file default-api writes; on change, tests and reloads the **local** nginx | default-api / nginx | **yes** — the watcher, the file, and nginx must all be on the same box or the allowlist stops applying |
| `/opt/fs-xml-api-1.2.5`, `/opt/fs-directory-manager`, `/opt/call-manager-api`, `/opt/queue-agent-service` | none of these read another live service's `.env` — each has its own `.env` | — | — | no (each is independently configured — see §7 for the DB creds they hold directly) |

No process reads a `config.yaml` or `.env.production` belonging to another
service (zero result, controlled against `package.json`/generic `.env` hits
which returned dozens — the pattern-matching itself works; the target is
genuinely absent). The only `config.yaml` reference is `mcm-livekit-sip`'s own
docker volume mount (`/etc/livekit/sip.yaml:/sip/config.yaml`), not
cross-service.

---

## 2. Literal 127.0.0.1 / localhost / 0.0.0.0 host:port pairs

All paired against `ss -ltnp` on 104.131.68.96. Credential-bearing values
(`DB_CONNECTION_STR`, `MYSQL_DSN`, `MONGODB_URI`, anything with `PASSWORD`/
`SECRET`/`KEY`/`TOKEN` in the var name) are redacted; only the var name and
whether it resolves local vs remote is reported.

| Literal | Found in | Listener confirmed by `ss -ltnp` | Breaks on split? |
|---|---|---|---|
| `127.0.0.1:3000` (`MAIN_API_URL`) | calendar-api, default-api, notification-api, security-api, sms-api, socket-api, socket-presence-api, tenant-api, video-api `.env` — 9 services | `node /var/www/p...` pid 1356031 = default-api | **yes**, 9-way |
| `localhost:3001`…`3022` (`SOCKET_API_URL`, `NOTIFICATION_API_URL`, `TENANT_API`, `SMS_API_URL`, `MEDIA_API_URL`, `MEET_API_URL`, `PHONE_API_URL`, `SECURITY_ALERT_API_URL`, `APP_BASE_URL`) | 8 of the `/var/www/prod` services, pointing at each other by literal port | each port confirmed to a distinct pm2 process (§ table below) | **yes** — every one of these is a same-box literal, none reads a hostname |
| `127.0.0.1:4222` (`NATS_SERVER` / `SERVER` / `NATS_URL`) | campaign-api, chat-api, contact-api, default-api, socket-api, socket-presence-api, video-api, call-manager-api, fs-xml-api (11 total incl. dead fs-configuration-manager) | `nats-server` pid 206263 on 127.0.0.1:4222 | **yes** — campaign-api explicitly documented (KNOWN) as NATS-dependent; this confirms 8 more consumers |
| `127.0.0.1:27017` (`TENANT_DB_HOST`) | campaign-api, contact-api, sms-api | `mongod` pid 501664 on 127.0.0.1:27017 | **yes** for these three — note this is a **different** Mongo from the one call-manager-api/fs-xml-api/queue-agent-service use (those hold a DigitalOcean-managed `mongodb+srv://` URI, already off-box and configurable) |
| `127.0.0.1:8021` (`FS_ESL_HOST`/`FS_ESL_PORT` in default-api; `ESLHOST`/`ESLPORT`/`FSSERVER` in esl-manager) | default-api, esl-manager | `freeswitch` pid 170680 (inside `mcm-freeswitch` container, `--network host`) | **yes** — ESL is TCP-reachable in principle, but nothing here uses a hostname, only the loopback literal |
| `127.0.0.1:3306` (MySQL, `MYSQL_DSN`, value not reproduced) | call-manager-api only | `mysqld` pid 501842 on 0.0.0.0:3306 (also externally reachable — see MySQL Workbench memory note) | **yes** for call-manager-api specifically — fs-xml-api and fs-directory-manager's `MYSQL_DSN` already point at a **remote** DigitalOcean MySQL host, confirmed by existence-check, not a same-box coupling |
| `127.0.0.1:6379` (`REDIS_URL`/`REDIS_HOST`) | security-api (`REDIS_URL`), campaign-api, contact-api, default-api (`REDIS_HOST`) | `redis-server` pid 503276 on 127.0.0.1:6379 | **yes**, 4-way |
| `127.0.0.1:9004` (`CALLBACK_URL`, `ROUTE_API_URL` in esl-manager) | esl-manager | `call-manager-api` pid 304658 on `*:9004` | **yes** |
| `localhost:9000/9001/9002/9006` (`HTTP_LISTEN_ADDR`) | fs-xml-api, fs-directory-manager, callcenter-config-shim, queue-agent-service | own listen addresses (not cross-service — each binds its own) | no, self-reference only |
| `127.0.0.1:8095` (ai2.mycountrymobile.com nginx `proxy_pass`) | nginx `conf.d/mcm-ai.conf` | `node` pid 311904 = chat-agent (`/opt/mcm-livekit/services/chat-agent`) | **yes** — nginx and chat-agent must stay together or the ai2 vhost 502s |
| `127.0.0.1:7880` | `conf.d/mcm-ai.conf` | `livekit-server` pid 1249758 on `*:7880`/`*:7881` | **yes** |
| `127.0.0.1:39001` | `conf.d/ucaas-lb.conf`, `ucaas2.mycountrymobile.com` `/socket.io/` location | not found in `ss -ltnp` output at time of scan — **not determined**, likely a process that had cycled; see "not determined" list |
| `127.0.0.1:4502` | `conf.d/ucaas-lb.conf`, `/captain-api/` location | not found in `ss -ltnp` — captain-api per memory notes runs on **215**, a different host entirely, so this proxy_pass may itself be cross-host already (or stale) — flagged, not resolved here |
| `127.0.0.1:4610` | `conf.d/status-monitor.conf` | `node` pid 897240 = status-monitor | **yes** |

---

## 3. Shared filesystem paths

| Path | Written by | Read by | Breaks on split? |
|---|---|---|---|
| `/opt/call-recordings` | FreeSWITCH (inside `mcm-freeswitch` container, mounted `-v /opt/call-recordings:/opt/call-recordings`) | `recording-control` (recording_control.py), `/opt/recording-upload.sh` (recording-upload.timer), `cdr-ingest.py`/metering tree, `fs-xml-api-1.2.5/voicemail_inbox.py`, `esl-manager` (ASR controller), `default-api/dist/services/RetentionSweepService.js` | **yes** — 6+ consumers of a directory the switch container writes into; splitting the switch off this host orphans every one of them unless the path becomes a network mount |
| `/etc/freeswitch` | operator / patch scripts (host filesystem) | mounted straight into `mcm-freeswitch` (`-v /etc/freeswitch:/etc/freeswitch`) | **yes** — dialplan/config edits on the host apply to the container only because they share this bind mount |
| `/var/lib/mcm-admin-access/desired.json` | default-api (`AdminPortalAccessService.js`) | `mcm-adminunified-allow.path`/`.service` (nginx reload) | **yes**, see §1 |
| `/run/mysqld/mysqld.sock`, `/tmp/mongodb-27017.sock` | mysqld, mongod | any local client using the unix-socket connection form instead of TCP | **only-if** a consumer's DSN uses the socket path rather than `127.0.0.1:port` — not confirmed either way from `.env` values (redacted); worth a follow-up check that doesn't require printing values, e.g. `grep -c 'unix(' <dsn-file>` |
| `/run/kamailio/kamailio_ctl` | kamailio | local `kamctl`/`kamcmd` tooling only (not seen used by any of the 27 pm2 apps) | no evidence of app-level dependency |

---

## 4. Unix sockets and docker networking

- Both containers (`mcm-freeswitch`, `mcm-livekit-sip`) run `--network host` — **not** bridge networking, so there is no docker-network hop to inventory; they behave as same-box processes for every port and socket purpose. This means a split that moves either container elsewhere loses every `127.0.0.1` reference into it (ESL 8021, SIP 5060/5080/5066, event socket, LiveKit SIP 6060) — all of §2's FreeSWITCH-related rows.
- No container reaches another container by docker-internal DNS; no container reaches a host service through a bridge gateway IP. The coupling is entirely through shared host network namespace and shared bind mounts (§3), which is a stronger, not weaker, same-box assumption than typical docker networking.
- MySQL (`mysqld`) listens on `0.0.0.0:3306`, reachable off-box already (per the MySQL Workbench memory note — firewalled to named IPs). This one is **not** a same-box assumption; it is already a configurable, network-reachable dependency.

---

## 5. Cron / systemd timers assuming a co-located service

| Timer/cron | Assumes | Breaks on split? |
|---|---|---|
| `cdr-ingest.timer` → `cdr-ingest.service` (every 60s) | default-api's `.env`, MySQL, and FreeSWITCH's CDR spool all on this host | **yes** |
| `recording-upload.timer` → `recording-upload.service` (every 5 min) | runs **after** `cdr-ingest.service` (`After=cdr-ingest.service` in the unit) — resolves company from the CDR cdr-ingest already processed; also needs `/opt/call-recordings` | **yes** — ordering dependency, not just data dependency |
| `mcm-adminunified-allow.path` | local nginx + local file from default-api | **yes**, see §1 |
| root crontab: `mcm-code-backup.sh` (every 2h), `gdrive-db-backup.py` (22:00) | reads this host's own code/DB — scope not fully traced (script contents not read; out of scope for a read-only pass without knowing their target) | **not determined** |
| `/etc/cron.d/mcm-db-backup` (21:30) | matches the "DB backup on 181" memory pattern in cadence; on **this** host presumably backs up this host's MySQL/Mongo | **not determined** — didn't read the script; flagging because a stale assumption here (backing up a DB that moved) is exactly the failure mode the owner's memory notes describe elsewhere |

---

## 6. Nginx proxy_pass → upstream map

All confirmed on 104.131.68.96 from `/etc/nginx/conf.d/*.conf` and `sites-available/meet2...`:

| server_name | proxy_pass | Upstream (pm2/docker) |
|---|---|---|
| api2.mycountrymobile.com | `127.0.0.1:3000` (4 locations), `127.0.0.1:9100` | default-api, recording-control |
| socket2.mycountrymobile.com | `127.0.0.1:3003` | socket-api |
| ucaas2.mycountrymobile.com | `127.0.0.1:39001` (`/socket.io/`), `127.0.0.1:4502` (`/captain-api/`) | not resolved to a live listener in this scan — see "not determined" |
| admin-ucaas2.mycountrymobile.com | none — static `root /var/www/admin-portal/dist`, IP-gated by `$mcm_restricted_allow` | n/a (static SPA) |
| ai2.mycountrymobile.com | `127.0.0.1:8095` (×3 locations incl. websocket), `127.0.0.1:7880` | chat-agent, livekit-server |
| db-ucaas2.mycountrymobile.com | no `proxy_pass` found in the grepped lines — likely static or a location block outside the grep pattern; **not determined**, would need a full read of `db-ucaas.conf` |
| status.mycountrymobile.com | `127.0.0.1:4610` | status-monitor (matches memory note) |
| meet2.mycountrymobile.com | `http://prosody`, `http://$prosody_node`, `http://127.0.0.1:8888` (jitsi/prosody stack) | prosody (not in the 27 pm2 apps — separate stack, likely its own containers; not inventoried in this pass, out of the stated KNOWN scope) |

---

## 7. Secrets shared across services (NAMES only)

| Env var name | Services holding it | Risk if hosts diverge |
|---|---|---|
| `PRIVATE_CALL_SECRET` | campaign-api, chat-api, default-api, security-api, tenant-api, esl-manager — **6 services** | any HMAC/signature check between these breaks the moment one host's copy drifts from another's |
| `JWT_SECRET` | default-api only, by this name. `esl-manager` holds `JWT_SECRET_KEY` (different name) — **not confirmed** to be the same secret; recording-control reads `JWT_SECRET` directly out of default-api's `.env` (§1), so recording-control's copy is default-api's, not independent | recording-control is the concrete case already flagged in the KNOWN section; esl-manager's `JWT_SECRET_KEY` needs a values-safe equality check to know if it's the same secret under a different name (not done here — would require comparing hashes, not values) |
| `TENANT_DB_PASSWORD` / `TENANT_DB_USERNAME` / `TENANT_DB_HOST` | campaign-api, contact-api, sms-api | 3-way — all three must agree with each other and with the Mongo instance they point at (127.0.0.1:27017, confirmed local) |
| `REDIS_PASSWORD` | campaign-api, contact-api, default-api | 3-way, paired with the local Redis at 127.0.0.1:6379 |
| `DNC_API_KEY` / `DNC_URL` | campaign-api, default-api | 2-way |
| `MYSQL_DSN` (var name only) | call-manager-api, fs-xml-api, fs-directory-manager — **different values**, only call-manager-api's is local (§2) | not a shared-secret risk since the values already differ; listed for completeness |

---

## 8. Reading another service's pm2/systemd state

- `/opt/status-monitor/server.js` (status-monitor pm2 app) shells out via Node `child_process.spawn` and reads `pm2 jlist` output directly (`fleet.pm2`, `pm2ByName`, `EXPECTED_PM2_APPS` in the source) to report every other pm2 app's online/restart state, plus what looks like a git-ahead check per app (`pm2-chip`, `ahead` fields). This is the concrete case behind the "Status page app" memory note. **Same-box assumption**: it can only see `pm2 jlist` for processes on the box it runs on — split any service off this host and status-monitor stops seeing it entirely unless it grows a remote-check mode.
- No other service was found invoking `pm2`, `systemctl`, or `docker exec` against another service's name (checked by grepping for `pm2`/`systemctl`/`docker exec` across the same `/opt` and `/var/www/prod` scope used elsewhere — only status-monitor and the AdminPortalAccessService/nginx-reload pair in §1 do this).

---

## Top 10 hardest couplings

1. **`/opt/call-recordings`** — FreeSWITCH (container) writes; recording-control, cdr-ingest, recording-upload.sh, esl-manager, fs-xml-api's voicemail_inbox.py, and default-api's RetentionSweepService all read/write it. Six-plus consumers of one directory with no network path between them today.
2. **`recording-control` + `cdr-ingest.py` + `usage-meter.py` + `asr-transcript-link.py`** all hardcode `/var/www/prod/default-api/.env` as their config source — four processes with zero independent configuration, entirely dependent on default-api's literal path.
3. **`PRIVATE_CALL_SECRET`** shared verbatim across 6 services (campaign-api, chat-api, default-api, security-api, tenant-api, esl-manager) — the widest single-secret fan-out found.
4. **9-way `MAIN_API_URL=http://127.0.0.1:3000`** — nine services hardcode default-api's loopback address; none use a hostname.
5. **11-way local NATS (`127.0.0.1:4222`)** — campaign-api's NATS dependency was already KNOWN; this confirms 8 more consumers (chat-api, contact-api, default-api, socket-api, socket-presence-api, video-api, call-manager-api, fs-xml-api).
6. **`mcm-freeswitch` and `mcm-livekit-sip` containers run `--network host`**, not bridge — every loopback dependency into FreeSWITCH (ESL 8021, SIP ports, event socket) and LiveKit assumes the container stays on this exact host, not just "some host reachable by DNS."
7. **`/var/lib/mcm-admin-access/desired.json` → systemd path unit → local nginx reload** — a three-party same-box chain (default-api writes, systemd watches, nginx reloads) with no step configurable to a remote target today.
8. **`recording-control` reads `JWT_SECRET` straight out of default-api's `.env`** to verify tokens default-api issued — this is the specific KNOWN item, confirmed at `recording_control.py` lines 21/39/275-276.
9. **status-monitor's dependency on local `pm2 jlist`** — its entire fleet view goes blind for any service moved off this host, silently (no error, just a missing row) unless someone updates `EXPECTED_PM2_APPS` and gives it a remote-check path.
10. **Two different Mongo instances answer to similarly-named env vars** (`TENANT_DB_HOST=127.0.0.1:27017` for campaign-api/contact-api/sms-api vs a DigitalOcean-managed `MONGODB_URI` for call-manager-api/fs-xml-api/queue-agent-service) — easy to assume they're the same database when planning a split; they are not.

---

## Not determined

- `127.0.0.1:39001` and `127.0.0.1:4502` (ucaas2.mycountrymobile.com's `/socket.io/` and `/captain-api/` proxy targets) — no listener found on those ports in the `ss -ltnp` snapshot taken during this scan. Captain admin API is documented elsewhere as living on host **215**, so `4502` may already be a cross-host proxy (would need the actual DNS/IP target confirmed, not assumed from the port number alone) — genuinely not resolved here, not guessed.
- `db-ucaas2.mycountrymobile.com`'s nginx block — no `proxy_pass` line matched; needs a full read of `conf.d/db-ucaas.conf` rather than the targeted grep used here.
- Root crontab (`mcm-code-backup.sh`, `gdrive-db-backup.py`) and `/etc/cron.d/mcm-db-backup` — script contents not read, so their actual same-box assumptions (what they back up, where to) are unconfirmed.
- Whether `esl-manager`'s `JWT_SECRET_KEY` is the same value as default-api's `JWT_SECRET` — cannot be determined without comparing values, which this scan's rules forbid printing; would need an equality check run on-host (e.g. `diff <(...) <(...)` reporting only match/no-match) rather than a value dump.
- Unix-socket vs TCP usage for MySQL/Mongo by any of the 27 pm2 apps — not distinguished in this pass; the `.env` values that would show a `unix()` DSN form were the ones I stopped short of dumping after the redaction failure in §-preamble.
- The `meet2.mycountrymobile.com` / prosody / jitsi stack's process ownership (pm2? separate systemd? separate containers?) — out of the KNOWN scope given (27 pm2 apps, default-api/campaign-api/socket-api/recording-control/esl-manager/FreeSWITCH/Kamailio/MySQL/MongoDB/NATS/Redis), not inventoried here.
- `recorder-portal` directory under `/var/www/prod` is empty (no files) — not a live dependency, but its presence alongside 17 populated service directories is unexplained.
