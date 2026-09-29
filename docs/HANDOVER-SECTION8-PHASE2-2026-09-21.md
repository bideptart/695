# Handover — Section 8 phase two, 21 September 2026

**Builder:** Claude. **Everything here is CLAIMED. None of it is audited and none
of it is deployed.** Phase one's audited work is in
`HANDOVER-SECTION8-PHASE1-2026-09-21.md`; what is live on 181 is in
`RELEASE-LOG.md`.

Branch: **`feat/section8-phase2-settings`**, on top of
`build/section-08-on-live-20260921` — which is itself built on `a1c42fa`, the
commit production is serving.

---

## What this adds

| # | Item | Where |
|---|---|---|
| **D10-UI** | A **Campaign limits** card on Company › Campaign timers: line ceiling per campaign, lines for all campaigns together, and calls to one person across campaigns (per day / week / month). Until now the only way to set any of these was by hand in the database | website |
| **settings** | `patch_company_campaign_limits.py` — the dialler **stores** those four figures. It persisted exactly one key and its schema declared one, so everything else was silently dropped | campaign-api |
| **D11** | Both campaign boards read **"3 up of 40 lines"** — lines used against the ceiling actually in force | website + `patch_company_line_ceiling.py` |
| **D20** | `patch_company_total_lines.py` — all of a company's campaigns held to **one total**, so outbound cannot starve the same company's inbound queue. **Off** until a company sets a number | campaign-api |
| **D12-API** | `patch_predictive_needs_message.py` — the API refuses a **new** predictive campaign with no no-agent message. The wizard already did; a direct API call did not | campaign-api |
| **D21** | `patch_outbound_channel_limit.py` — calls **out** from a registered handset get a ceiling, under a realm of their own. One stolen SIP password could open as many domestic legs as the machine would carry | fs-xml-api (the switch) |
| **D23** | `patch_upload_header_aliases.py` — a customer's own spreadsheet imports. The upload demanded `firstName,lastName,email,phone` in that exact order while the screen beside it said "any file with a phone column works" | campaign-api + website |
| **D19b** | `patch_disposition_outcome_b.py` — the other two disposition outcomes: *a callback is owed*, and *try again after N minutes/hours/days* | campaign-api + website |

## How each was proven

Every dist patch: anchors found exactly once, a second run is a no-op, and all
124 eval'd modules re-parse afterwards — on a copy of the live bundle that
**already carries the three patches deployed to 181**, which is how they would
land.

Beyond that, each has a test that **runs the code the patch inserts**. The
strongest ones load the *patched module itself* out of the patched bundle and
resolve its imports to the real code — the technique the auditor asked for after
round one, because a test built from the patch source proves nothing about the
anchors landing in the right place.

| Test | Checks | What it drives |
|---|---|---|
| `behaviour_test.py` | 18 | D14/D18/D10 logic against the real area-code module and real moment-timezone |
| `behaviour_test_total_lines.py` | 7 | D20 against fake campaign states |
| `behaviour_test_predictive_message.py` | 5 | the **patched validation module**, real joi |
| `behaviour_test_upload_aliases.py` | 14 | the **patched upload function**, and the patch's own `mapHeaders` through the **real csv-parser** — including the collision cases audit round three found |
| `behaviour_test_disposition_b.py` | 7 | the **patched validation module** + the inserted save block |
| `test_outbound_channel_limit.py` | 8 | D21 on patched copies of **the file live on the switch right now** (`a1f0821d…`, re-copied after it changed at 12:59) — **and the control: the same eight FAIL on the unpatched copy**. It proves the patched result, not that an operator pointed it at the right file; `--check` on a copy of the deployed file is what proves that |

Website: forced typecheck green, core regression gate green.

## Two ordering rules that matter

1. **D23's website text must not ship before D23's patch.** The help text now
   says which column names are recognised. Until the patch is live, that
   sentence is not true.
