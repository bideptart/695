# Voicemail transcription — the switches, the 413, and the Voicemails tab (10 Sep 2026)

Transcription itself has been live on api2 since 5 Sep 2026: `/opt/recording-upload.sh`
hands every stored message to `/opt/voicemail-process.py`, which posts the audio to
default-api `POST /api/internal/voicemail-process` (Gemini, the company's own key), stores
the answer as `<call uuid>_transcript.json` beside the recording and links it on the call
row (`call_history.transcript_file`). The journal shows `transcript=yes … linked` all day.

Three things were still wrong (audit row 4.4, "BADGE WRONG"):

| | was | now |
|---|---|---|
| **The switches** | `voicemail_to_text` (per person AND the company card) was read by nothing: everyone was transcribed, and the company card was badged app-only | `VoicemailProcess.js`: `voicemailToTextDecision()` — company rule when locked (`override`), else the person's own switch, else the company's, else ON. Card badged Active. |
| **Long messages** | the switch writes 48 kHz wav (5.7 MB/min); default-api parses JSON up to 5 MB and the audio is base64 — anything over ~40 s died with `413 Payload Too Large` (d5a39615, 10 Sep 11:24) and was never transcribed | `transcode.py`: ffmpeg → Opus/Ogg 16 kHz mono 24 kb/s before sending (~30x smaller; a 15-min message is 2.7 MB). Falls back to the wav if ffmpeg fails. Used by `voicemail-process.py` AND `call-transcribe/call-transcribe.py` (call recordings had the same cap). |
| **Reading it** | the Voicemails tab (Reports > Call logs > Voicemail) only offered Play | a Transcript action per message: `src/components/custom/voicemail-transcript-dialog.tsx`, reading the same `transcript_file` the call log uses |

**Data fact to know:** 60 of 64 people on the unified cluster have the person switch stored as
`NO` (the default the person dialog writes), 4 have nothing. With the switch honoured those 60
stop being transcribed until an admin either locks the company rule ON (Company > Ringing &
voicemail: "Write messages out as text" + "Let people change this" off) or pushes YES to
everyone with Company > Bulk apply (which already includes `voicemail_to_text`). Nothing in
this folder rewrites anyone's stored choice.

## Tests
    node backend-patches/voicemail-transcription/tests/decision.test.cjs     # 19 checks

## Apply (mcm-new)
    scp VoicemailProcess.js voicemail-process.py transcode.py ../call-transcribe/call-transcribe.py mcm-new:/tmp/
    ssh mcm-new 'cp -a /var/www/prod/default-api/dist/controllers/VoicemailProcess/index.js /var/www/prod/default-api/dist/controllers/VoicemailProcess/index.js.bak-to-text-$(date +%Y%m%d-%H%M%S) && install -o www-data -g www-data -m 0644 /tmp/VoicemailProcess.js /var/www/prod/default-api/dist/controllers/VoicemailProcess/index.js && node --check /var/www/prod/default-api/dist/controllers/VoicemailProcess/index.js && pm2 restart default-api'
    ssh mcm-new 'for f in voicemail-process.py call-transcribe.py; do cp -a /opt/$f /opt/$f.bak-opus-$(date +%Y%m%d-%H%M%S); install -m 0755 /tmp/$f /opt/$f; done; install -m 0644 /tmp/transcode.py /opt/transcode.py; python3 -m py_compile /opt/voicemail-process.py /opt/call-transcribe.py /opt/transcode.py'

Proof: `curl -X POST http://127.0.0.1:3000/api/internal/voicemail-process` → 401 (mounted, key
required); re-run `/opt/voicemail-process.py` on a stored `msg_*.wav` with the uploader's env and
read the printed line (`audio/ogg <bytes>; transcript=yes|no (…the decision…)`).

Source: `/root/UCAAS/mcm-repos/default-api/src/controllers/VoicemailProcess/index.ts` + the route
in `src/routers/internalRoute.ts` (ported 10 Sep; the dist file had been dist-only since 5 Sep).
