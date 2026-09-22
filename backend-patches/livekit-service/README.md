# livekit-service: voice agent fixes brought over from 254

**Status: CLAIMED.** Built and compiled only. Nothing has been installed on the running service, and nothing has been restarted.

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

## Known leftover (copied from 254 as-is)

With no transfer number, the caller first hears "please hold", then the apology, then up to 30 s of silence before the call is hung up. The agent waits for a SIP BYE that never comes.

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
3. Control: a call that only says hello, with no knowledge-base question, should still end `not_billable`.
