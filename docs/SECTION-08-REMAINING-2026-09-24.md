# Section 8 — what is verified, what is left, and how to ship it safely

**24 September 2026.** Written after the owner confirmed real calls were placed to
India and that queues and campaigns were exercised. Everything below is measured
on 181 (`reliablesite`) and 215 today, with a control on every count.

---

## 1. S8-2 — the recording-notice fix is now LIVE-PROVEN on real traffic

This is the one that was owed. It is answered.

| Check | Result |
|---|---|
| **The patched instruction armed on real calls** | **9** occurrences of `nolocal:execute_on_answer` in the live log |
| **The old blocking form** | **0** — it has not appeared once since the deploy |
| Outbound dialplan requests since the deploy | **90** |
| The owner's test number `917867869278` | **74** log mentions |
| The caller ID `+12135107512` | **105** |
| **New wedged channels** | **0** |
| CONTROL: total dialplan requests | **1,971** |
| CONTROL: invented marker | **0** |

**Zero new wedges across 90 outbound calls in roughly 24 hours**, against a defect
that previously produced two in a 53-minute window. The only rows on the switch are
the known pre-fix pair from 2026-09-23 11:59:14.

**What is still not proven, and only a person can close it:** whether the customer
*heard* the notice, and — the second fault — whether the agent *stopped* hearing it.
The mechanism is proven; the audio is not. One sentence from whoever placed the
call settles it.

*Method note: the first three attempts at this measurement returned all-zeros, and
each time the CONTROL returned zero too. Once from a `--since` the journal would
not honour, once from shell quoting that collapsed 58,730 lines into one string.
The numbers above come from writing the journal to a file first. **A zero beside a
dead control is not a measurement.***

---

## 2. What is actually live on 181 right now

| Service | State |
|---|---|
| **fs-xml-api** (the switch) | `dialplan_service.py` sha256 `38905f2ac33c885f`. **Our S8-2 fix is present and intact** — `nolocal:execute_on_answer` 2, `MCM_RECORDING_NOTICE_ASYNC` 2, against a `company_licence_count` control of 2. **The file changed again after our deploy** (another lane) and our change survived it |
| **campaign-api** | bundle `cbcf0062f8eca07e`, mtime 23 Sep 13:26:52, process 13:26:56 — process newer, so what is running is what is on disk. **Deployed again by another lane after our staging** |
| campaign-api: D14 caller-ID LRU | **DEPLOYED**, working |
| campaign-api: D18 cross-campaign cap | **DEPLOYED but INERT** — cap off, 0 companies using it |
| campaign-api: D19 disposition outcome | **DEPLOYED but NEVER FIRES** — the screen that sets its flags is not deployed, *and it carries the security defect S8-1 fixes* |
| default-api: D16 notes-disposition | **DEPLOYED**, live in two non-`.bak` files |

---

## 3. What is built, proven, and NOT deployed

**All seven re-proven today against the bundle that is live now**, not against the
one they were written for. 124 modules re-parse, ALL OK, for every one.

| # | What | Why it matters |
|---|---|---|
| **S8-1** | **The security fix.** A one-digit `contactPhone` marks roughly a tenth of a company's leads COMPLETED across every campaign in one request. Intra-tenant, total within a company | **This is a live hole in code we deployed.** It has never fired — `[disposition]` 0 against a `[dialer]` control — because the screen that would trigger it is not live. Deploy the screen without this and the hole opens |
| S8-3a-1 | `patch_company_line_ceiling.py` | Board shows "3 up of 40 lines" |
| S8-3a-2 | `patch_company_total_lines.py` | Stops outbound starving the same company's inbound queue |
| S8-3a-3 | `patch_predictive_needs_message.py` | API refuses a predictive campaign with no no-agent message |
| S8-3a-4 | `patch_upload_header_aliases.py` | A customer's own spreadsheet imports |
| S8-3a-5 | `patch_disposition_outcome_b.py` | Callback-owed and retry-after outcomes |
| S8-3a-6 | `patch_company_campaign_limits.py` | The settings actually persist |

**Website:** `feat/section8-phase2-settings` is **95 commits ahead of `main`, not
merged, not deployed.** Every new screen is in that pile. **I have not built or
typechecked it today** — that is an unverified gap, stated rather than glossed.

---

## 4. HELD DELIBERATELY — do not deploy these

| Item | Why held |
|---|---|
| **S8-3b** `patch_outbound_channel_limit.py` | The outbound ceiling. **Held, and now for a proven reason:** if built by counting `show channels` rows it would refuse legitimate calls against sessions that ended hours ago. The inbound ceiling is safe because it uses `mod_hash`, which releases on hangup — proven with a control (a live company reads 1; a company with two dead rows and no session reads 0). **Build it on `mod_hash` or not at all** |
| **S8-7** `show channels` is fiction | **Reporting defect, not a call-path defect.** It has produced four wrong conclusions in two days, two of them mine. Fix it where numbers are *displayed*, never where calls are *gated*. A `uuid_exists` filter on the call path was scoped and refused: fixes nothing, adds a round trip to the inbound critical path, introduces a fail-open question where none exists |

---

## 5. Production precautions — what actually caught things this week

These are not theory. Each one caught a real fault in the last four days.

1. **Re-take the before-fingerprint at the moment of deploying.** campaign-api's
   bundle has moved **three times in four days**; the switch file has moved
   **four times**. Every fingerprint in a run sheet is dated the moment it is
   written. *(This week: my run sheet's expected result went stale twice.)*
2. **The after-fingerprint must CHANGE.** `harness.py` prints
   `applied … ALL OK` while patching a temp copy it then deletes. A command that
   succeeds loudly and does nothing is how a false DEPLOYED is recorded.
3. **Process start time must be NEWER than file mtime**, or the patch is on disk
   and not running.
4. **Parse every file on the service, not only the one you changed.** Another
   lane's patcher ran twice, duplicated an import, and left `default-api` unable to
   start — dormant for four hours because the running process held the old module,
   on a service with `autorestart: True` and 239 restarts behind it. **The exposure
   was never "until someone restarts it", it was "until the next crash".** It was
   caught by a gate that refused a file its own package never touches.
5. **Guard the patcher against a double apply**, which was that root cause. Ours
   are proven: three consecutive applies, one result, marks appearing once not
   twice.
6. **Every zero needs a control that could fail.** Four measurements this week
   returned zero because the *query* was broken — a piped exit code, an exit-128
   with empty stdout, a `--since` the journal ignored, and shell quoting that
   collapsed a log into one line. **A zero beside a dead control is not a
   measurement.**
7. **One change per deploy window**, and not while another lane is deploying to the
   same service. Three parties patched campaign-api in three days.

---

## 6. The order I would ship in

1. **S8-1, the security fix, alone.** It closes a hole in code we put there. New
   expected fingerprint `ef13b392a5560b3c` — re-verify the before-fingerprint reads
   `cbcf0062f8eca07e` first.
2. **Confirm the audio** on S8-2 — one sentence from whoever made the India call.
   That closes the last open question on something already live.
3. **The six campaign-api patches as one batch**, after S8-1 has been watched.
4. **The website**, once someone has built and typechecked it — which nobody has
   today.
5. **S8-3b and S8-7 stay held** until scoped as section 4 describes.

**Nothing here is CONFIRMED.** That word belongs to an independent auditor working
from the live files, and I do not mark my own work.
