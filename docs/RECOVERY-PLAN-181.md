# Recovery plan — server 104.194.8.181

**Date:** 2026-09-18
**Author:** VoIP Engineer
**Status:** PLAN ONLY. Nothing was changed, copied or backed up on any host during
this work. Execution needs the owner's approval, separately.

---

## 0. Where the evidence came from

Everything below was gathered **read-only over SSH as root on
`104.194.8.181`**, identified behaviourally before anything was trusted:

```
hostname                 -> reliablesite
hostname -I              -> 104.194.8.181 172.17.0.1 172.18.0.1
uptime                   -> up 13 days
docker ps                -> mcm-freeswitch (safarov/freeswitch) Up 8 days (healthy)
fs_cli -x 'show channels'      | tail -1  -> 16 total.     <- live calls in progress
fs_cli -x 'show registrations' | tail -1  -> 1 total.
```

A small number of facts came from **134.119.214.215** ("215", the repo host) —
the git state of `/home/ucaas/mycountrymobile-web`. Those are labelled `[215]`.

**`142.93.121.121` is retired and was not touched.** No evidence here comes from it.

Commands used on 181: `ls, stat, find, du, df, grep, wc, ss, ps, systemctl,
journalctl, docker inspect/diff/exec, git -C … (read-only subcommands), mysql
SHOW/SELECT on information_schema, getent`. No file written, no service
restarted, no call placed, no customer recording, voicemail or call audio opened.

**Method note.** Every "there is none" claim below is paired with a control — the
same search finding something known to be present. A zero with no control is not
reported as an absence.

---

## 1. The headline

Three things make 181 far more dangerous than "the box the switch runs on":

1. **The databases are ON 181.** MySQL 8.4.11 and MongoDB 8.0.30 both listen on
   `127.0.0.1` on this box, and **every** database connection from every
   application process on the box goes to localhost. There is no managed or
   remote database. The customer data and the switch share one disk.
2. **The source code of most of the running API tier does not exist anywhere.**
   `/var/www/prod/default-api` runs 490 compiled `.js` files and has **no `src/`
   directory at all**. Eleven more services are the same. They cannot be rebuilt
   from source, because the source is not on the box and not in any repo.
3. **181 has not rebooted since 5 September** — five days *before* the migration
   that installed the current service stack. The boot path has never been
   exercised as it stands, and three units are configured in ways that say it
   will not come back cleanly.

And the two answers the platform map asked for:

| Question the map listed as UNVERIFIED | Answer | Evidence |
|---|---|---|
| **Does Kamailio run on 181?** | **YES.** Kamailio 6.0.7, Ubuntu package, native (not Docker). It is the **public SIP edge**; FreeSWITCH is behind it on localhost only. | Section 3.2 |
| **Where are the databases?** | **On 181 itself**, at `127.0.0.1:3306` (MySQL) and `127.0.0.1:27017` (MongoDB), plus Postgres and Redis. | Section 3.7 |

---

## 2. If 181 died right now

Calls stop. The public API stops. The customer web app stops (its API and
websocket are here). And **the customer data is gone**, except for a 7-day-old
partial dump that is stored on the same disk.

That last clause is the difference between an outage and an extinction event.

---

## 3. Inventory — what makes 181 what it is

### 3.1 FreeSWITCH

| Item | Where it lives | Size | In git / off-box? | Recoverable if lost? |
|---|---|---|---|---|
| Container image | `safarov/freeswitch:latest`, image ID `b31c743f4c91`, digest `sha256:b31c743f4c91…8ffc6`, built 2025-05-17 | 382 MB | Public registry | **Only if the digest is written down.** The tag is `latest` and mutable — pulling `safarov/freeswitch` tomorrow does **not** give you this image |
| Container run recipe | `/opt/freeswitch-mods/recreate-freeswitch.sh` (2,462 B, mode `-rwx------`) | 2 KB | **NO** | This is the only `docker create` recipe on the box. There is no compose file for FreeSWITCH |
| Config tree | `/etc/freeswitch` (host bind-mounted into the container) | 422 MB total; **9.5 MB / 160 files excluding sounds** | **NO** | Not without the files |
| Lua scripts | `/etc/freeswitch/scripts` (77 files) + 22 at `/etc/freeswitch` top level | 8.7 MB | **NO** | No |
| `callcenter-queue.lua` | `/etc/freeswitch/scripts/callcenter-queue.lua` | **104 KB**, with 27 `.bak-*` versions beside it | **NO** | No. This is the queue engine and its entire version history is same-disk `.bak` files |
| Sofia / SIP profiles | `/etc/freeswitch/autoload_configs/sofia.conf.xml` (+ 8 `.bak` copies) — profiles `internal` (127.0.0.1:5066), `external-carrier` (127.0.0.1:5080), `inbound` (127.0.0.1:4066) | 336 KB dir | **NO** | No |
| Gateways | **One only**: `internal::127.0.0.1 → sip:sipmedia@127.0.0.1`, state NOREG. Carriers are **not** sofia gateways — outbound legs are built at call time as `sofia/external-carrier/%s@%s` (`dialplan_service.py`, 4 occurrences), with the carrier host resolved from the database | — | **NO** | **No — and this means outbound carrier routing needs the database to work at all** |
| Dialplan (`directory` is empty) | Served live over `mod_xml_curl` from `http://localhost:9000/v1/dialplan`, `:9001/v1/directory`, `:9002/v1/configuration` (`autoload_configs/xml_curl.conf.xml`) | — | — | The dialplan is **not a file**; it is generated per call by fs-xml-api |
| Sounds / prompts | `/etc/freeswitch/sounds` — `music` 229 MB, **`mcm` 128 MB**, `en` 25 MB, `ivr` 14 MB | 412 MB | **NO** | `en` and `music` are stock and re-downloadable. **`mcm` (128 MB) is custom and would be lost** |
| Container-internal modification | `mod_audio_stream.so` + 3 `libevent` `.so` files were `docker cp`'d into the **writable layer** (`docker diff` shows them as added under `/usr/lib/freeswitch/mod/` and `/usr/lib/x86_64-linux-gnu/`). `fs_cli -x 'module_exists mod_audio_stream'` → `true` | 161 MB writable layer | Source files on host at `/opt/freeswitch-mods/` | **Yes**, via `recreate-freeswitch.sh` — provided that script survives |
| Switch runtime state | `/var/lib/freeswitch/db` **inside the container**, not bind-mounted: `core.db`, `sofia_reg_internal.db`, `sofia_reg_external-carrier.db`, `sofia_reg_inbound.db`, `call_limit.db`, `fifo.db` | 1.7 MB | **NO** | Registrations rebuild themselves when phones re-register. Acceptable loss |

