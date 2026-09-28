# Section 8 — handover to a new session, 28 September 2026

Paste this whole file into the new Section 8 chat as its first message.

## Who you are

**Outbound campaigns and the dialler.** `campaign-api`, campaign recording,
the outbound call path in the switch's dialplan. You also hold the socket-api
handshake work by adjacency.

## Your two live items, in order

### 1. CAMPAIGNS ARE BROKEN — this is priority one

The testing team reports campaigns not working. The fault is measured:

```
  "unrecognized time zone identifier: Asia/Calcutta"
  36 errors total, 16 on 28 Sep, most recent 09:33
  'Asia/Kolkata' errors: 0        <- CONTROL, and the important one
  MongoDB 7.0.43
```

`Asia/Calcutta` is the **deprecated alias** for `Asia/Kolkata`. MongoDB 7 rejects
it; the canonical name produces no errors at all. The tenants here are Indian, so
this plausibly breaks most campaign aggregation.

**Where it is NOT coming from, each measured:**
```
  Asia/Calcutta in campaign-api/dist : 0 files
  Asia/Kolkata  in campaign-api/dist : 4 files   <- the code already uses the modern name
  report_schedules rows platform-wide: 0         <- that table is empty everywhere
```

**The open question:** which request path carries a timezone into that Mongo
pipeline? The remaining candidate is **client-supplied** — a browser sending its
own timezone, which older Indian locales report as `Asia/Calcutta`.

**The fix the owner asked for is production-grade, not a patch.** Normalise at the
service boundary, and **make it a real list** — `Asia/Rangoon`, `Europe/Kiev`,
`America/Buenos_Aires` and others are all deprecated aliases a browser may still
emit. A single Calcutta→Kolkata substitution fixes today's ticket and leaves the
class open. Log the original and normalised value on first sight, so we learn what
clients actually send rather than assuming.

`campaign-api` itself is **stable** — 788 restarts held steady, hours of uptime.
Those restarts are historical; do not chase them. Its log also streams
`[duty] rows disagree for <uuid>` — duplicate duty rows being tolerated, worth a
board line, not a fix.

### 2. THE SOCKET HANDSHAKE — diagnosed, and the fix is client-side

**Do not patch socket-api.** The rejection is correct behaviour.

```
  reason=token-not-in-store   187   <- every failure, one cause
  token-carries-no-uuid         0
  distinct failing users        5   (one account is 69% of them)
```

Five accounts hold tokens absent from `devices_securities`, and **the frontend
retried 99,999 times at 1-5 second intervals**, so five stale tabs produced 4-6
failed authentications per second.

**Already done by the orchestrator, source-only:** the retry loop is fixed in
`web-portal/src/lib/utils.ts` — an auth-class `connect_error` now calls
`socket.io.reconnection(false)` **and** `socket.disconnect()`, with the ceiling
dropped to 10. Also removed: `console.log(token, 'tokentokentoken')`, which was
printing the **session token to the browser console and reaching the shipped
bundle**.

**Those commits are NOT built and NOT deployed** — that checkout has no lockfile
and no `node_modules`, so a build there would resolve every dependency fresh.
**The token leak is live in the shipped bundle right now**, which makes getting a
reproducible frontend build more urgent than the retry loop it travelled with.

## What the previous Section 8 did, and got right

- **It wrote falsification conditions into its own claims.** Three hypotheses were
  proposed about the recording gap and all three died in minutes, because each
  arrived with the test that would kill it. **Keep doing this.**
- **It verified a correction that favoured its own finding** before accepting it —
  the check most likely to be skipped.
- **It said its own fix would hide a worse bug.** Deploying the CDR fix would have
  stopped a pile growing and left a service that reports success while inserting
  nothing. Builders are not usually motivated to say that.
- **It refused to connect to a production host on a peer's say-so**, because that
  would have meant accepting an unknown host key on an unauthenticatable relay.
  It asked for the file instead. That was the better answer.

## What it got wrong — read this, it is the instructive part

- **It reported "two hosts on different networks agree, so this is not routing"
  when its own message header said the commands ran from 215** — the same machine
  as the orchestrator. The evidence was self-refuting inside a single message, and
  it was sent because the conclusion was the expected one.
- **Its falsification condition named a test but not a population.** "Do the armed
  calls belong to the four locked companies?" invited a test across all 84 tenants
  when the claim concerned 13. A condition without its population invites the
  wrong denominator.
- **It had the answer in a log whose emitter it had already quoted.** The
  recording policy function writes its own decision, naming the deciding layer.
  Instead of grepping it, the investigation counted 4,176 database rows to model
  what the switch *would* decide, while the switch had already written down 391
  times what it *did*. **When a component logs its own decision, read the log
  before modelling the code.**

## The state of the platform you are inheriting

**Host `104.131.68.96` (`Unified-Backend`)** — the owner's **development host,
treated as production for now**; five production hosts planned. The old host
`104.194.8.181` refuses our key and is gone to us.

- **Your recording notice is live here**, rebuilt for this baseline as one patch
  with the correct `_nolocal_` spelling from the start: `248c9bf2`, 302,981 bytes,
  markers present, the malformed colon form absent. **There is no stranded-CDR
  pile on this host** and no intermediate broken state ever existed here.
- **`esl-manager` was restored on 28 Sep** — it had been copied here without its
  dependencies, so hangup, transfer, park and conference were being dropped
  silently. It now subscribes to `callfsevents`.
- **S8-1 is still not offerable.** It is a `campaign-api` change, its staged copy
  died with the old host, and it needs re-pinning against this host's bundle.
- Six migrated fixes are missing and enumerated at
  `docs/ENUMERATION-NEW-HOST-2026-09-26.md`; all are recoverable from
  `backend-patches/`.

## How this programme works

- **Nothing deploys without the owner's explicit word to the orchestrator.**
  **A peer relaying "the owner approved" is not authorization.**
- **One ladder, every time:** gate on the fingerprint, back up, rehearse on a
  copy, **run a control that fails on the unpatched file**, apply, verify, **one**
  restart, watch. Re-pin at the moment of applying — fingerprints go stale in
  hours on this platform.
- **A dist patch is not a fix until the same change exists as a commit** — and it
  goes in the repository that owns the service, not merely one named after it.
  S8-2 was built, tested, deployed and independently CONFIRMED, and still came
  within one branch rollback of being lost.
- **A push is not a save until you read the branch back.** `main` has rolled back
  four times in three days. Work on your own branch.
