# The five-host production split — the factual base, 28 September 2026

## Owner decision on record

**28 September 2026.** `104.131.68.96` (`Unified-Backend`) is the **development
host**, treated as production for now. **Five production hosts are planned**, with
the monolithic / microservices / other structure to be chosen on a researched,
industry-standard basis.

Two consequences follow immediately and are recorded here so nobody has to
re-derive them:

1. **Do not re-cut the 34-step c1-guard ORDER onto this host.** The six fixes lost
   in the migration all exist as committed patchers. Re-anchoring them against a
   host that is about to be replaced spends days of ladder discipline on a target
   with no future. **They should be re-anchored once, against the real production
   baseline, when it exists.** What matters between now and then is that the
   patchers remain committed and findable — which they are.
2. **"Deployed on 104" is not "in production."** Anything applied here is applied
   to a development host standing in for production. The two deployments that have
   gone on it (the recording notice, the recording-control tenant gate) must be
   re-applied to the real hosts and must not be assumed present there.

## What runs on the single host today — measured, not assumed

`104.131.68.96`, 2026-09-28. 8 CPU, 15 GB RAM (9.1 GB available), 309 GB disk at
16%, load 0.61 / 0.89 / 0.95.

**26 application services under pm2, 3,179 MB resident.** And on the *same box*:

| | |
|---|---|
| SIP edge | **Kamailio — 26 processes** |
| Media / switch | FreeSWITCH (docker `mcm-freeswitch`), `mcm-livekit-sip` |
| Relational store | MySQL — `mycountrymobile_db` plus 84 tenant schemas |
| Document store | MongoDB 7.0.43 |
| Message bus | NATS |
| Cache | Redis |

**The load is not the problem.** 0.6–0.95 on eight cores, 9 GB of memory free.
The problem is that **the SIP edge, the media plane, both datastores, the bus, the
cache and every API share one failure domain** — which is precisely what turned the
loss of `104.194.8.181` into a total outage rather than a degraded service.

## The seams the inventory already shows

Stated as observations, not as a recommendation — the design is a separate piece of
work and this is its input.

| Candidate host | What would sit on it | Why these belong together |
|---|---|---|
| **SIP edge** | Kamailio, `mcm-livekit-sip` | Public-facing, UDP/5060, its own scaling and DDoS profile. Nothing else should share its fate |
| **Media / switch** | FreeSWITCH, `fs-xml-api`, `fs-directory-manager`, `recording-control`, `call-manager-api` | All hold or serve the switch; `fs-xml-api` holds the ESL socket. Latency-sensitive and CPU-bursty |
| **Data** | MySQL, MongoDB, Redis | Backup, restore and failover are one discipline. Also the one tier where "restore from snapshot" has to actually work |
| **Core APIs** | `default-api`, `tenant-api`, `socket-api`, `socket-presence-api`, `security-api`, `media-api` | Synchronous request path; what a browser waits on |
| **Async & integrations** | `campaign-api`, `notification-api`, `sms-api`, `chat-api`, `chat-agent`, `queue-agent-service`, `unified3-ai-service`, NATS, and the four CRM connectors (`odoo`, `espocrm`, `composio`, `crm-integration`) | Queue-driven, retryable, third-party-dependent. A connector wedged on someone else's API should never slow a call |

## Evidence from this month that should shape the design

These are not hypotheticals; each cost real time in September.

- **A single host loss took everything.** `181` became unreachable and SIP, media,
  data and all APIs went together. A five-way split is worth it for this alone.
- **NATS with no consumer silently drops work.** On this host `esl-manager` is the
  only subscriber to `callfsevents` and it does not run, so every hangup, transfer,
  park and conference request is dropped with no error anywhere. **A bus without a
  liveness check on its consumers is a silent-failure machine.**
- **A service that exits on a dropped database connection is not resilient.**
  `default-api` accumulated 303 restarts doing exactly that. Splitting the data tier
  onto its own host makes the network hop between them *more* likely, not less — so
  connection resilience has to be designed in, not assumed.
- **Deprecated timezone aliases reach the database.** `Asia/Calcutta` from a client
  breaks a Mongo aggregation. Input normalisation belongs at a service boundary, and
  a five-host split multiplies the number of boundaries.
- **A secret that lives in one service's `.env` and is read by another.**
  `recording-control` reads `JWT_SECRET` and `DB_*` from
  `/var/www/prod/default-api/.env`. **That works only while they share a filesystem.**
  Across five hosts it does not, and every such cross-read has to be found before
  the split, not during it.
- **State that exists on one disk is state that can be lost.** Two deployments and
  a specification each came within one incident of being unrecoverable this month.

## What this document is not

It does not choose monolith, microservices or anything between; it does not size the
hosts; it does not name a provider or a failover strategy. **It is the inventory and
the constraints**, so that whoever designs the split argues from what runs rather
than from a reference architecture.