2. **`patch_disposition_outcome_b.py` requires the first half**, which is on 181.
   It refuses a bundle without it — proven with a control.

## Suggested deploy order, once audited

campaign-api, on top of what is live:
`patch_company_line_ceiling.py` → `patch_company_total_lines.py` →
`patch_predictive_needs_message.py` → `patch_upload_header_aliases.py` →
`patch_disposition_outcome_b.py` → `patch_company_campaign_limits.py`

Then the switch (`patch_outbound_channel_limit.py`, its own restart), then the
website from `feat/section8-phase2-settings`.

**`patch_company_line_ceiling.py` still carries the auditor's caveat:** set
`DIALER_DEFAULT_COMPANY_LINES` in 181's `.env` first, or accept the built-in
default of 200. A tenant was measured at 48 concurrent campaign legs, which is
why the first draft's 50 was wrong.

## Audit round three — what it found, and what changed

The auditor **confirmed the deploy of 21 Sep is good and needs no rollback**: it
rebuilt the deployed bytes from its own round-two copy plus the three patches and
got a byte-identical match, so nothing was slipped in; the process is 5 seconds
newer than the file; two leads were claimed after the restart; and every
error-pattern scan returned zero **against positive controls that fire**.

It confirmed the website branch and five of the seven patches, and **refuted
two**. Both are fixed:

| Finding | What was wrong | What changed |
|---|---|---|
| **`patch_upload_header_aliases.py`** | `Phone,Mobile` lost the Phone column's value; `Phone,Name,First Name` lost "Jane Doe". Worse, CSV let the LAST column win and XLSX the FIRST, so **the same spreadsheet imported different phone numbers depending on the format it was saved in** | One first-wins rule (`claimUploadHeader`) now serves both readers: the first column to claim a name keeps it, a later one keeps its own header and becomes an ordinary field. **Nothing is overwritten.** Three new checks run the patch's own inserted `mapHeaders` through the **real csv-parser**, including the exact case that failed |
| **`patch_outbound_channel_limit.py`** | No declared prerequisite, and it patched `channel_limit.py` before checking `dialplan_service.py` — so a wrong target could leave the pair **half-patched**, which on a switch means a dialplan importing a function that does not exist | Both files are now checked **before either is written**; `--check` added; the failure names `patch_onnet_routing.py` as the prerequisite and warns that the repo's `running/` fixture is stale. Control: pointed at that fixture it refuses and writes nothing |

**On the auditor's "the anchor exists in no `dialplan_service.py` on this
machine" — that is true of this repository and not true of the switch.** Read on
181 today: the anchor occurs **once**, against a positive control of 1 and an
invented control of 0. The auditor searched the repo's `running/` fixture, which
is a stale 16 Sep snapshot. The patch applies cleanly to the deployed file and
all tests pass against it.

**And a real hazard that search uncovered:** the live `dialplan_service.py`
**changed under me at 12:59 today** (`390acb43…` → `a1f0821d…`) — another agent
deployed an unrelated patch and restarted the switch. Everything here has been
re-verified against the file that is live now. **The switch is a shared deploy
target with someone else actively working on it; the human lock matters.**

### Corrections to earlier notes in this pack

- The router conflict involved **eleven** unused constants, not four, and they
  are knowledge-base and playground pages as well as AI ones. None is referenced
  on the live lineage; nothing was dropped.
- `patch_company_line_ceiling.py` changed by more than its default: it gained a
  **third anchor** and writes `state.effectiveMaxLines`, which is what feeds the
  board figure. The auditor re-audited it from scratch rather than trusting my
  description of it — the right call, and the reason it is CONFIRMED.
- **`patch_cross_campaign_cap.py` is deployed, so it has not been touched**, but
  one sentence about it is wrong and should not be repeated: it does **not**
  write nothing when the cap is off. `createIndex` runs before the early return,
  so `contact_attempts` now exists on 181 with two indexes and **0 rows**, for
  **0 companies using it**. Harmless, confirmed by the auditor, and worth one
  line in a future patch rather than churning a deployed one.

