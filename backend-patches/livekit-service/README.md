# livekit-service: voice agent fixes brought over from 254

**Status: TESTED** (6 automated handoff tests, with a control). Not CONFIRMED by the auditor. Nothing has been installed on the running service, and nothing has been restarted.

## Where this runs

- Live source: `/root/livekit-service` on 215 (a symlink to `/home/ucaas/UCAAS/services/livekit-service`). It is in **no** git repository; this folder is its only saved copy.
- Processes: pm2 `livekit-agent` and `livekit-agent-104` (`run-agent-104.sh`, the one that answers the AI phone numbers). Both run `agent.py`.
- The other copy, on 254 (`/root/livekit-service`), was the source of these fixes.

## Commits on this branch

1. A snapshot of 215's live `agent.py` and `services/captain_client.py`, unchanged.
2. The three fixes from 254:

| Fix | Before (215) | After |
|---|---|---|
| The knowledge-base search sends the call's `conversation_id` | Captain never learned a skill was used, so `skill_used` stayed false | `faq_search` marks the call as having used a skill |
| Call duration when recording is off | Saved as 0 seconds | Timed from the AI session start to the end of the AI's part of the call (hold and transfer time are excluded) |
| Handoff with no transfer number | Caller silently dropped | Caller hears an apology and is told to call back |

It also replaces the stale header comment (Twilio/Rails) with 254's, which describes the real FreeSWITCH path.

215's own later additions are kept: the playground voice test (`is_caller`, `captain.test_to_number`), `LIVEKIT_LOAD_THRESHOLD`, and `extra_kwargs` for temperature.

## Why it matters

Captain bills a finished AI call only if a skill ran **and** there was a real exchange (`_bill_finished_call` in captain-api `voice_internal.py`). On 215's captain DB, the last 14 days (checked 22 Sep) held 19 AI calls. All 19 had `duration_seconds = 0`, none had `skill_used`, 5 were `not_billable` and 14 were never closed.

## No more silence after a failed handoff

254's version (and 215's before it) said "please hold" and then waited up to 30 s for a SIP BYE, even when no transfer had started. That left the caller in silence. Now the handoff lives in `_hand_over()`:

| Situation | What the caller hears |
|---|---|
| Transfer started | "please hold", then the human (wait up to 30 s for the SIP BYE, as before) |
| No transfer number | The apology, then the call ends straight away |
| No FreeSWITCH call ID | The apology, then the call ends straight away |
| Transfer request refused or errored | "please hold" is cut short, the apology plays, then the call ends |

Tests: `tests/test_hand_over.py` (6 cases). Run from 215:

```
cd /root/livekit-service && PYTHONPATH=/root/livekit-service .venv/bin/python -m pytest -q <this folder>/tests/test_hand_over.py
```

Control: the old always-wait behaviour fails 4 of the 6 (every "no transfer" case) and passes the 2 successful-transfer cases.

## Install (for the owner's developer, after approval)

```
cp /root/livekit-service/agent.py /root/livekit-service/agent.py.bak-$(date +%Y%m%d)
cp /root/livekit-service/services/captain_client.py /root/livekit-service/services/captain_client.py.bak-$(date +%Y%m%d)
# copy the two files from this folder over them, then
pm2 restart livekit-agent livekit-agent-104
```

Rollback: copy the `.bak-*` files back and restart the same two processes.

## Retest (for the auditor)

1. Place a real call to an AI number and ask a question the knowledge base answers.
2. Check the newest `captain_voice_call_logs` row: `skill_used` should be true, `duration_seconds` should be above 0, and it should reach `billing_status = billed`.
3. Ask for a human on a number with no transfer number: you should hear the apology and the call should end within a few seconds, with no 30 s silence.
4. Control: a call that only says hello, with no knowledge-base question, should still end `not_billable`.