**Live proof the switch is here and working:** `sofia status` → 3 profiles
RUNNING; `show channels` → 16; `show registrations` → 1.

### 3.2 Kamailio — CONFIRMED PRESENT ON 181

The platform map recorded this as "Assumed 181 alongside FreeSWITCH. **Not
checked.**" It is now checked. **It runs here, natively, not in Docker.**

Six independent tests, each with a control:

| Test | Kamailio | Control (same command) |
|---|---|---|
| `which kamailio kamctl kamcmd` | `/usr/sbin/kamailio`, `/usr/sbin/kamctl`, `/usr/sbin/kamcmd` | `which docker python3` → both found |
| `dpkg -l \| grep -ci kamailio` | **8** packages | `grep -ci docker` → 5 |
| `systemctl list-unit-files \| grep -ci kamailio` | **3** units | `grep -ci docker` → 8 |
| `ls -d /etc/kamailio` | exists | `ls -d /etc/freeswitch` → exists |
| `ps -eo comm,pid,args \| grep -ci kamailio` | **30** lines, 26 processes | `grep -ci freeswitch` → 5 |
| `docker ps -a \| grep -ci kamailio` | **0** — it is *not* containerised | `grep -ci freeswitch` → 1 |

Behavioural confirmation, not just installation:

```
systemctl status kamailio  -> active (running) since Tue 2026-09-15 09:09:15 UTC; 3 days
kamailio -v                -> version: kamailio 6.0.7 (x86_64/linux)
main config                -> /etc/kamailio/main.cfg  (-m 128 -M 64)
kamcmd core.uptime         -> uptime: 295775 s
kamcmd sl.stats            -> 200: 14786   403: 108   404: 265      <- real SIP traffic
kamcmd dispatcher.list     -> SET 1 -> sip:127.0.0.1:5066  FLAGS AP
```

**And this is the architectural fact the map was missing:**

```
ss -lntp / -lnpu:
  0.0.0.0:5060   UDP + TCP   kamailio     <- the PUBLIC SIP port
  0.0.0.0:5061   TLS         kamailio     <- public SIP-TLS
  127.0.0.1:5080             freeswitch   <- localhost ONLY
```

**Kamailio is the front door for all SIP. FreeSWITCH is not reachable from the
internet at all.** Kamailio's dispatcher forwards to `127.0.0.1:5066`, which
`sofia status` shows is the FreeSWITCH `internal` profile. Any rebuild that
restores FreeSWITCH but not Kamailio produces a switch that no phone can reach.

| Kamailio item | Where | Size | In git? |
|---|---|---|---|
| `main.cfg`, `kamailio.cfg` (28.9 KB), `include/routing.cfg` (16.9 KB, 465 lines), `include/modules.cfg`, `config.cfg`, `logging.cfg`, `ratelimit.cfg`, `tls.cfg`, `dispatcher.list`, `regex_groups`, `user.allow/deny`, `kamctlrc`, `sql/` | `/etc/kamailio` (33 files) | **388 KB total** | **NO** |
| `kamailio.db` (SQLite) + 2 `.bak` copies | `/etc/kamailio/kamailio.db` | 20 KB | **NO** |
| TLS cert + key | `/etc/kamailio/fullchain.pem`, `/etc/kamailio/privkey.pem` | 5 KB | **NO** — and see the security note in §6 |
| `kamailio-live-calls` service | `/opt/kamailio-live-calls/` (Python, `kamailio-live-calls.service`) | 516 KB | Local git repo, **no remote** |

### 3.3 fs-xml-api — the live dialplan service

This is the single most important piece of switch logic on the platform, because
the dialplan is not a file — it is generated per call by this service.

```
/etc/systemd/system/fs-xml-api.service
  Type=simple  Restart=always  RestartSec=5
  WorkingDirectory=/opt/fs-xml-api-1.2.5
  EnvironmentFile=/opt/fs-xml-api-1.2.5/.env
  ExecStart=/usr/bin/python3 /opt/fs-xml-api-1.2.5/dialplan_service.py
  After=network.target nats-server.service
```

| Item | Detail |
|---|---|
| `dialplan_service.py` | **280 KB, 6,389 lines**, plus `dialplan_service.candidate.py` and 4 dated `.bak-*` copies |
| Repo | `/opt/fs-xml-api-1.2.5/.git` — **1 commit** ("Baseline: live files as running on 104, 13 Sep 2026"), **0 remotes**, **35 dirty files** |
| Companion services | `fs-directory-manager` (:9001), `fs-configuration-manager` (:9002), `callcenter-config-shim`, `esl-manager` (ESL on :8021), `queue-agent-service`, `call-manager-api` |

