#!/usr/bin/env python3
"""After a voicemail is stored and linked, get it transcribed and mailed.

Called by /opt/recording-upload.sh:  voicemail-process.py <wav> <call_uuid> <company_uuid> <recording_file_name>
Env from the uploader: MEDIA_ADDR, INTERNAL_ADDR, KEY.

1. Shrink the audio (Opus, see transcode.py) and POST it to default-api
   /internal/voicemail-process. The API holds the company's AI key and the mail
   service; it reads the mailbox owner's and the company's "Voicemail to text"
   switch, transcribes when it is on, and emails.
2. Store the transcript document it returns next to the recording as
   <call_uuid>_transcript.json (same presign + PUT the recording used).
3. Link it: POST /internal/call-recording with transcript_file.
Exit 0 always: the voicemail itself was saved and linked before this ran, and
the uploader must not treat a missing transcript as a failed upload. What
happened is printed for the uploader's log.
"""
import base64, json, os, sys, urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from transcode import compress_audio  # noqa: E402

wav, call_uuid, company, rec_name = sys.argv[1:5]
MEDIA = os.environ.get("MEDIA_ADDR", "http://127.0.0.1:3000/api/media")
INTERNAL = os.environ.get("INTERNAL_ADDR", "http://127.0.0.1:3000/api/internal")
KEY = os.environ.get("KEY", "")

def call(url, payload, timeout=90, method="POST", raw=None, ctype="application/json", auth=True):
    data = raw if raw is not None else json.dumps(payload).encode()
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("Content-Type", ctype)
    if auth:
        req.add_header("Authorization", "Bearer " + KEY)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        body = r.read()
        return r.status, body

try:
    audio_bytes, mime = compress_audio(wav, tag=f"[vm {call_uuid}]")
    audio = base64.b64encode(audio_bytes).decode()
    status, body = call(INTERNAL + "/voicemail-process",
                        {"company_uuid": company, "call_uuid": call_uuid, "file_name": rec_name,
                         "audio_base64": audio, "mime": mime}, timeout=120)
    out = json.loads(body).get("data") or {}
    notes = "; ".join(out.get("notes") or [])
    print(f"  [vm {call_uuid}] {mime} {len(audio_bytes)} B; transcript={'yes' if out.get('transcript') else 'no'} emailed={out.get('emailed_to') or 'no'}{(' (' + notes + ')') if notes else ''}")
    doc = out.get("transcript_document")
    if not doc:
        sys.exit(0)
    tname = f"{call_uuid}_transcript.json"
    status, body = call(MEDIA + "/direct/upload/url", {"uuid": company, "type": "recording", "file_name": tname}, timeout=30)
    ask = json.loads(body)
    def find(o, key):  # the presign answer nests its fields; take the first match anywhere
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
    url = find(ask, "url")
    fname = find(ask, "file_name") or tname
    if not url:
        print(f"  [vm {call_uuid}] transcript not stored: no upload url"); sys.exit(0)
    call(url, None, timeout=60, method="PUT", raw=json.dumps(doc).encode(), ctype="application/json", auth=False)
    status, body = call(INTERNAL + "/call-recording",
                        {"call_uuid": call_uuid, "company_uuid": company, "file_name": rec_name,
                         "is_voicemail": True, "transcript_file": fname}, timeout=30)
    ok = b'"success":true' in body
    print(f"  [vm {call_uuid}] transcript stored as {fname}: {'linked' if ok else 'link failed ' + body[:120].decode(errors='replace')}")
except Exception as e:  # never fail the uploader
    print(f"  [vm {call_uuid}] transcript/email step failed: {e}")
sys.exit(0)
