# Phone-systems and campaigns chains — every configured target, does it answer, does the process agree

**29 Sep 2026, 104.131.68.96 (Unified-Backend), read-only, the Section 5 lead's own shell.**
Method: for each service in the two chains, every `.env` / `*.yaml` / `*.json` (not package
files) was scanned for `HOST/URL/URI/ADDR/PORT/DSN` values and URI literals; each non-local
target was resolved and TCP-connected (timeout 4 s); each key was compared, **host part only**,
with the same key in the running process's environment (`/proc/<pid>/environ`, values never
printed). Controls: the known-dead cluster shows `NO DNS`; `api2.mycountrymobile.com:443`
connects. "proc ONLY IN FILE" for a service whose process environment holds none of its keys
means the service loads its file at runtime (dotenv) — not a divergence.

## The answer

The pattern is **not yet bounded**. Beyond the four dead-cluster references already known:

| # | Finding | Direction |
|---|---|---|
| 1 | **`queue-agent-service`**: `.env` `MONGODB_URI` → the deleted cluster; **running process → `mongodb://127.0.0.1:27017`**. Second instance of this morning's fault shape: correct in memory, wrong on disk; breaks on the next restart or any module that re-reads the file | latent |
| 2 | **`fs-xml-api` (the Python router)**: `.env` `SERVER_IP=142.93.121.121` — **the retired host** (SIP 5060 closed, box still up); **process → 104.131.68.96** (correct); **code default (line 45) → 45.58.113.194**, an out-of-scope host whose SIP 5060 is OPEN. `SERVER_IP` is used in `sip_from_uri` (lines 690, 3014) and in LiveKit bridging (5496–5503). The router reads its `.env` (14 dotenv lines). How the process got the right value while the file is wrong is not determinable from here (pm2 env override or a file edited after start) — either way a restart risks putting a retired address into SIP From-URIs | latent, phone-affecting |
| 3 | **`call-manager-api`** (`/v1/rates`, Go): `.env` `MONGODB_URI` → the deleted cluster **and the process agrees**. The binary uses Mongo (7,015 `mongo` strings; control `mysql` 504). Its error log shows 0 Mongo lines since 25 Sep — so either lazy connection on first use or silent failure; **which rate/route features depend on Mongo is not determinable from here** | live, effect undetermined |
| 4 | **`fs-directory-manager`**: `config.yaml` names the deleted cluster **and** the DigitalOcean MySQL below; read directly by the module (no env key) | live, effect undetermined |
| 5 | **`fs-configuration-manager`** (not running — PA-DEAD-1): `.env` `MONGODB_URI` → the deleted cluster. **Starting it as-is would point it at a dead database**; fix the URI first | blocks the PA-DEAD-1 fix |
| 6 | **`sms-api`**: `SQL_DB_HOST` = `ucass-mysql-do-user-11297133-0.l.db.ondigitalocean.com`, port 25060 — a **second external managed database, DigitalOcean MySQL**, which the 28 Sep inventory and the PA-EXTDB-1 resolution missed (a different key pattern). From the host: DNS ok, **connect FAILED**; `sms-api` error log has **44** connection/access lines since 25 Sep. Most likely cause: the managed database's trusted-sources list still names the OLD droplet's address — fixed in the provider console, not on the host. Also referenced by `fs-directory-manager/config.yaml` | live, campaigns/SMS |
| 7 | **`sms-api`**: `AI_API_URL` → `ai.mycountrymobile.com:8443` — DNS ok, **connect times out** | live, SMS-AI |

Everything else in both chains points at local targets that answer (NATS 4222, local mongod
27017, Redis, default-api 3000, notification 3002, socket 3003, 9004), or at external APIs that
resolve (api2, DIDWW SMS, Meta/Telegram graph APIs, the 10DLC registry, Wasabi, Azure language).

## Undetermined

- `callcenter-config-shim` and `recording-control` have no config file under their directories;
  their settings live in pm2's environment only (the shim's `MONGODB_URI` → local, fine).
  Nothing to compare a file against — but nothing versioned either.
- Which features of `call-manager-api` and `fs-directory-manager` actually touch Mongo at runtime.
- Whether the managed MySQL's trusted-sources list is the cause of #6 (needs the provider console).

## Not done, on purpose

No file edited, no process restarted, no URI repointed. Each of #1–#7 is a runtime or
provider-console change for the owner's developer, sequenced by the orchestrator. Two of them
(#2, #5) must be fixed BEFORE the restarts that other fixes require.
