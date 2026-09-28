# Platform map

> ## THE RUNTIME MOVED ON 25 SEPTEMBER 2026 — READ THIS FIRST
>
> **Everything that runs is now on `104.131.68.96`** (hostname `Unified-Backend`, ssh alias
> `mcm-backend-new` from 215). **`104.194.8.181` ("181", `reliablesite`, alias `mcm-api-new`)
> was the runtime until 25 Sep and is now unreachable and serving nothing.** Every VERIFIED
> row below dated 16–24 Sep was true of 181 on its date; the *facts* were re-checked on
> 104.131.68.96 on 28 Sep as recorded in the table that follows. Any document, board row
> or deploy step that says "181" means "the current runtime host".
>
> | Check (all read-only, 28 Sep 2026) | Result on 104.131.68.96 |
> |---|---|
> | `hostname; uptime -s` over `ssh mcm-backend-new` | `Unified-Backend`, up since 2026-09-25 07:45:32 |
> | `pm2 jlist` | 27 processes; `default-api` online (restarted 28 Sep 13:27:37, 313 restarts) |
> | MySQL `information_schema.schemata` | 84 `mcm_%` tenant schemas; `companies` 84 rows / 73 live |
> | `/opt/cdr-ingest.py`, `/opt/usage-meter.py` sha256 | `7c45a7a5…`, `bd151f57…` — byte-identical to the metering repo's commit 1 (the 181 copies) |
> | `systemctl` timers | `cdr-ingest.timer` active (last 13:41:33); **`usage-meter.timer` disabled, never fired here** — rating stopped 24 Sep 14:35 (board PA-LIVE-1) |
> | `ss -ltnp` | router python3 on 127.0.0.1:9000; `call-manager-api` on `*:9004` (was loopback on 181; board PA-LIVE-2) |
> | nginx | config under `/etc/nginx/conf.d` (`ucaas-lb.conf`, `00-mcm-adminunified-allow.conf`); api2/socket2 proxy here (Section 7 read the live config, 28 Sep) |
> | `/var/www/prod/default-api/dist` | present; `routers/Admin/index.js` md5 `6cd81220…` (changed 28 Sep 13:27) |
> | `/var/www/admin-unified/dist` | present, rebuilt 28 Sep 13:25:27, entry `index-CJ7Qtxyz.js` |
> | git checkouts among `/var/www/prod/*` and `/opt/*` | 0 (unchanged from 181) |
> | Old host `ssh mcm-api-new` | `Permission denied (publickey,password)` since 28 Sep at the latest; the orchestrator reports it unreachable for days |
>
> Also on this host: `ucaas2.mycountrymobile.com` / `admin-ucaas2`, a **separate product** —
> a change to one does not reach the other. Recorded by Claude (Section 5 lead) from its own
> read-only session on 28 Sep; the orchestrator session measured the move independently.

## THIS IS A STAGING PLATFORM. THERE ARE NO REAL CUSTOMERS.

**Stated by the owner, 20 September 2026, and reaffirmed when challenged:**
*"none is real customers please keep that in mind all the time — this is just
staging place building software, nothing is live."*

All 82 tenants on `104.194.8.181` are test accounts. Read this before you decide
how carefully to tread, because **every agent on this project so far has
concluded the opposite** from the live call volume, the 82 tenants and the 4,164
users — and then worked at full production caution, refusing destructive proofs,
designing migrations for data that will be discarded, and escalating decisions
that did not need escalating.

The challenge has been made and answered, so do not repeat it: 45 of the 83
tenant databases placed **12,008 calls in 7 days**, the busiest six running
750–1,250 each. The owner confirmed regardless.

**What this changes**
- **Staging does NOT mean unrestricted deletion.** A destructive or cross-tenant
  proof is permitted **only** against an **approved disposable account and
  approved disposable data**, named in advance, with the owner's agreement. It is
  not a general licence to delete. State the tenant, the rows, why no
  non-destructive proof would do, and clean up afterwards — the location-tier
  lane is the worked example: a site with **0 users and 0 numbers**, controls run
  first, one row inserted, read back, deleted, and the side effect on the
  auto-increment counter disclosed.