### 3.4 The API runtime and how it starts

**pm2, not systemd** for the applications; systemd only for the switch-side helpers.

- `pm2 jlist` → **30 apps**, all `online`, all running as `root`.
- Resurrect file `/root/.pm2/dump.pm2` — 135 KB, last saved 2026-09-18 13:47.
- `/var/www/prod` is **37 GB** across 25 application directories.
- One pm2 app runs from root's home: **`captain-api` → `/root/captain-api-py`**,
  270 MB, 130 `.py` files, **no `.git` at all**.

**And this is the finding that matters most for recovery.** The git repo at
`/var/www/prod` (`origin git@github.com:bideptart/unified2_backend.git`, HEAD
`6f7a597` 2026-08-30 "Initial import: api2 application tier (secrets excluded)")
**tracks 524 files but almost no application source**:

```
git ls-files default-api/src   -> 0
git ls-files default-api/dist  -> 0
git ls-files default-api       -> 96   (68 migrations, 22 public, package.json, config, swagger)
```

Per-directory tracked file counts: 14 of the 25 app directories track exactly
**1** file. Nine track **zero** and are wholly untracked: `ai-central-consumer`,
`billing-identity-consumer`, `campaign-identity-consumer`, `composio-connector`,
`espocrm-connector`, `msteams-connector`, `odoo-connector`,
`pbx-identity-consumer`, `video-identity-consumer`. All nine are running under
pm2 right now.

Worse — **the TypeScript source does not exist on the box either**:

| Service | `src/*.ts` | `dist/*.js` | `src/` exists? |
|---|---|---|---|
| **default-api** | **0** | **490** | **NO** |
| calendar-api | 0 | 1 (a 265 KB bundle) | NO |
| campaign-api | 0 | 1 | NO |
| chat-api | 0 | 1 | NO |
| crm-integration-api | 0 | 1 | NO |
| media-api | 0 | 1 | NO |
| notification-api | 0 | 1 | NO |
| sms-api | 0 | 1 | NO |
| socket-api | 0 | 1 | NO |
| socket-presence-api | 0 | 1 | NO |
| video-api | 0 | 1 | NO |
| recorder-portal | 0 | 3 | NO |
| tenant-api | 97 | 100 | yes |
| contact-api | 59 | 2 | yes |
| security-api | 29 | 1 | yes |

Control for that block of zeros:

```
find / -xdev -path "*default-api*"  -name "*.ts" | grep -v node_modules | grep -v '\.d\.ts' | wc -l  -> 0
find / -xdev -path "*tenant-api/src*" -name "*.ts" | grep -v node_modules                   | wc -l  -> 278
```

Same filesystem, same command shape: 278 for a service that has source, 0 for
one that does not. **The zero is real.**

`[215]` The rescue branch `rescue/deployed-source` holds 3,415 files including
**95** paths under `default-api/src` and 259 mentioning `default-api`. That is a
partial rescue of hand-modified files. It is **not** the 490-file application.

### 3.5 The recording pipeline

| Item | Where | Size / count | Off-box? |
|---|---|---|---|
| Sweeper | `/opt/recording-upload.sh`, 12,736 B, mtime 2026-09-13 13:18, + 2 `.bak` | 16 KB | **NO** |
| Timer | `/etc/systemd/system/recording-upload.{service,timer}` — `Type=oneshot`, every 60 s, enabled + active | 500 B | **NO** |
| Call recordings on disk | `/opt/call-recordings/tmp` | 14 MB, 21 stranded `.wav` | The uploaded ones are in Wasabi |
| CDR XML | `/opt/call-recordings/cdr` | **359 MB, 17,772 files** | **NO** — but mostly re-derivable, they are ingested into the DB |
| Voicemail audio | `/opt/call-recordings/storage/voicemail/default/<company_uuid>/` | **750 MB, 465 `.wav` across 19 companies** | **Partly.** 399 `.uploaded` markers vs 465 `.wav` → **66 voicemails exist only on this disk** |
| Working today? | `journalctl -u recording-upload.service --since today \| grep -c "OK — stored and linked"` → **124** (control: 102,827 total lines for the unit today) | | |

Note the voicemail design (documented at `/opt/recording-upload.sh:163-171`): the
`.wav` is **deliberately kept on disk** because the phone-side mailbox reads it
from there. So even for the 399 that are uploaded, losing 181 loses the mailbox
the caller's phone dials into.

### 3.6 systemd, timers, cron, nginx, TLS, firewall

**32 unit files in `/etc/systemd/system`**, of which these are locally authored
and carry production behaviour: `fs-xml-api`, `fs-directory-manager`,
`fs-configuration-manager`, `callcenter-config-shim`, `esl-manager`,
`queue-agent-service`, `call-manager-api`, `kamailio-live-calls`,
`nats-server`, `ws-contact-reaper`, `pm2-root`, `recording-upload.{service,timer}`,
`cdr-ingest.{service,timer,path}`, `asr-transcript-link.{service,timer}`,
`usage-meter.{service,timer}`, `mcm-adminunified-allow.{path,service}`,
`redis`, `iptables`/`ip6tables`. Total `/etc/systemd/system` = **168 KB**.

**Cron: effectively unused.** `crontab -l` → "no crontab for root". `/etc/cron.d`
holds only `certbot`, `e2scrub_all`, `sysstat`; `/etc/cron.daily` only distro jobs.

