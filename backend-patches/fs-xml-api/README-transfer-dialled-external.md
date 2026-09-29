# The third transfer rule — NOT DEPLOYED

**Status: TESTED on 215 against the live file from 181. Not installed anywhere. Not proven on a call.**

## What it is

Admin › Company › Calling permissions stores three transfer switches. Read from the live switch service
on **104.194.8.181** on 21 September 2026:

| Switch | Enforced on the switch? |
|---|---|
| `allow_external` — hand a live call to an outside number | **Yes, already live** — `external_transfer_allowed`, refuses with `CALL_REJECTED` |
| `allow_international` — …and let it be abroad | **Yes, already live** — `international_transfer_allowed` |
| `allow_outbound_call_external` — hand a call **we dialled** to an outside number | **No.** 0 occurrences in the live file. **This patch.** |

> An earlier Section 7 document said the switch-side transfer gate "is not built". **That was wrong** —
> two of the three were live all along. It was taken from a comment in the frontend written before the
> switch work landed. Only the third was missing.

The third is the classic toll-fraud shape: dial out on the company's account, transfer that call to a
second outside number, hang up. Two outsiders talking, the company paying for both legs.

## How the switch knows the call was dialled out

The transfer dispatch already works it out and discards it. FreeSWITCH moves the *other* leg into the
transfer context. If that leg still carries the agent's own username, the agent dialled the call; if the
dispatch has to fall back on `Referred-By`, the leg is an outside caller. The patch keeps that answer.

## Files

`patch_transfer_dialled_external.py` · `test_transfer_dialled_external.py` (13 tests) ·
`apply-transfer-dialled-external.sh` (check-only unless `--apply`; names its host or refuses to run)

## What was proven, and how

Against `running/dialplan_service.py` — the live file of 20 Sep 06:08, 6,755 lines:

- **Control:** unpatched → fails, `no attribute 'dialled_call_external_transfer_allowed'`.
- **Patched:** compiles, +31 lines, **13 tests OK**.
- **Re-run:** "already applied", exit 0, file byte-identical.
- **Both orders with the voicemail-email patch on one file:** all three suites OK each way.

**What the tests are honest about.** The *decision* is tested by behaviour — every shape the setting can
take, every way reading it can fail; only an explicit `false` restricts. The *wiring* is tested by
structure. `build_user_dialplan` reads a dozen tables before this branch; a behavioural test of it here
would be a test of the stubs.

## The proof that is still owed — a phone call, on 181, with its control

With `allow_outbound_call_external` stored `false` for a **disposable company named in advance**:

1. Dial an outside number from an extension. Transfer that call to a second outside number.
   **Pass:** refused; the log shows `external transfer of a dialled call refused by company policy`.
2. **Control A:** an *inbound* call transferred to the same outside number **completes** — this rule
   must not touch it.
3. **Control B:** store the flag `true`, repeat step 1 — it **completes**.
4. **Control C:** transfer the dialled call to an *extension* — completes, flag irrelevant.

Real calls cost real money: agree the test number and budget with the owner first.

## Unchanged, deliberately

Setting absent, null or unreadable → allowed. One new keyword on `build_user_dialplan`, default `False`,
so every existing caller gets byte-for-byte today's behaviour.
