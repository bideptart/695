# Which couplings are dead right now — 104.131.68.96, 29 Sep 2026

Read-only, from the Section 5 lead's own shell over `ssh mcm-backend-new`, at 07:16 UTC.
Companion to `SPLIT-HOST-DEPENDENCY-INVENTORY-2026-09-28.md`: that file maps what is
coupled; this one says what is **not answering today**. Lead's readings, CLAIMED strength.

## Answer in one line

Of every local host:port the services' own configuration expects, **exactly one is dead:
`127.0.0.1:9012`, `fs-configuration-manager`** — present on disk at `/opt/fs-configuration-manager`,
no pm2 app, nothing listening. Everything else the configuration points at is up.

## Method

1. `pm2 jlist` → 27 apps, all `online` (restart counts noted below).
2. Directories under `/opt` and `/var/www/prod` with a `package.json`/`.env`/`dist` and **no pm2 app
   of the same name** → `fs-configuration-manager` and `fs-xml-api-1.2.5` (the latter IS running:
   the Python router listens on 127.0.0.1:9000 under a differently named pm2 entry).
3. Every `…HOST/PORT/URL=…` value of the shape `127.0.0.1:N` / `localhost:N` across all `.env`
   files (25 distinct targets, 9 services point at 127.0.0.1:3000) checked against `ss -ltnp`.
4. FreeSWITCH: `callcenter_config queue list` inside `mcm-freeswitch` → header row only, `+OK`:
   **zero queues** (control: the command answers, so mod_callcenter is loaded).

## Expected targets vs listeners

| Expected by config | Listening? | Who |
|---|---|---|
| 127.0.0.1:3000 (9 consumers) | yes, `*:3000` | default-api |
| localhost:3002, :3003, :3004, :3005, :3010, :3011, :3012 | yes | the API family |
| localhost:3022 | yes, `*:3022` | security-api |
| 127.0.0.1:4222 (5 consumers) | yes | nats-server |
| 127.0.0.1:27017 (3 consumers) | yes | mongod (local) |
| 127.0.0.1:6379 | yes | redis |
| 127.0.0.1:9004 (2 consumers) | yes, `*:9004` | call-manager-api |
| localhost:5173 | no — a Vite dev-server URL in a `.env`, harmless | — |
| **127.0.0.1:9012 (callcenter-config-shim → fs-configuration-manager)** | **NO** | **not started** |

Consequence chain of the one dead coupling: `callcenter-config-shim` is `online` but every
request it makes fails → `mod_callcenter` holds **zero queues, agents and tiers** → inbound
queue routing has nothing to route to. Fix (a runtime write, not this lane's): start
`fs-configuration-manager` under pm2 as it was on the old host. This is the fourth service the
25 Sep move carried as files but not as running state (with esl-manager's libraries,
`usage-meter.timer`, and a stale Mongo URI). **Nothing routinely proves these are up.**

## Restart counts worth a look (pm2, since 25 Sep)

`campaign-api` **788**, `default-api` 314, `recording-control` 48; everything else ≤ 19. A
restart loop is itself a dead coupling in the making.

## All-interface binds — reachability from outside, probed from 215 (TCP connect only)

| Port | Service | From 215 |
|---|---|---|
| 3306 | **MySQL** (`0.0.0.0:3306`) | **OPEN** |
| 9004 | call-manager-api `/v1/rates` | **OPEN** |
| 7880 | livekit-server | **OPEN** |
| 3022 | security-api | filtered |
| 3000 | default-api | filtered |
| 27017 | mongod | filtered (loopback bind) |
| 9012 | (dead) | filtered |
| 443 | nginx (control) | OPEN |

So the earlier "unverified from outside" is now answered for two of the two flagged binds:
**9004 is reachable from another host; 3022 is not.** MySQL reachable from 215 is a separate
finding: whether 215's address is deliberately allowed (the old host allowed 18 office IPs) or
3306 is open to the world is for the firewall section below and the owner.

## Firewall on 104.131.68.96 (read-only, `iptables -S`)

- `INPUT` policy `ACCEPT`; `ufw` not installed; nftables ruleset 181 lines.
- `--dport 3000:3022` from any source other than 127.0.0.1 → **DROP**. This is why 3022 and
  3000 are filtered from outside. **9004 is outside that range and has no rule of its own**
  (0 rules mention it; control: 3306 has 1) — so `call-manager-api`'s `/v1/rates` is reachable
  from any host, confirmed by the connect from 215. Fix (owner's developer): bind it to loopback
  via its `HTTP_LISTEN_ADDR`, or add it to the DROP range.
- `--dport 3306` → chain `MCM_MYSQL`: a per-address allow-list (20 rules; office addresses,
  `134.119.214.215` = 215, `104.131.68.96` itself); that is why 215's probe was OPEN. The
  chain has 31 rules and ends in `-j DROP` (confirmed), so 3306 is closed to everyone not listed.
- `--dport 7880` → chain `MCM_LIVEKIT`: allows 127.0.0.1, the host itself and 215, then `DROP`.
- MySQL `bind-address` is set twice in `/etc/mysql`: `127.0.0.1` and later `0.0.0.0` (the
  latter wins) — and 12+ `mcmuser@<office-ip>` accounts exist, so remote MySQL is by design.

INPUT chain order, as read: f2b-sshd on 22 → MCM_LKSIP (udp 40000–40200, 6060 tcp/udp) →
MCM_LIVEKIT (udp 50000–50200, tcp 7880/7881) → MCM_MYSQL (3306) → ACCEPT 4443 and udp 10000 →
DROP 4369 and 3000:3022 from non-loopback. Nothing names 9004, 45334, 5555, 4500, 3019 or the
other `*:` binds outside 3000–3022; with the ACCEPT policy they are open unless a chain catches
them.

## The "external database" (PA-EXTDB-1), resolved

The only non-local database host any service references is
`db-mdb-sfo3-13875-ee598b11.mongo.ondigitalocean.com` — the same managed cluster whose admin
password sits in this repository's history (decision A2). From the host itself: **DNS returns no
address and a TCP connect fails** (control: local mongod on 127.0.0.1:27017 connects). It is
referenced by four files: `/opt/call-manager-api/.env`, `/opt/fs-configuration-manager/.env`,
`/opt/queue-agent-service/.env`, `/opt/fs-directory-manager/config.yaml`. Their logs show Mongo
/ DNS errors only at boot on 25 Sep (fs-xml-api 16, last 11:32; queue-agent-service 3, last
12:01) and none since — so these are **stale pointers to a deleted cluster**, dead but not
currently exercised. There is no live external database; the inventory's "MongoDB Atlas
password" was this cluster's credential. Net: A2's cluster is gone from two networks' DNS; the
four references should be removed or repointed by their owners; the committed credential is
dead but the repo history still needs the owner's word.

## Summary for the owner

Dead now: **one service never started** (`fs-configuration-manager`), which leaves the call-centre
queues empty. Stale: **four services point at a database that no longer exists**. Exposed:
**the rates service answers the internet on 9004** with no firewall rule. Everything else the
configuration expects is up. `campaign-api` has restarted 788 times since the move.