**Three units will not survive a reboot as configured:**

| Unit | State | Consequence on reboot |
|---|---|---|
| `nats-server.service` | **`disabled`**, but `active (running)` since 10 Sep | NATS is the message bus behind every `*-identity-consumer` and `*-outbox-dispatcher`. **It would not start.** |
| `pm2-root.service` | `enabled`, but **`inactive (dead)`** while 30 apps run | The pm2 daemon was started outside systemd. On boot systemd would start it and resurrect from `dump.pm2` — plausible, but **unproven**, and the dump is a point-in-time snapshot, not the live set |
| `fs-module-swap.timer` | **transient**, in `/run/systemd/transient/` | Vanishes on reboot. It runs `/opt/freeswitch-mods/recreate-freeswitch.sh` and was triggered at 18:30 today, waiting for an idle switch |
| `cdr-ingest.path` | **`failed`** (unit-start-limit-hit) since 18 Sep 05:49 | Already broken; the 10-second `cdr-ingest.timer` is carrying it |

**nginx 1.24.0** — active, listening on 0.0.0.0:80 and :443, and it is the
**reverse proxy for nine public hostnames**, not just the Jitsi one in
`sites-enabled`:

```
nginx -T -> server_name: api2, socket2, ucaas2, ai2, admin-unified,
            admin-ucaas2, db-ucaas2, meet2, status  (.mycountrymobile.com)
/etc/nginx = 344 KB, 43 files.
/etc/nginx/conf.d/ucaas-lb.conf = 16,771 B  (+ 9 dated .bak copies)
```

**TLS: 5 Let's Encrypt lineages** in `/etc/letsencrypt/live` (308 KB total),
renewed by `certbot.timer`:

| Certificate | Expires |
|---|---|
| `api2.mycountrymobile.com` | 2026-11-23 |
| `ai2.mycountrymobile.com` | 2026-11-24 |
| `sip2.mycountrymobile.com` | 2026-11-26 |
| `meet2.mycountrymobile.com` | 2026-12-06 |
| `status.mycountrymobile.com` | 2026-12-06 |

**Firewall:** iptables with a custom `MCM-APP-PORTS` chain (7 rules), persisted
to `/etc/iptables/rules.v4` (2,236 B) and `rules.v6` (835 B) via
`netfilter-persistent`. `ufw` is not installed.

**DNS — and this is a recovery constraint, not a detail:**

```
api2, socket2, ai2, ucaas2, admin-unified  -> 2606:4700:…  (Cloudflare)
sip2.mycountrymobile.com                   -> 104.194.8.181   (direct)
meet2, status                              -> 104.194.8.181   (direct)
```

The HTTP names sit behind Cloudflare and can be re-pointed at a new origin in
minutes. **`sip2` points straight at the IP.** SIP cannot be proxied through
Cloudflare, so a rebuild on a different address requires a DNS change that every
registered handset and every carrier must follow — see §5 step 9.

### 3.7 Databases — they are ON THIS BOX

This was the platform map's second open question, and the answer materially
worsens the risk.

Established from the **running processes**, not from a file on disk:

```
ss -tnp | grep pid=489869            (default-api, the running API)
  -> ESTAB 127.0.0.1:* -> 127.0.0.1:3306    (MySQL)
  -> ESTAB 127.0.0.1:* -> 127.0.0.1:27017   (MongoDB)

ss -lntp:
  127.0.0.1:3306    mysqld    pid 390625     MySQL 8.4.11
  127.0.0.1:27017   mongod    pid 390076     MongoDB 8.0.30
  127.0.0.1:5432    postgres  pid 381108     (pgvector/pgvector:pg16, docker)
  127.0.0.1:6379    redis     pid 381251
```

And the control that proves there is no remote database anywhere:

```
ss -tn state established '( dport = :3306 or dport = :5432 or dport = :27017 )'
   | awk 'NR>1 {print $4}' | grep -v '^127\.0\.0\.1'   ->  (empty)
control: total established connections on the box  ->  1216
```

1,216 established connections exist, so the socket listing works; **not one
database connection leaves the machine.**

| Store | Location | Size |
|---|---|---|
| MySQL 8.4.11 | `/var/lib/mysql` | **2.5 GB** |
| MongoDB 8.0.30 | `/var/lib/mongodb` | **557 MB** |
| PostgreSQL (pgvector, docker) | volume `floatchat-git_postgres_data` | — |
| Redis | `redis:alpine` + `redis/redis-stack-server` containers, and host redis | — |

MySQL holds **87 databases**: the central `mycountrymobile_db` (134 MB, 84
tables) plus **82 per-tenant `mcm_<epoch>` databases**, one per customer company.

MongoDB database names could not be listed — `listDatabases` requires
authentication and I did not go looking for credentials. Size on disk (557 MB)
and the fact that the API holds live connections to it are established; the
schema is not.

### 3.8 Everything else in `/opt` that is state rather than stock

`/opt` is **397 MB of bespoke code** (excluding recordings, Google, Jitsi,
LiveKit and DigitalOcean agents). Highlights:

