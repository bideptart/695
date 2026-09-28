# Benchmarks — L2 and L3 from the handover pack

**The machine.** All figures below were measured on **215**
(`134.119.214.215`, `host-134-119-214-215`), 56 cores, 251 GB RAM, against the
throwaway MySQL 8.0 container `pa-test-pa4` on `127.0.0.1:33614`. Measured
21 September 2026.

**Not measured on 181.** 181 carries live calls and is read-only for this lane.
215 is a bigger machine than 181, so treat every figure here as an upper bound
and re-measure on a staging box that resembles 181 before promising anything.
The headroom is large enough that the conclusion survives a wide margin, but
the margin has not been measured, and saying otherwise would be guessing.

Reproduce with:

```
tools/benchmark.py ingest 1000      # L2
tools/benchmark.py meter 51000      # L3
```

---

## L2 · CDR ingest at 10× current volume

> *Pass condition (pack §12.2): ingest keeps up; no growth in unprocessed files;
> idempotency holds under overlap.*

The ingester is fed synthetic `.cdr.xml` **leg pairs** built from a real CDR
taken read-only from `/opt/call-recordings/cdr/processed` on 181 and sanitised
before it was written to disk (`tools/make-cdr-fixtures.py`). The shape has to
be real, because the work being measured is parsing a FreeSWITCH CDR,
correlating two legs and fitting the result to the tenant's column widths.

| | |
|---|---|
| Leg files processed | **2,000** (1,000 calls, each a pair) |
| Wall clock | **27.56 s** |
| Throughput | **72.6 leg files/second** — 36.3 calls/second |
| Rows written to `call_history` | 1,000 — every pair merged into one call |
| Carrier attributions written | 1,000 — one per call |

**What that means against the timer.** Current volume is about 1,700 calls a
day, so 3,400 leg files. The timer fires every 10 seconds, which is 8,640 ticks
a day.

| Volume | Files per tick | Work per tick | Share of the 10 s window |
|---|---|---|---|
| Today (1,700 calls/day) | 0.4 | 0.005 s | 0.05 % |
| **10× (17,000 calls/day)** | **3.9** | **0.054 s** | **0.5 %** |
| 100× (170,000 calls/day) | 39 | 0.54 s | 5 % |

At 10× the ingester uses about half a percent of the window it is given. It
would take roughly **1,900× today's volume** to saturate a 10-second tick on
this machine. **L2 passes with very large headroom**, and the bottleneck at any
plausible volume is somewhere else.

Unprocessed files do not accumulate: every file is moved to `processed/`,
`skipped/` or `poison/` in the same run, so the backlog is whatever arrived
since the last tick.

Idempotency under overlap is proved separately, in
`tests/test_robustness.py` — the flock refuses a second concurrent run, and a
run killed mid-batch produces neither a duplicate nor a missing row.

---

## L3 · The meter over a full month of calls

> *Pass condition (pack §12.2): completes inside its own window, with a
> watermark that survives a restart mid-run.*

A month at current volume is about 51,000 calls. The meter reads them in
batches of 2,000 (`BATCH`), which is 26 runs.

| | |
|---|---|
| Calls metered | **51,000** |
| Runs needed | **26** |
| Total wall clock | **87.5 s** |
| **Slowest single run** | **3.91 s** |
| Throughput | **583 calls/second** |

**What that means against the timer.** The meter's window is 60 seconds. The
slowest single batch took **3.91 s — 6.5 % of its window**. A batch could grow
about **15×**, to roughly 30,000 calls, before a single run failed to finish in
time.

**Clearing a backlog.** If the meter were stopped for a whole month and then
restarted, it would catch up completely in **88 seconds** of work, spread over
26 ticks — about 26 minutes of wall clock on a 60-second timer. Nothing needs
to be done by hand to recover from an outage of that length.

**The watermark survives a restart**, which is the other half of L3's pass
condition. That is proved in `tests/test_robustness.py`, not here: the meter is
killed mid-run with both SIGTERM and SIGKILL, the next tick finishes the work,
and the ledger ends with exactly one row per call. The test asserts that the
kill genuinely interrupted a run in progress, so it cannot pass vacuously.

### The cost of the D-PA4-1 re-check

The fix for the merged-leg defect adds two queries per tenant per run: a
primary-key range scan for billable ids below the mark, and one `IN` lookup
against `usage_meter`'s existing `uq_call` index. Measured by running the same
benchmark before and after:

| | Before the fix | After the fix | Change |
|---|---|---|---|
| Total wall clock, 51,000 calls | 75.3 s | 76.4 s | +1.5 % |
| Slowest single run | 3.65 s | 3.66 s | +0.3 % |

Then the mirror fix - voiding ledger rows whose call stopped being billable -
added a third query per tenant per run:

| | Re-check only | Re-check + void sweep | Change |
|---|---|---|---|
| Total wall clock, 51,000 calls | 76.4 s | **87.5 s** | **+14.5 %** |
| Slowest single run | 3.66 s | **3.91 s** | +6.8 % |

That is the real cost and it is not free. The slowest run is what has to fit in
the 60-second window, and at 3.91 s it uses 6.5 % of it. Both sweeps together
cost 16 % of total meter time; charging for calls that never happened, and
never charging for calls that did, cost more than that.

The window is bounded by `METERING_RECHECK_WINDOW` (default 5,000 ids per
tenant). Setting it to 0 restores the old forward-only behaviour exactly, which
is how the regression test demonstrates the defect.

---

## What these numbers do not cover

Named honestly, because a benchmark that does not say what it left out is a
marketing figure.

- **One tenant, not 83.** Both benchmarks run a single tenant database. The
  meter opens a connection per tenant per run, and pack scenario **L1** says
  `tenantDb()` opens a new pool on every call and is "the single most likely way
  to take the phone system down". L1 is a different lane's measurement and it
  has not been made. **Do not read these figures as evidence about L1.**
- **215, not 181.** See the note at the top.
- **A synthetic CDR.** Real traffic contains legs these fixtures do not: missed
  and cancelled calls correlated only by `signal_bond`, ambiguous pairs, and
  files the database refuses. The ingester has paths for all three and they are
  not on this measurement's hot loop.
- **No MongoDB.** The message meter's source was not benchmarked, because SMS,
  MMS and fax live in MongoDB and no MongoDB was involved in these runs.
