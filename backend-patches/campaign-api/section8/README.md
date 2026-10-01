# Section 8 phase one — campaign-api dist patches

Four anchored patches for the **deployed** campaign-api bundle. Each was proven
on a copy of the live file by `harness.py`: every anchor found exactly once, a
second run is a no-op, and afterwards the outer bundle and all 124 eval'd
modules re-parse cleanly.

| Item | Patch | What it does | Mark it leaves |
|---|---|---|---|
| D14 | `patch_callerid_lru.py` | Caller-ID pool worn least-recently-used; the area-code preference the engine already had is kept | `MCM_CALLERID_LRU` |
| D10 | `patch_company_line_ceiling.py` | Every campaign held to the company ceiling: `company_queue_settings.campaign_max_lines` if set, else the platform default (`DIALER_DEFAULT_COMPANY_LINES`, else **200**). A campaign saved on 0 takes it. *Licences × 3 was the first design and cannot work: the Company collection is empty in every Mongo DB on 181 and this service has no MySQL* | `MCM_COMPANY_LINE_CEILING` |
| D18 | `patch_cross_campaign_cap.py` | A cap on calls to a **person** across every campaign. **OFF until** `company_queue_settings.cross_campaign_attempt_cap` is set for that company; window `day` / `week` / `month` in the contact's own timezone | `MCM_CROSS_CAMPAIGN_CAP` |
| D19 | `patch_disposition_outcome.py` | `outcome.endsLead` and `outcome.addsToDnc` on a disposition, acted on the moment it is saved against a call. Both default off | `MCM_DISPOSITION_OUTCOME` |
| D20 | `patch_company_total_lines.py` | All of a company's campaigns together held to `company_queue_settings.campaign_total_lines`. **OFF until set.** Enforced by not placing the next call; a connected call is never touched | `MCM_COMPANY_TOTAL_LINES` |
| D12 | `patch_predictive_needs_message.py` | The API refuses a NEW predictive campaign with no no-agent message (`settings.media.no_agent_available`). Updates are left alone, as in the wizard | `MCM_PREDICTIVE_NEEDS_MESSAGE` |
| settings | `patch_company_campaign_limits.py` | The dialler STORES the four company figures the Campaign limits card saves; it used to drop every key but one | `MCM_COMPANY_CAMPAIGN_LIMITS` |

## Why patches and not a rebuild

The TypeScript mirror on 215 is far behind what runs — 93 modules differ and 31
exist only in production (see `../rescue-20260921/live-src-20260921/README.md`).
A build from the mirror would remove live behaviour. Each patch is anchored on
the compiled bytes and refuses any file where an anchor is not found exactly
once, so it cannot half-apply.

## Proving them without touching anything

Two proofs, and the second exists because the first was not enough. `harness.py` shows a patch applies and parses. `behaviour_test.py` **runs the inserted code** against the real area-code module from the bundle and real moment-timezone - 18 checks. The independent audit of 21 Sep found three defects in the first round that only execution could show.

```bash
python3 behaviour_test.py <copy-of-live-bundle.js> <dir with node_modules/moment-timezone>
python3 harness.py <copy-of-live-bundle.js> patch_callerid_lru.py patch_company_line_ceiling.py patch_cross_campaign_cap.py patch_disposition_outcome.py
```

## Applying — the developer's step, with the owner's approval, one deploy at a time

Not scripted here on purpose. The steps, in order, on 181:

1. Copy the live bundle aside and run the harness against the copy. It must end `ALL OK`.
2. Run each patch with `--apply` against the live bundle, in the order above. Each writes its own `.bak-<patch>-<stamp>` beside the file first.
3. Re-parse: `node --check` on the bundle, and the harness's module re-parse (the outer check does not parse the eval'd strings).
4. Restart the campaign-api process. Then **prove the process is newer than the file**, and that all four marks are present in the file.
5. Rollback is the newest `.bak` copied back, and a restart.

## What is where (21 Sep)

**On 181:** D14, D18, D19 (applied by the owner, about 11:04 UTC). **Not on 181:** D10, D20, D12, settings.
Next deploy, once audited, in this order: `patch_company_line_ceiling.py`, `patch_company_total_lines.py`, `patch_predictive_needs_message.py`, `patch_company_campaign_limits.py`. Every one of them was proven on a copy already carrying the three deployed patches.

Behaviour tests (they RUN the inserted code): `behaviour_test.py` (18), `behaviour_test_total_lines.py` (7), `behaviour_test_predictive_message.py` (5 - this one loads the PATCHED module out of the patched bundle with its real dependencies, which is the stronger technique).

## Status

Every item here is **CLAIMED** — proven on a copy, not on 181, and not on a real
call. Nothing is CONFIRMED until an auditor retests it with the tests in
`docs/SECTION-08-DEVELOPER-SPEC-2026-09-21.md` §10.