- **Real calls, real charges and deployments are NOT covered by this and still
  need the agreed approval each time.** Calls connect through real carriers to
  real numbers, DIDs are genuinely billed (11 nightly), SMS reaches real handsets
  and 10DLC registration is a real submission. "No real customers" does not mean
  "no real-world effects".
- **Anything not explicitly approved stays read-only.** If in doubt, prove it
  from a read and say what a destructive proof would have added.
- Do not build compatibility shims or migrations to preserve existing rows.
  Prefer the correct model; note the migration that would be needed.
- Blast-radius numbers are still worth measuring — they size a change — but they
  are no longer grounds to escalate to the owner.

**What this does NOT change**
- **The owner's developer performs every deploy.** Builders finish at a pushed
  branch plus a written handover. Status ends at CLAIMED or TESTED.
- Control discipline, idempotency proofs, rollbacks and the six status words all
  stand. They exist to keep the work honest, not only to protect customers.
- Calls genuinely connect through real carriers to real numbers, and DIDs are
  genuinely billed — the Numbers audit found 11 billed nightly. No real
  customers does not mean no real-world effects.

---

Opened 18 September 2026 because Claude's and Codex's records disagreed about
where the phone system runs, and neither could safely guess.

## The architecture — settled by the owner, 19 Sep 2026

**Two servers. That is the whole application.**

| | |
|---|---|
| **215** — `134.119.214.215` | **All source code.** The frontend, and every API's source in `/home/ucaas/UCAAS/mcm-repos/` |
| **181** — `104.194.8.181` | **Everything that runs.** All the APIs, FreeSWITCH, Kamailio, and the databases |

Other hosts appear in the SSH config on 215 — `167.99.4.91`, `151.106.57.254`,
`45.58.113.194`, `142.93.121.121`. **They are not part of this application and
are out of scope.** Do not plan around them, do not test against them, and do not
treat a finding from one of them as a finding about this platform.

**Rule: nothing goes in the VERIFIED table without naming the check that proved
it and the date. Everything else goes in the UNVERIFIED table, however confident
anyone is.**

---

## VERIFIED

