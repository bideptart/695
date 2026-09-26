#!/usr/bin/env python3
"""After a call recording is stored and linked: transcribe it, and review it (9 Sep 2026).

Called by /opt/recording-upload.sh:  call-transcribe.py <wav> <call_uuid> <company_uuid> <recording_file_name>
Env from the uploader: MEDIA_ADDR, INTERNAL_ADDR, KEY.

1. POST the audio to default-api /internal/call-transcribe. The API reads Company >
   Phone rules (Transcription, Call monitoring) for the company and the person on the
   call and answers with a transcript document, or says it is off.
2. Store the document next to the recording as <call_uuid>_transcript.json and link
   it (POST /internal/call-recording with transcript_file).
3. If monitoring is on, POST /internal/call-monitor: the recap is generated and the
   call's sentiment written.
Exit 0 always: the recording was saved and linked before this ran.
"""
import base64, json, os, sys, urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from transcode import compress_audio  # noqa: E402  (Opus, ~30x smaller; see backend-patches/voicemail-transcription/transcode.py)

wav, call_uuid, company, rec_name = sys.argv[1:5]
MEDIA = os.environ.get("MEDIA_ADDR", "http://127.0.0.1:3000/api/media")
INTERNAL = os.environ.get("INTERNAL_ADDR", "http://127.0.0.1:3000/api/internal")
KEY = os.environ.get("KEY", "")
MAX_BYTES = 15 * 1024 * 1024  # after Opus this is ~80 minutes; the wav never reaches the API now

def call(url, payload, timeout=90, method="POST", raw=None, ctype="application/json", auth=True):
    data = raw if raw is not None else json.dumps(payload).encode()
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("Content-Type", ctype)
    if auth:
        req.add_header("Authorization", "Bearer " + KEY)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.status, r.read()

def find(o, key):
    if isinstance(o, dict):
        if key in o and isinstance(o[key], str) and o[key]:
            return o[key]
        for v in o.values():
            r = find(v, key)
            if r: return r
    if isinstance(o, list):
        for v in o:
            r = find(v, key)
            if r: return r
    return ""

try:
    audio_bytes, mime = compress_audio(wav, tag=f"[tx {call_uuid}]")
    size = len(audio_bytes)
    if size > MAX_BYTES:
        print(f"  [tx {call_uuid}] {size} B is too long to transcribe inline; skipped"); sys.exit(0)
    audio = base64.b64encode(audio_bytes).decode()
    status, body = call(INTERNAL + "/call-transcribe",
                        {"company_uuid": company, "call_uuid": call_uuid, "file_name": rec_name,
                         "audio_base64": audio, "mime": mime}, timeout=200)
    out = json.loads(body).get("data") or {}
    notes = "; ".join(out.get("notes") or [])
    if out.get("skipped"):
        print(f"  [tx {call_uuid}] {out['skipped']}"); sys.exit(0)
    doc = out.get("transcript_document")
    if not doc:
        print(f"  [tx {call_uuid}] no transcript{(' (' + notes + ')') if notes else ''}"); sys.exit(0)
    tname = f"{call_uuid}_transcript.json"
    status, body = call(MEDIA + "/direct/upload/url", {"uuid": company, "type": "recording", "file_name": tname}, timeout=30)
    ask = json.loads(body)
    url = find(ask, "url"); fname = find(ask, "file_name") or tname
    if not url:
        print(f"  [tx {call_uuid}] transcript not stored: no upload url"); sys.exit(0)
    call(url, None, timeout=60, method="PUT", raw=json.dumps(doc).encode(), ctype="application/json", auth=False)
    status, body = call(INTERNAL + "/call-recording",
                        {"call_uuid": call_uuid, "company_uuid": company, "file_name": rec_name, "transcript_file": fname}, timeout=30)
    linked = b'"success":true' in body
    print(f"  [tx {call_uuid}] transcript {len(doc.get('speaker') or [])} turns stored as {fname}: {'linked' if linked else 'link failed ' + body[:120].decode(errors='replace')}")
    if linked and out.get("monitoring"):
        status, body = call(INTERNAL + "/call-monitor", {"company_uuid": company, "call_uuid": call_uuid, "transcript_file": fname}, timeout=200)
        m = json.loads(body).get("data") or {}
        print(f"  [tx {call_uuid}] monitoring: {m.get('label') or 'no sentiment'}{(' (' + '; '.join(m.get('notes') or []) + ')') if m.get('notes') else ''}")
except Exception as e:  # never fail the uploader
    print(f"  [tx {call_uuid}] transcription step failed: {e}")
sys.exit(0)