| Item | Size | Backed up? |
|---|---|---|
| `cdr-ingest.py` | **82 KB**, plus **30** dated `.bak-*` copies and `-v2/-v3/-v4` variants | **NO** |
| `esl-manager` | 198 MB | local git, **no remote**, 19 dirty |
| `fs-configuration-manager` | 58 MB | **no git at all** |
| `mcm-livekit` | 445 MB; `configs/livekit.yaml`, `livekit-sip.yaml`, `deploy/docker-compose.yml`, `secrets/.env` (30 keys) | **NO** |
| `usage-meter.py`, `asr-transcript-link.py`, `call-transcribe.py`, `voicemail-process.py`, `transcode.py`, `carrier-trunk-watchdog.sh`, `test-outbound-trunk.sh`, 6 `backfill-*.py` | small, many | **NO** |
| `did-inventory`, `sip-probe`, `recording-control`, `ws-contact-reaper`, `status-monitor`, `call-json-cdr` | small | **NO** |

### 3.9 Secrets — 127 `.env` files, none in any off-box copy

Counted, never opened for their values:

- **127** `.env` / `.env.*` files under `/var/www/prod` and `/opt`.
- Largest: `/var/www/prod/default-api/.env` — **87 keys**;
  `crm-integration-api/.env` — 40; `sms-api/.env` — 37;
  `/opt/mcm-livekit/secrets/.env` — 30; `/opt/esl-manager/.env` — 21.
- The `unified2_backend` repo's own commit message says "**secrets excluded**",
  so none of these is in that repo.

**The object-storage credentials are themselves only on this box.**
`/var/www/prod/media-api/.env` (8 keys) holds `WASABI_ENDPOINT`,
`WASABI_BUCKET`, `WASABI_BUCKET_REGION`, `WASABI_KEYS`, `WASABI_SECRETS`.
Wasabi is the *one* place recordings and voicemail already live off-box — and the
key to that door is stored only behind the door that burns down.

---

## 4. SAFE vs LOST

### Already safe (named, with the copy's location)

| Item | Where the off-box copy is | How good |
|---|---|---|
| Uploaded call recordings | Wasabi object storage, prefix `<company_uuid>/recording/<file>`. 666 uploaded and linked in 14 days, 124 today | Good — **but the credentials to reach it are only on 181** (§3.9) |
| Uploaded voicemail audio | Same, 399 of 465 files carry an `.uploaded` marker | Partial — 66 files have no marker |
| Frontend + patch sources | `[215]` GitHub `origin`, branch `rescue/deployed-source`, 3,415 files. Proven restorable OID-for-OID on 18 Sep | Good, and restore-tested |
| `default-api` migrations, `public/`, `package.json`, `config`, swagger | GitHub `bideptart/unified2_backend` (96 files under `default-api`) | Real but thin |
| `tenant-api` source (318 files), `contact-api` (61), `security-api` (30) | Same repo | Good |
| Base container images | Public registries — **only if pinned by the digests in §7** | Conditional |
| Ubuntu 24.04 + package list | Reinstallable (`dpkg` list is not captured anywhere; see §7) | Conditional |

### Would be LOST

Anything I could not prove has an off-box copy is in this column.

| Lost | Size | Why it hurts |
|---|---|---|
| **MySQL: 87 databases, 82 of them per-tenant** | 2.5 GB | Every customer, every extension, every DID, every call record, every invoice. **Outbound carrier routing reads from here at call time — without it nothing dials out** |
| **MongoDB: all of it** | 557 MB | Chat, activity, AI knowledge chunks, agent sessions |
| **`default-api` and 11 other services** — no source, no dist in git | 490 compiled `.js` + 11 bundles | Cannot be rebuilt or even patched |
| **9 pm2 services wholly untracked** (`ai-central-consumer`, `billing-identity-consumer`, `campaign-identity-consumer`, `composio-connector`, `espocrm-connector`, `msteams-connector`, `odoo-connector`, `pbx-identity-consumer`, `video-identity-consumer`) | — | Whole features vanish |
| **`captain-api` at `/root/captain-api-py`** | 270 MB, 130 `.py` | Not in git at all, not even a local repo |
| **`/etc/freeswitch` config + Lua** | 9.5 MB / 160 files | The switch's behaviour |
| **`callcenter-queue.lua` + 27 `.bak`** | 104 KB + history | The queue engine and its only history |
| **`/etc/kamailio`** | 388 KB / 33 files | **Without this nothing can reach the switch at all** |
| **`dialplan_service.py`** (+ `fs-directory-manager`, `fs-configuration-manager`, `esl-manager`, `queue-agent-service`, `callcenter-config-shim`, `kamailio-live-calls`) | 280 KB + ~300 MB | The dialplan is generated here. Six of these are in local git repos with **0 remotes** — versioned on the same disk that is gone |
| **`cdr-ingest.py` + 30 `.bak`** | 82 KB + history | Call-record ingestion |
| **`/opt/recording-upload.sh`** | 12.7 KB | The recording pipeline |
| **`/opt/freeswitch-mods/`** (`recreate-freeswitch.sh`, `mod_audio_stream.so`, 3 libs) | 764 KB | The only container build recipe, and the AI audio-stream module |
| **127 `.env` files**, incl. the Wasabi credentials | ~60 KB | Rebuilt code with no credentials still does nothing |
| **`/etc/nginx`** incl. `ucaas-lb.conf` (16.8 KB) | 344 KB | The reverse proxy for 9 public hostnames |
| **`/etc/systemd/system`** (32 units) | 168 KB | How everything starts |
| **`/etc/letsencrypt`** (5 certificates) | 308 KB | Re-issuable, but only after DNS points somewhere |
| **`/etc/iptables/rules.v4` + `rules.v6`** | 3 KB | The firewall |
| **`/etc/freeswitch/sounds/mcm`** | **128 MB** | Custom prompts and greetings. Stock `en`/`music` are re-downloadable; this is not |
| **Voicemail mailboxes on disk** | 750 MB, 465 `.wav` (66 with no off-box copy) | The mailbox handsets dial into |
| **17,772 CDR XML files** | 359 MB | Mostly re-derivable from the DB — if the DB survives, which it would not |

