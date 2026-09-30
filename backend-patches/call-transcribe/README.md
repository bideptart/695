# Company > Phone rules: Transcription, Call monitoring, The number people see (9 Sep 2026)

Three settings that were stored and read by nothing. What makes each one real:

| Setting | Who reads it now | Pieces |
|---|---|---|
| The number people see (`display_number`) | the switch, on every outbound call from a person (`build_user_dialplan`, before the location rule) | `backend-patches/switch/patch_display_number_rule.py` (+ `test_display_number_rule.py`, 13 checks) |
| Transcription (`transcription`) | default-api `/api/internal/call-transcribe`, called by the recording uploader after every stored+linked call recording | `CallTranscribe.js` (controller), `patch_call_transcribe_route.py`, `call-transcribe.py` (goes to `/opt`), `patch_recording_upload.py` |
| Call monitoring (`ai_call_monitoring`) | default-api `/api/internal/call-monitor`, called by the same script when the transcript is linked; runs the existing recap engine and writes `call_history.sentiment` / `sentiment_score` | same controller (`monitor`); `patch_call_list_sentiment.py` (tenant-api) so the call log list carries the verdict and the Status column shows it |

Rule reading follows tenant-api `companyRuleFlags`: apply+locked = company for everyone; apply = the
person's own when set, else the company's; otherwise the person's own (`users.settings.<key>`).
The transcript document is the shape `src/pages/phone/transcript-info.tsx` reads, so the call log's
Transcript opens it; the recap lands in `ai_call_recaps`, where the same viewer already looks.
Audio over 15 MB (~15 min of 8 kHz wav) is skipped with a note; nothing here can fail the recording.

## Apply (on mcm-new; each step dry-runs first and refuses if the live file moved)

```bash
cd /root/mycountrymobile-web/backend-patches
scp switch/patch_display_number_rule.py call-transcribe/CallTranscribe.js call-transcribe/patch_call_transcribe_route.py call-transcribe/call-transcribe.py call-transcribe/patch_recording_upload.py call-transcribe/patch_call_list_sentiment.py mcm-new:/tmp/
ssh mcm-new 'set -e
  python3 /tmp/patch_display_number_rule.py --apply && systemctl restart fs-xml-api && sleep 2 && systemctl is-active fs-xml-api
  mkdir -p /var/www/prod/default-api/dist/controllers/CallTranscribe
  install -o www-data -g www-data -m 0644 /tmp/CallTranscribe.js /var/www/prod/default-api/dist/controllers/CallTranscribe/index.js
  python3 /tmp/patch_call_transcribe_route.py --apply && pm2 restart default-api
  install -m 0755 /tmp/call-transcribe.py /opt/call-transcribe.py
  python3 /tmp/patch_recording_upload.py --apply && bash -n /opt/recording-upload.sh
  python3 /tmp/patch_call_list_sentiment.py --apply && pm2 restart tenant-api
  sleep 5; pm2 ls | grep -E "default-api|tenant-api"; curl -s -o /dev/null -w "call-transcribe route: %{http_code}\n" -X POST http://127.0.0.1:3000/api/internal/call-transcribe'
```
The last line should print 401 (route mounted, key required). Then deploy the website (the three
badges read "Live") and prove it: make a recorded outbound call as a person whose company rule has
Transcription on, wait ~2 minutes for the uploader, open the call under Reports > Call logs > Transcript.

## Proof already done here
* `switch/test_display_number_rule.py`: 13 checks (owned-number refusal, apply/locked precedence, strip/prefix/suffix, lookup failure keeps the caller ID).
* `call-transcribe/test_call_transcribe.cjs`: 13 checks (rule precedence incl. legacy bare booleans, document shape, monitoring gating, sentiment write, path refusal).
* All four patches dry-run clean against copies of the live files (dialplan md5 09fb6f01…, internalRoute md5 e09339bc…, recording-upload md5 7fb0cf5e…).