| Host | Purpose | Evidence | Date |
|---|---|---|---|
| **134.119.214.215** ("215") | Canonical source checkout: `/home/ucaas/mycountrymobile-web`. This repo. | Working directory of the session; `git remote -v`; `AGENTS.md`. | 18 Sep |
| **215** | Deployed frontend artifacts: `/home/mycountrymobile-web/dist` | `AGENTS.md`, verified 16 Sep. Not readable by `ucaas` (root-owned) — see P0-8. | 16 Sep |
| **104.194.8.181** ("181"), hostname `reliablesite` — **RUNTIME UNTIL 25 SEP 2026; now retired** | API runtime: `/var/www/prod/default-api` (true until 25 Sep; now on 104.131.68.96) | `AGENTS.md`, verified 16 Sep. | 16 Sep |
| **104.194.8.181** | **The live switch. FreeSWITCH runs HERE, on the same box as the API.** | Confirmed behaviourally by the VoIP engineer: `hostname` = `reliablesite`; container `mcm-freeswitch` up 8 days; **16 live channels**; 1 registration; 5,915 `New Channel` log lines. | 18 Sep |
| **181** | Recording pipeline: `/opt/call-recordings`, host-side `/opt/recording-upload.sh` on a 60 s timer (replaced the in-container uploader on 13 Sep). | Same diagnosis. 666 recordings uploaded and linked in 14 days, 124 on 18 Sep. | 18 Sep |
| **181** | Disk: 935 G total, **826 G free (8% used)**, inodes 1%. | `df`; zero `no space left` against a control of 5,915 `New Channel` lines. | 18 Sep |
| **142.93.121.121** ("mcm-new") | **RETIRED / DIFFERENT PRODUCT since 17 Sep. Do not test against it.** | `HOSTS.md`. Five tracker rows were evidenced here and had to be discarded (board P0-9). F7's alarming "20 G free" was this host, not 181. | 17 Sep |
| **GitHub** `bideptart/mycountrymobile-web` | Off-server copy. `origin`. | `git ls-remote` round-trips matched local SHAs on every push tonight. | 18 Sep |
| `unified.mycountrymobile.com` | Public website → the frontend built from this repo's lineage. | Live fetch returned HTTP 200; a marker string from commit `94a564a` found in the live `get-started-flow` chunk, with a positive control in the same file. | 18 Sep |
| **181** | **Kamailio — CONFIRMED on this box.** Native package, not Docker. It is the **public SIP edge on 0.0.0.0:5060/5061**; FreeSWITCH listens only on `127.0.0.1`. A rebuild that restores FreeSWITCH without Kamailio produces a switch no phone can reach. | Six tests each with a control: `which` → `/usr/sbin/kamailio`; 8 dpkg packages (control: 5 for docker); 26 live processes; `kamcmd core.uptime` 3 days; `sl.stats` 14,786 200-responses. | 18 Sep |
| **181** | **The databases are on this box too.** MySQL 8.4.11 on `127.0.0.1:3306` — 2.5 GB, **87 databases, one per tenant, 82 tenants**. MongoDB 8.0.30 on `127.0.0.1:27017`, 557 MB. Plus Postgres and Redis. **No managed/external database exists.** | Read from the **running** `default-api` (pid 489869) own established connections, not from a config file. Control: 1,216 established connections on the box and **not one** database connection leaves it. | 18 Sep |
| **215** | **THE BACKEND SOURCE EXISTS — `/home/ucaas/UCAAS/mcm-repos/`.** 29 service repositories, 27 with **Bitbucket** remotes (`bitbucket.org:mycountry/*`), actively maintained — `default-api` has **465 TypeScript files** and a commit dated **18 Sep 2026**. The September conclusion that twelve services had no recoverable source was **wrong**: it was drawn from `/var/www/prod/default-api`, the *deployed* location, and read as true of everywhere. Nobody found it because it is on **Bitbucket, not GitHub**. | `find` across 215; per-repo `git remote -v`, branch and last-commit dates; `writeSelfProfile` found in `src/controllers/ProfileSelfController.ts` with an invented-marker control returning 0. | 19 Sep |
| `api2.mycountrymobile.com` | Public API endpoint. | `AGENTS.md`; unauthenticated probes return 401, not 5xx. | 18 Sep |

### The disagreement, resolved

Codex's record said 181 runs the API **and** the live switch. Claude cautioned the
switch was "somewhere else". **Codex was right and Claude's caution was wrong.**

Claude's caution came from the five bad tracker rows having been tested on
`142.93.121.121` — which is a *retired* host, not a *different-from-181* host.
Claude inferred "the switch is elsewhere" from "the evidence came from the wrong
machine". That inference was unsupported.

**So: everything about calls, queues and recordings is retested on 181.**

---

## UNVERIFIED — do not rely on these

| Item | Status | What would settle it |
|---|---|---|
| The other 5 GitHub remotes (`uc1`, `uc2`, `uc3`, `ucaas`, `ucaas-india`) | Purpose unknown. Possible confusion/overwrite risk. | Owner to say which, if any, are live. |
| Deployment command(s) | `scripts/deploy-frontend.sh` exists; not proven to be the only path, nor safe under two concurrent publishers. | Board P0-7. |
| Who has access to each host | Unknown. `ucaas` is not in sudoers on 215; root SSH not established. | Owner. |
| Backup location beyond GitHub | None known. GitHub is currently the only off-box copy. | Owner. |
| Which command creates callee-leg-named recordings | **Unknown, stated rather than guessed.** `start_record.lua` provably never runs on them (0 of 232 EXECUTE lines); `dual_leg_record.lua` never invoked; `uuid_record` not logged at current level. | Raise FreeSWITCH log level, or trace one live WebRTC call. |

---

## Which machine tests which thing

| What is being tested | Where it must be tested |
|---|---|
| Website behaviour | The public website, and 215's build output |
| API permissions | 181 (`/var/www/prod/default-api`) |
| **Calls, queues, recordings** | **181** — FreeSWITCH is there |
| Database changes | The relevant database (host still UNVERIFIED) |
| Git safety | GitHub and the canonical repo on 215 |