### The dumps that exist, and why they are not a backup

There **are** database dumps on the box:

```
/root/db-migrate-20260910/      249 MB
/root/db-final-20260911-081221/ 9.7 MB
/root/db-final2-20260911-082129/ 209 MB   <- newest, 2026-09-11 08:21
```

They fail as a backup on three counts, each independently fatal:

1. **They are on the same disk as the database they dump.** Whatever destroys
   `/var/lib/mysql` destroys `/root/db-final2-…` with it.
2. **They are 7 days stale**, and were made for the 10–11 September migration
   onto this box, not as a recurring job.
3. **They cover 23 of the 82 tenant databases. 59 tenants have no dump at all.**

And there is **no recurring backup of any kind**:

```
crontab -l                                   -> no crontab for root
systemctl list-timers --all                  -> 15 timers, none for backup
units matching backup|dump: dpkg-db-backup (Debian package list),
  pg_basebackup@ (disabled), pg_dump@ (disabled)
control: units matching "recording" -> 2     (the search finds real things)
```

---

## 5. The rebuild plan

Assumptions: a fresh Ubuntu 24.04 host, 16 vCPU / 62 GB RAM / ~1 TB disk to match,
root access, and DNS control. Times assume one experienced engineer with the
material already in hand.

**Several steps below are impossible today.** They are marked **BLOCKED** and the
missing material is named. Read §7 first if you want them unblocked.

| # | Step | Verify before moving on | Time |
|---|---|---|---|
| 1 | **Provision the host.** Ubuntu 24.04, same shape. Install Docker + containerd, Node + pm2, Python 3, MySQL 8.4, MongoDB 8.0, nginx 1.24, Kamailio 6.0.7 (the 8 `kamailio-*` packages in §3.2), curl + CA bundle | `docker info`, `mysqld --version` = 8.4.x, `kamailio -v` = 6.0.7 | 1–2 h |
| 2 | **Restore the databases** — MySQL central + all 82 tenant DBs, then MongoDB | Row counts per tenant match the source; `mycountrymobile_db` has 84 tables | 1–3 h |
| | | **BLOCKED.** No current dump exists. The newest is 7 days old and covers 23 of 82 tenants. **Needs item 1 of §7 first.** Without this, nothing else in this plan produces a working platform | |
| 3 | **Restore secrets.** Place all 127 `.env` files, `/etc/freeswitch/scripts/config.lua`, `/etc/freeswitch/.voicemail-pin-pepper`, `/opt/mcm-livekit/secrets/.env`, Kamailio's TLS key | `media-api` can reach Wasabi; `default-api` starts without config errors | 1 h |
| | | **BLOCKED.** No off-box copy exists. **Needs item 2 of §7.** Note: several of these values are third-party credentials (carrier, Telnyx, Wasabi, SendGrid) that may be re-issuable from the provider portals — that path should be documented while it is calm | |
| 4 | **Restore switch config.** `/etc/freeswitch` (config + Lua + `sounds/mcm`), `/etc/kamailio`, `/opt/freeswitch-mods` | `kamailio -c -f /etc/kamailio/main.cfg` parses clean | 30 min |
| | | **BLOCKED** for `/etc/freeswitch` and `/etc/kamailio` — neither is in git. **Needs items 3 and 4 of §7** | |
| 5 | **Start FreeSWITCH** using `recreate-freeswitch.sh`'s `docker create` recipe, pinned to digest `safarov/freeswitch@sha256:b31c743f4c91…8ffc6`, with both bind mounts and the four `mod_audio_stream` mounts | `fs_cli -x 'sofia status'` → 3 profiles RUNNING; `fs_cli -x 'module_exists mod_audio_stream'` → `true` | 30 min |
| 6 | **Start the switch-side helpers**: `fs-xml-api` (:9000), `fs-directory-manager` (:9001), `fs-configuration-manager` (:9002), `esl-manager` (:8021), `callcenter-config-shim`, `queue-agent-service`, `call-manager-api`, `nats-server`, `kamailio-live-calls` | `curl -s -X POST 127.0.0.1:9000/v1/dialplan` returns XML, not an error | 1 h |
| | | **PARTLY BLOCKED** — `fs-configuration-manager` has no git repo at all, and the other five have local repos with **0 remotes**. **Needs item 3 of §7** | |
| 7 | **Start Kamailio** and confirm it is the SIP edge | `ss -lntp` shows kamailio on 0.0.0.0:5060/5061; `kamcmd dispatcher.list` shows `sip:127.0.0.1:5066`; `kamcmd core.uptime` responds | 30 min |
| 8 | **Restore the API tier.** `/var/www/prod` (37 GB), `npm install` per service, `pm2 resurrect` from `dump.pm2`, `systemctl enable pm2-root` | `pm2 list` shows 30 apps `online`; `curl` a health route on :3000 | 3–6 h |
| | | **BLOCKED for 12 services.** `default-api` and 11 others have **no source anywhere** — they can only be restored as the compiled `dist/` artefacts, and only if those bytes were captured. **Needs item 5 of §7.** Nine more services are untracked in every repo | |
| 9 | **Networking.** Restore `/etc/nginx`, `/etc/iptables/rules.v*`, re-issue the 5 certificates with certbot | `nginx -T` parses; `curl -I https://api2.…` returns 401 not 5xx | 1–2 h |
| 10 | **Re-point DNS and re-authorise carriers.** Cloudflare origin change for api2/socket2/ai2/ucaas2/admin-unified (fast). **`sip2`, `meet2`, `status` are direct A records and must be changed to the new IP.** Then ask every carrier to allowlist the new address | A test handset registers through Kamailio; `kamcmd ul.dump` shows it | **hours to days — carrier-dependent, outside our control** |
| 11 | **Restore recordings and voicemail.** `/opt/call-recordings` tree, `/opt/recording-upload.sh`, its timer, `cdr-ingest.py`, `usage-meter.py`, `asr-transcript-link.py` | `journalctl -u recording-upload.service` shows `OK — stored and linked` | 1–2 h |
| 12 | **Prove it with a real call**, not a passing script: one inbound call answered on a WebRTC softphone, recorded, uploaded, visible in the call log — and **a control call to a company with recording off that produces no `.wav`** | Per `docs/RECORDING-UPLOAD-DIAGNOSIS-2026-09-18.md` §"How to verify with a real call" | 1 h |

