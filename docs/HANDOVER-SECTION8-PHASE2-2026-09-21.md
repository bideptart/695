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
| `behaviour_test_upload_aliases.py` | 7 | the **patched upload function**, real csv-parser and xlsx, real CSV and XLSX files |
| `behaviour_test_disposition_b.py` | 7 | the **patched validation module** + the inserted save block |
| `test_outbound_channel_limit.py` | 8 | D21 on patched copies of the switch files — **and the control: the same eight FAIL on the unpatched files** |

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

## What is still not done

- **Nothing here has been proven with a real call**, and the three patches
  already on 181 have not either. That needs numbers the owner names.
- **The SMS opt-out is still not deployable**: no build tools for that service
  on 215, and it needs a real STOP from a real handset.
- **Two questions for the owner**, unchanged: whether one-time codes and system
  notifications are exempt from the opt-out list, and that an opt-out is per
  (our number, their number) pair.
- **The auditor has not seen any of phase two**, nor the rebased website branch.
