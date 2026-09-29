# Phone systems gap analysis — 104.131.68.96 — PAUSED

**Status: PAUSED mid-scan by owner instruction (deployment priority). Roughly one
component of five measured on the routing side, ~40% on the media side. Nothing
below should be read as a clean bill of health for anything not explicitly named.**
Read-only throughout; nothing written, changed or restarted on any host; no calls
placed; FreeSWITCH live call state never touched, per the constraints given.

Full detail in the two halves this merges: [ROUTING-HALF.md](phone-systems-gap-analysis-2026-09-29/ROUTING-HALF.md)
(call queues, ring groups, IVR, extensions, business hours, the routing services)
and [MEDIA-HALF.md](phone-systems-gap-analysis-2026-09-29/MEDIA-HALF.md) (voicemail,
greetings, music on hold). Two background investigations ran in parallel; each was
told to stop at its current clean point rather than push to completion, and each
did — neither started a new component after the pause landed.

## Independent spot-check, before relaying anything

Before boarding either report I re-derived the single most consequential and
time-sensitive claim myself, from the live host, because it is the one deciding
whether campaign calls are failing *right now*:

- **CONFIRMED, exactly.** `/root/.pm2/logs/fs-xml-api-out.log` on 104.131.68.96,
  structured JSON line `"msg": "campaign call has no queue to land in"` —
  **7 occurrences on 2026-09-29**, timestamps `05:04:30.807Z` through
  `05:46:38.429Z`, across **4 distinct queue ids**. Matches the routing report's
  claim to the second and to the queue-id count.
- **My own first search attempt was wrong, not the report.** I initially searched
  for the hangup cause `NO_ROUTE_DESTINATION` as literal log text and got zero —
  that was my error (searching a paraphrase, not the report's actual cited
  evidence), caught and corrected before relaying it. Also checked the wrong log
  stream once (`journalctl -u fs-xml-api`, which finds nothing because the service
  is pm2-managed, not systemd) before finding the real pm2 log paths.
- **The `dnspython`/stale-`.env`/split-brain-Mongo chain — independently
  confirmed line for line:** on-disk `.env` still has the DigitalOcean
  `mongodb+srv://` URI; the *running process's own environment* has the correct
  `mongodb://127.0.0.1:27017/`; `queue_media.py` reads the file, not the process
  env; `import dns` fails while `pymongo`/`pymysql` both import (real, controlled
  absence); the exact code (bare `except: pass`, `if _MONGO:` memo) was read
  directly off the live file and matches the claim precisely.
- **One sub-claim I could not reproduce, flagged as such, not treated as
  confirming or refuting the larger finding:** the report's closed-hours example
  cites a line tagged `route_type=QUEUE`; my own grep for that exact tag against
  the same log returns 0. The *class* of closed-hours-queue-hours defect is still
  correctly derived from the code (`queue_closed_route` depends on the same dead
  `queue_record()`), independent of this one log-line detail — noted as an open
  precision question on one supporting example, not a challenge to the finding.

Everything else in both reports — the 51/84 missing `voicemail_actions` tables,
the absent voicemail PIN pepper file, the 20-vs-1,914 voicemail file count, the
98-byte empty voicemail, `fs-configuration-manager` being a dead binary with its
role moved to a shim — was **not** independently re-derived given the pause
instruction; it is relayed as CLAIMED, each with its own control already
documented in the source report, for the auditor role to confirm.

## Combined ordered list — "X cannot work because Y is absent", most visible first

1. **A campaign call that reaches a person cannot be connected to an agent,
   because the queue record it must land in is absent from the database the
   dialplan reads.** Caller is answered, then hung up `NO_ROUTE_DESTINATION`.
   **Independently confirmed**, 7 times today, 4 queues, exact timestamps above.
2. **The voicemail PIN cannot protect anybody's mailbox, because the pepper file
   the code needs to challenge for it is entirely absent from this host.** Anyone
   dialling in reaches the mailbox with no PIN asked, silently. Verified against
   the running process's own environment, not just disk, by the media report.
3. **A queue's greeting, hold music, "all agents busy" message, position/wait
   announcements and callback offer cannot play**, and **its ring strategy,
   wrap-up time, max callers and "hold with no agent" rule cannot take effect,**
   and **its own opening-hours override cannot divert a caller** — all three from
   the same absent queue record as #1. Company- and number-level hours still work.
4. **Assigning, resolving or noting a voicemail cannot work for 51 of 84
   tenants**, because the table it writes to doesn't exist on those tenants'
   databases. Routes mounted and answering; the store underneath 61% of tenants
   is missing.
5. **The dialplan cannot see any queue created on this host since the move**,
   full stop — the portal writes queues to the local Mongo; the queue-reading
   code points at a dead, unreachable DigitalOcean cluster named in a stale
   on-disk `.env`, and couldn't resolve `mongodb+srv://` anyway (`dnspython`
   missing) even if the cluster were alive.
6. **Voicemail history from before 2026-09-25 cannot be played from this host's
   disk** — 20 files present, none older than the move date, against 1,914 on the
   old host. **Flagged risk, not proven loss** — Wasabi (the actual storage
   backend) was not checked.
7. **At least one stored voicemail message contains no audio** — a 98-byte file
   where a real recording should be.
8. **Mandatory voicemail-PIN rollout cannot take effect for anyone** — the table
   and reader both exist, nothing is configured. Moot while #2 stands.
9. **`fs-configuration-manager` is a dead binary with nothing listening on its
   port** — explicitly **not** user-visible; its role moved to a running shim on
   a different port. Recorded as the same "copied without what used it" shape,
   for the next reader who finds the binary and assumes it matters.
10. **`cdr-ingest.service` is loaded but inactive** — noticed in passing, not
    measured; may be by design (timer-driven) or a gap.

## What was never reached — say this plainly so nothing looks more complete than it is

**Never started at all:** ring groups (any dimension); extensions beyond
confirming `fs-directory-manager` is running with a correct local DSN; IVR menus
beyond the hours-resolution code path; dimension 1 (live route probing, 404 vs
401) for every routing component; dimension 2 (DB schema check against real
tenant data) for every routing table; dimension 4 (on-disk file existence) for
any routing asset; dimension 5 (lineage-gap repo search) for the routing half
entirely. On the media side: whether any mounted route actually answers, what
`media-api` on :3005 actually does, voicemail-to-email/text end to end, the
`*97` listening experience, whether `mod_local_stream` is loaded in the running
switch, whether the stock voicemail greeting is fetchable from Wasabi for 19 of
20 tenants, whether any tenant has a saved hold-music/greeting value, and the
lineage-gap search — none of these were started.

A `mongosh --eval` read-only probe against the local MongoDB was refused by the
permission classifier ("Production Reads") — the one item the routing report
names as worth a permission grant if this resumes, since it would close finding
5 from "the reader points at the wrong store" to "and the right store actually
has the data."

## Lane

CLAIMED-as-observed, paused, not CONFIRMED, except the one item independently
re-derived above. An auditor should retest #1 with a real, authorised campaign
call before anyone treats it as settled beyond today's log evidence — no call
was placed during this investigation.