**Honest total: 12–20 hours of hands-on work once the material exists — and the
material does not exist today.** Step 10 alone can add days, because carrier
IP re-authorisation is somebody else's change queue, not ours.

**Today, a real loss of 181 is not a recovery. It is a rebuild from memory, with
the customer data gone.**

---

## 6. Two security findings that the plan must not carry forward

Neither is created by this plan; both would be copied into the new box if the
restore is a straight file copy.

1. **`/etc/kamailio/privkey.pem` is a TLS private key with mode `-rw-r--r--`,
   owned `mysql:rdma`.** It is world-readable on a box that runs 30 network
   services as root. This should be `0600 root:root`, and because it has been
   readable, **the certificate should be re-issued rather than restored**.
2. **Four of the six `/opt` local git repos have committed their `.env` files**:
   `fs-xml-api-1.2.5` tracks 4, `esl-manager` 3, `queue-agent-service` 3,
   `fs-directory-manager` 3 — and `fs-xml-api-1.2.5` has **no `.gitignore` at
   all**. Today that is contained only because those repos have **0 remotes**.
   **Pushing them to GitHub as-is would publish live production credentials.**
   §7 item 3 exists specifically to stop that happening.

Also still open from the 18 Sep diagnosis, unchanged: `/api/media/direct/`
accepts the switch's shared secret for `recording`, and that secret lives in
`/etc/freeswitch/scripts/config.lua`, which is `-rw-r--r--`.

---

## 7. What to capture this week

Ordered by how badly losing it would hurt. Items 1–3 are the difference between
"a bad week" and "the company is over".

### 1. A real, off-box, restore-tested database backup — **today**

Nothing else on this list matters if this is missing. A perfect copy of every
config file rebuilds a switch with no customers in it.

- Dump **all 87 MySQL databases** (not the 23 from September) and **all of
  MongoDB**, on a schedule, to **a different machine or bucket**.
- Then do the thing `docs/BACKUP-AND-RECOVERY.md` §4 insists on: **restore one
  tenant into a scratch database and prove the rows come back — then deliberately
  corrupt one side and prove the check notices.** A check that always passes is
  not a check.
- **Do not commit database dumps to git.** They are customer data.

### 2. The 127 `.env` files — into a secret store, never git

Start with `/var/www/prod/media-api/.env` (the **Wasabi** credentials — the key
to the only off-box copy of recordings we have), then
`/var/www/prod/default-api/.env` (87 keys), `crm-integration-api`, `sms-api`,
`/opt/mcm-livekit/secrets/.env`, and the switch-side `/opt/*/.env` files.

Alongside it, write down for each third-party credential **which provider portal
can re-issue it**. That turns "unrecoverable" into "a slow afternoon".

### 3. The switch configuration — into git, **with secrets stripped**

This is the item the working agreement has owed since 18 Sep
(`BACKUP-AND-RECOVERY.md` §7). It is small — 9.5 MB and 160 files for FreeSWITCH
excluding sounds, plus 388 KB for Kamailio.

Capture, as a new branch on `bideptart/mycountrymobile-web`:

- `/etc/freeswitch` **excluding `sounds/`** — config, Lua, `autoload_configs`,
  `dialplan`, `vars.xml`
- `/etc/kamailio` — all `.cfg`, `dispatcher.list`, `regex_groups`, `user.allow/deny`
- `/opt/freeswitch-mods/recreate-freeswitch.sh` — the only container build recipe
- `/etc/systemd/system` (the 32 units), `/etc/nginx`, `/etc/iptables/rules.v*`

**Each of these must be captured WITH ITS SECRETS REMOVED, and the secrets stored
separately under item 2.** Specifically, and by file and line rather than value:

| File | What must be stripped |
|---|---|
| `/etc/freeswitch/scripts/config.lua` | the `fs_internal_key` assignment (this is the world-readable shared secret already known to exist) |
| `/etc/freeswitch/config.lua` | same |
| `/etc/freeswitch/.voicemail-pin-pepper` | **do not capture at all** — it is a pepper; store it in the secret store only |
| `/etc/kamailio/privkey.pem` | **do not capture** — private key. Re-issue instead (§6) |
| `/etc/kamailio/kamctlrc` | the database password line |
| `/etc/kamailio/kamailio.db`, `.bak` copies | binary SQLite — review before capture |
| `/opt/*/.env`, `/var/www/prod/*/.env` | **never commit.** Commit a `.env.example` with key names and empty values instead |

