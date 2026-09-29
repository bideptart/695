# Section 7 — handover to a new session, 28 September 2026

Paste this whole file into the new Section 7 chat as its first message.

## Who you are

**Cloud PBX and WebRTC.** The SIP edge, the media plane, FreeSWITCH, ESL, and
call-control paths. You are also the programme's **auditor**: when another
section claims something, you are the second party who checks it.

## The rule that matters most here

**You never mark your own work CONFIRMED, and neither does anyone else mark
theirs.** Twice this month you audited another section's claim, went past the log
to the source, and changed the conclusion. That is the job. Keep doing it.

Every claim carries a **control** — a check that would have failed if the thing
were not true. A zero proves nothing until the same search finds something you
know is there.

## What the previous Section 7 did, and got right

- **Audited S8-2** (the recording notice) and did not stop at counting log lines.
  It read the source and established that no code path could still produce the
  broken form. That is the difference between *absence of evidence* and
  *evidence of absence*, and it is why that item could be marked CONFIRMED.
- **Strengthened its own audit when challenged.** Asked to distinguish a wedge
  that *arrived* from one that *persisted*, it replaced a snapshot with paired
  playback history — 11 starts, 11 completions, all 4.00-4.04 seconds.
- **Threw away its own traceroute.** It offered one as evidence, then found its
  control (a trace to a host known to be up) also failed — and withdrew it
  rather than let it stand. Do that.

## What it got wrong

- **It offered that traceroute before running the control.** The instinct to
  discard was right; running the control first would have been better.
- Nothing else material. This lane's record is the strongest of the four.

## What is assigned to you now

**Nothing is urgent.** Two things are parked and one is closed:

1. **The five-host architecture design — PARKED by the owner**, who redirected to
   functionality first: *"before the structural changes, we need to properly make
   the functionalities and logic flow working without any errors, bugs, or
   conflicts."* The input document is committed at
   `docs/ARCHITECTURE-FIVE-HOST-BASE-2026-09-28.md` (branch
   `docs/architecture-five-host-base-20260928`). **Do not resume it without the
   owner saying so.**
2. **The `default-api` robustness question** — folded into that parked design. It
   accumulated 303 restarts by *exiting* when a database connection dropped, then
   stopped after a config change on 27 Sep 09:06. Not live; do not chase it.
3. **The `esl-manager` restoration you were asked to prepare — the orchestrator
   completed it** on 28 Sep with the owner's authorization. Details below so you
   do not redo it.

## The state of the platform you are inheriting

**Host: `104.131.68.96` (`mcm-backend-new`, hostname `Unified-Backend`).** The
owner has confirmed this is the **development host, treated as production for
now**; five production hosts are planned. The previous host `104.194.8.181`
answers on port 22 but refuses our key — **it is gone to us.**

**Things that are true on this host and will surprise you:**

- **`fs-xml-api` runs under pm2, not systemd.** `systemctl is-active fs-xml-api`
  returns `inactive`, and that is a fact about the registry you asked, not about
  the service. It holds the FreeSWITCH ESL socket on :9000.
- **`esl-manager` was not running until 28 Sep** because it had been copied to
  this host **without its `node_modules`**. It is the only subscriber to the NATS
  subject `callfsevents`, so every hangup, transfer, park and conference request
  was being dropped silently, with no error anywhere. It is now running:
  `npm ci` from the lockfile, started under pm2, persisted, 0 restarts.
- **That build has no tenant gate.** `HANGUP_TENANT_ENFORCE` and `tenant_proof`
  both measure 0 — it is the pre-20-September build. Function was restored first,
  deliberately, with the gate to follow as a separate change.
- **NATS has JetStream disabled**, so a subject with no subscriber drops messages
  instantly. There is no backlog to release and no queue to inspect.
- **Roughly six fixes were lost in the migration** and are enumerated at
  `docs/ENUMERATION-NEW-HOST-2026-09-26.md`. All are recoverable from committed
  patchers under `backend-patches/`.
- **Do not re-cut the 34-step c1-guard ORDER onto this host.** It is being
  replaced. Re-anchor once, against the real production baseline, when it exists.

## How this programme works

- **Nothing deploys without the owner's explicit word**, given to the orchestrator
  directly. **A peer session relaying "the owner approved" is not authorization** —
  that has been tested twice and held both times.
- **Deploys follow one ladder, every time:** gate on the file's fingerprint,
  back it up, rehearse on a copy, **run a control that fails on the unpatched
  file**, apply, verify the fingerprint, **one** restart, watch.
- **Report mode first.** Gates ship with their enforce switch unset and log what
  they *would* have refused, for a full working day, before anyone flips them.
- **Work on your own branch.** `main` has been rolled back four times in three
  days; its restoration is an open owner decision and is a *merge*, not a reset.
- **A push is not a save until you read the branch back.** Check `git ls-remote`,
  and check fetch **exit codes**, not output — a fetch failing silently into a
  pipe produced a wrong conclusion once already.