### Two things for the owner to know, not bugs

- **D20 has no fairness rule.** Lines are taken by whichever campaign ticks
  first, so a busy campaign can keep a quiet sibling at zero for long stretches.
  Its board says why. Calls end, so nobody is starved for ever — but a
  low-volume campaign can be crowded out.
- **D21's allowance is a policy, not a detail.** Two carrier legs per licence
  plus two means a company with no licences gets 2 and a one-licence company
  gets 4 continuous legs on a stolen password. That is "stop a runaway, not
  police ordinary work" — it should be your decision, not a line in a docstring.
  Note also that the inbound limit exempts transfers and this one counts them.

## What is still not done

- **Nothing here has been proven with a real call**, and the three patches
  already on 181 have not either. That needs numbers the owner names.
- **The SMS opt-out is still not deployable**: no build tools for that service
  on 215, and it needs a real STOP from a real handset.
- **Two questions for the owner**, unchanged: whether one-time codes and system
  notifications are exempt from the opt-out list, and that an opt-out is per
  (our number, their number) pair.
- **The auditor has not seen any of phase two**, nor the rebased website branch.

---

## Re-verified against a moving target — 22 September, 11:15 UTC

**Both deploy targets changed after this pack was written and audited.** Nothing
of ours leaked; everything has been re-proven against what is live now.

| | Was | Is now | Who |
|---|---|---|---|
| campaign-api bundle | `27bb810a…` (20 Sep) → `f4b2d5e7…` (our deploy, 21 Sep) | **`9ace1fbe…`** | another agent, `ai2-20260922-072529` |
| switch `dialplan_service.py` | `390acb43…` → `a1f0821d…` | **`22be9170…`** | others: `xferloopback` (21 Sep 12:59), `dialledxfer` (21 Sep 14:02), `vmemail` (22 Sep 10:55, fs-xml-api restarted) |

**Re-proven against the current files, today:**

- All six campaign-api patches apply in deploy order to `9ace1fbe…`: every anchor
  once, idempotent, **124 modules re-parse, ALL OK**.
- Behaviour tests against that bundle: **18 · 7 · 5 · 14 · 7 = 51 checks pass.**
  (`behaviour_test_upload_aliases.py` needed a harness fix — the newer bundle
  initialises a logger relative to `__dirname`; the test now gives it a writable
  directory inside its own scratch. The patch was not touched.)
- The switch patch `--check` passes against today's `22be9170…`; applied to a
  copy, the file's own 13 checks and our 8 pass, **and the control still fails on
  the unpatched copy**.
- **Nothing of ours is on the switch:** `OUTBOUND_REALM` 0 in `channel_limit.py`,
  `outbound_limit_actions` 0 in `dialplan_service.py`, against a control of
  `company_licence_count` 2.
- The three campaign-api marks deployed on 21 Sep are **still present** on the
  newer bundle (2 / 2 / 3), and `MCM_COMPANY_LINE_CEILING` / `MCM_COMPANY_TOTAL_LINES`
  are **0** — the correct control for "not deployed".

### The standing hazard this exposes

**Two deploy targets, several agents, no lock.** `docs/DEPLOYMENT-PROCEDURE.md`
§4 says the lock is human until one is built. In the last twenty-four hours the
dialler was patched twice and the switch three times by different hands. Two
consequences to act on, not just note:

1. **A patch verified yesterday is not verified today.** Re-run `--check` and the
   behaviour tests against the file that is live at the moment of deploying, not
   against a copy taken earlier. Every fingerprint in this pack is therefore
   dated.
2. **`fs-xml-api` serves the dialplan for every call on the platform.** Two
   parties patching and restarting it on the same day is the single largest
   avoidable risk in this programme. Nothing of ours goes near it until the
   owner confirms nobody else is working there.