Add a `.gitignore` that excludes `.env*` and `*.pem` **before** the first commit,
and add one to `/opt/fs-xml-api-1.2.5`, which has none.

### 4. Give the six local `/opt` repos a remote — after item 3's scrub

`fs-xml-api-1.2.5` (**`dialplan_service.py`, 280 KB, 6,389 lines — the live
dialplan**), `esl-manager`, `fs-directory-manager`, `queue-agent-service`,
`callcenter-config-shim`, `kamailio-live-calls`.

Each has exactly **1 commit and 0 remotes**. They look versioned and are not
backed up at all. Commit the dirty working trees too (35 files in fs-xml-api,
19 in esl-manager, 1 in queue-agent-service) — those are 5 days of live changes.

**Scrub the committed `.env` files out of their history first** (§6.2), or this
step publishes production credentials.

And bring in what has no repo at all: `/opt/fs-configuration-manager`,
`/opt/cdr-ingest.py` (+ its 30 `.bak` copies), `/opt/recording-upload.sh`,
`/opt/usage-meter.py`, `/opt/asr-transcript-link.py`, `/opt/call-transcribe.py`,
`/opt/voicemail-process.py`, `/opt/ws-contact-reaper`, `/opt/status-monitor`,
`/opt/did-inventory`, `/opt/sip-probe`, `/opt/recording-control`,
`/opt/call-json-cdr`, `/opt/mcm-livekit/{configs,deploy}`, and
**`/root/captain-api-py`** (270 MB, 130 `.py`, no git whatsoever).

### 5. The API tier's compiled artefacts — and then, separately, find the source

Twelve services run from `dist/` with **no source on the box and none in any
repo**. Two different jobs, and they should not be confused:

- **Now:** archive the running `dist/` trees off-box (`default-api` = 490 `.js`;
  `calendar-api`'s 265 KB bundle; and the other ten) so the *running system* can
  at least be put back byte-for-byte.
- **Then:** find out whether the TypeScript exists anywhere — a developer laptop,
  one of the five unexplained GitHub remotes (`uc1`, `uc2`, `uc3`, `ucaas`,
  `ucaas-india`), or a former contractor. **This is a question for the owner, and
  it is urgent**, because right now these services can be restored but never
  changed. Note the nine untracked consumer services here too.

### 6. `/etc/freeswitch/sounds/mcm` — 128 MB of custom prompts

Too big for git. It belongs in object storage next to the recordings. `en/` and
`music/` are stock and can be re-downloaded; record which versions.

### 7. Write down the machine's own recipe

Cheap, and it removes guesswork under pressure: `dpkg --get-selections`, the
Docker image **digests** from §3.1 (the `latest` tags are mutable and will not
give the same image tomorrow), `pm2 jlist`, `systemctl list-unit-files`, the
`/etc/iptables` rules, and the DNS records — noting which names are behind
Cloudflare and which (`sip2`, `meet2`, `status`) are direct A records.

### 8. Fix the reboot path — and then test it in a window

Not a backup, but it is the most likely way this box is lost:

- `nats-server.service` is **disabled** while running. `systemctl enable` it.
- `pm2-root.service` is **inactive** while 30 apps run outside it.
- `fs-module-swap.timer` is **transient** and will vanish on reboot.
- `cdr-ingest.path` has been **failed** since 18 Sep 05:49.

**181 has not rebooted since 5 September — five days before the migration that
installed all of this.** Nobody has ever seen this configuration start from cold.
A planned reboot in a maintenance window is the cheapest recovery test available,
and it should happen **after** items 1–4, never before.

---

## 8. What I could not determine, and why

- **MongoDB database names, collections and sizes.** `listDatabases` requires
  authentication. I did not hunt for the credentials — that was outside a
  read-only remit. Established: it is MongoDB 8.0.30, on `127.0.0.1:27017`, 557 MB
  on disk, with live connections from `default-api` pid 489869.
- **Whether `/root/.pm2/dump.pm2` matches the currently-running 30 apps.** The
  dump is from 13:47 today and several apps restarted at 13:47–14:20. Comparing
  them properly means parsing the dump, which I judged beyond read-only-and-safe
  for a first pass. Treat pm2 resurrection as **unproven**.
- **Where the carrier / trunk details live.** Outbound legs are built as
  `sofia/external-carrier/%s@%s` at call time, so the carrier host comes from a
  database lookup. No table in `mycountrymobile_db` matched
  `%trunk%`/`%carrier%`/`%gateway%`/`%did%`; it is presumably in a tenant schema
  or under a different name. **What is certain, and is what matters for recovery:
  outbound routing cannot work without the database.**
- **Whether the TypeScript source for the 12 compiled services exists anywhere
  off this box.** I proved it is not on 181 (with a 278-vs-0 control) and not in
  `unified2_backend`. I have not searched developer machines or the five
  unexplained GitHub remotes. **This is the single most valuable open question on
  the list.**
- **Whether the 59 undumped tenant databases correspond to active paying
  customers.** That needs the billing tables, which I did not query.
- **Whether `dialplan_service.py` on disk is the code in the running process.**
  Unchanged from the 18 Sep diagnosis: file mtime and process start are 1 second
  apart, so the timestamp test cannot separate them. For recovery purposes this
  does not change the answer — the file must be captured either way.
- **Server 215's own backup position.** Out of scope here; still open in
  `BACKUP-AND-RECOVERY.md` §2.

---

**Nothing in this document is CONFIRMED. I am the builder; that word is the
Auditor's.** No change was made to any host, no file was copied off 181, and no
customer recording, voicemail or call audio was opened.
