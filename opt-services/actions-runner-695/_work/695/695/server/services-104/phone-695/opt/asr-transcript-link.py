#!/usr/bin/env python3
"""Carry the live transcriber's files to the call rows they belong to (lane records, 15 Sep 2026).

    python3 asr_transcript_link.py                 # plan: what would be linked, nothing changes
    python3 asr_transcript_link.py --apply         # upload + link; also the timer's command
    python3 asr_transcript_link.py --apply --limit 5

THE GAP. esl-manager's live transcription writes /opt/call-json-cdr/transcript/<uuid>_transcript.json
(speaker turns, summary, sentiment, sentiment_score, keywords, intent) at hang-up and then POSTs a
callback to <call-manager-api>/v1/api/upload-update-asr, which does not exist (compiled binary, no
route). The failed payload is queued in /opt/call-json-cdr/failed_transcription/<db>__<uuid>.json
and nothing ever retries it: 76 transcripts (last on 10 Sep 12:44) sit on disk with no row
pointing at them and no sentiment stored. The post-call path (recording-upload.sh ->
call-transcribe.py -> Gemini) is a different pipeline and works; this is only for the live one.

WHAT THIS DOES, per transcript file:
  1. finds the call row (read-only): the file's uuid, then the payload's uuid, against
     xml_cdr_uuid / b_leg_uuid / bridge_uuid in the tenant DB the payload names (or the one the
     transcript's own domain names);
  2. if the row already has a transcript_file: marks the file done and moves on;
  3. uploads the JSON to object storage exactly as call-transcribe.py does (media API presigned
     URL, PUT) so the portal's viewer - which builds <MEDIA_URL>/<company>/recording/<file> -
     can open it;
  4. POSTs /api/internal/call-recording {call_uuid, company_uuid, transcript_file, sentiment,
     sentiment_score, keywords} - the 15 Sep controller accepts a transcript-only link and
     stores a sentiment only when it is one of positive / neutral / negative ("Not enough
     data!" is not a sentiment and is one character too wide for the column);
  5. on success writes <file>.linked next to the transcript and moves the payload to
     failed_transcription/done/. A row that has not arrived yet is left for the next run.

Writes go through the API only; the database is read here, never written. Exit 0 always when
run by the timer (a file that cannot be placed yet is normal), 1 only on a hard configuration
error.
"""
import glob
import importlib.util
import json
import os
import re
import shutil
import sys
import urllib.request

INGEST = "/opt/cdr-ingest.py"
CFG = "/etc/freeswitch/scripts/config.lua"
TRANSCRIPT_DIR = "/opt/call-json-cdr/transcript"
FAILED_DIR = "/opt/call-json-cdr/failed_transcription"
DONE_DIR = os.path.join(FAILED_DIR, "done")
MEDIA = os.environ.get("MEDIA_ADDR", "http://127.0.0.1:3000/api/media")
INTERNAL = os.environ.get("INTERNAL_ADDR", "http://127.0.0.1:3000/api/internal")
UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", re.I)
LABELS = ("positive", "neutral", "negative")


def internal_key():
    key = os.environ.get("KEY", "").strip()
    if key:
        return key
    try:
        with open(CFG) as fh:
            for line in fh:
                m = re.match(r'^\s*fs_internal_key\s*=\s*"([^"]+)"', line)
                if m:
                    return m.group(1)
    except Exception:
        pass
    return ""


def call(url, payload=None, raw=None, ctype="application/json", auth=True, method="POST", timeout=60, key=""):
    data = raw if raw is not None else json.dumps(payload).encode()
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("Content-Type", ctype)
    if auth:
        req.add_header("Authorization", "Bearer " + key)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def find(o, key):
    if isinstance(o, dict):
        if key in o and isinstance(o[key], str) and o[key]:
            return o[key]
        for v in o.values():
            r = find(v, key)
            if r:
                return r
    if isinstance(o, list):
        for v in o:
            r = find(v, key)
            if r:
                return r
    return ""


def load_json(path):
    try:
        with open(path) as fh:
            return json.load(fh)
    except Exception:
        return None


def payloads():
    """{transcript file name: payload} from the retry queue."""
    out = {}
    for p in sorted(glob.glob(os.path.join(FAILED_DIR, "*.json"))):
        d = load_json(p)
        if isinstance(d, dict) and d.get("transcriptedFile"):
            d["_path"] = p
            out[str(d["transcriptedFile"])] = d
    return out


def sentiment_of(doc):
    label = str(doc.get("sentiment") or "").strip().lower()
    if label not in LABELS:
        return None, None
    try:
        score = float(doc.get("sentiment_score"))
    except (TypeError, ValueError):
        score = None
    if score is not None and label == "negative" and score > 0:
        score = -score  # the post-call path stores negative as a negative number
    return label, score


def keywords_of(doc):
    kw = doc.get("keywords")
    if isinstance(kw, list):
        kw = ", ".join(str(k) for k in kw if str(k).strip())
    return str(kw or "").strip()[:100]


def main():
    apply_ = "--apply" in sys.argv
    limit = int(sys.argv[sys.argv.index("--limit") + 1]) if "--limit" in sys.argv else None

    spec = importlib.util.spec_from_file_location("ing", INGEST)
    ing = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(ing)
    env = ing.load_env(ing.ENV_FILE)
    conn = ing.connect(env)
    with conn.cursor() as cur:
        cur.execute("select uuid, db_name from companies where db_name is not null and db_name <> ''")
        by_db = {r["db_name"]: r["uuid"] for r in cur.fetchall()}

    key = internal_key()
    if apply_ and not key:
        print("FAIL: no internal key (fs_internal_key in config.lua or KEY env)")
        sys.exit(1)

    queued = payloads()
    files = sorted(glob.glob(os.path.join(TRANSCRIPT_DIR, "*_transcript.json")))
    if limit:
        files = files[:limit]
    stats = {"linked": 0, "already": 0, "waiting": 0, "no_company": 0, "failed": 0, "done_before": 0}
    print(f"transcript files: {len(files)}; queued payloads: {len(queued)}; mode: {'APPLY' if apply_ else 'PLAN'}")

    for path in files:
        name = os.path.basename(path)
        if os.path.exists(path + ".linked"):
            stats["done_before"] += 1
            continue
        doc = load_json(path)
        if not isinstance(doc, dict):
            print(f"  {name}: unreadable, skipped")
            stats["failed"] += 1
            continue
        payload = queued.get(name, {})
        file_uuid = name.split("_transcript")[0]
        candidates = [u for u in (file_uuid, str(payload.get("uuid") or "")) if UUID_RE.match(u)]

        # which tenant: the payload says, else the transcript's own domain
        db = ""
        if payload.get("dbName"):
            db = "mcm_" + str(payload["dbName"]).replace("mcm_", "")
        if not db:
            domain = find(doc, "domain")
            if domain:
                db = "mcm_" + domain.split(".")[0]
        company = str(payload.get("accountcode") or "") or by_db.get(db, "")
        if not db or db not in by_db or not company:
            print(f"  {name}: no tenant/company for it (db={db or '?'}) - left alone")
            stats["no_company"] += 1
            continue

        row, how, matched_uuid = None, None, None
        with conn.cursor() as cur:
            for u in candidates:
                for col in ("xml_cdr_uuid", "b_leg_uuid", "bridge_uuid"):
                    cur.execute(f"select id, transcript_file, sentiment from `{db}`.call_history where `{col}` = %s order by id desc limit 1", (u,))
                    row = cur.fetchone()
                    if row:
                        how, matched_uuid = col, u
                        break
                if row:
                    break
        if not row:
            print(f"  {name}: no call row yet in {db} for {candidates} - waiting")
            stats["waiting"] += 1
            continue

        label, score = sentiment_of(doc)
        if row.get("transcript_file"):
            print(f"  {name}: {db}#{row['id']} already has transcript_file={row['transcript_file']} - marking done")
            stats["already"] += 1
            if apply_:
                open(path + ".linked", "w").write(json.dumps({"row": row["id"], "db": db, "note": "already linked"}))
                if payload.get("_path"):
                    os.makedirs(DONE_DIR, exist_ok=True)
                    shutil.move(payload["_path"], os.path.join(DONE_DIR, os.path.basename(payload["_path"])))
            continue

        print(f"  {name}: -> {db}#{row['id']} via {how}={matched_uuid[:8]} sentiment={label or 'none'} "
              f"score={score if score is not None else '-'} turns={len(doc.get('speaker') or [])}")
        if not apply_:
            stats["linked"] += 1
            continue

        # 1) storage
        status, body = call(MEDIA + "/direct/upload/url", {"uuid": company, "type": "recording", "file_name": name}, key=key, timeout=30)
        ask = load_json_bytes(body)
        url = find(ask, "url")
        fname = find(ask, "file_name") or name
        if status >= 300 or not url:
            print(f"    upload url refused ({status}): {body[:120]!r}")
            stats["failed"] += 1
            continue
        status, body = call(url, raw=json.dumps(doc).encode(), auth=False, method="PUT", timeout=120)
        if status >= 300:
            print(f"    storage refused ({status})")
            stats["failed"] += 1
            continue
        # 2) link
        link = {"call_uuid": matched_uuid, "company_uuid": company, "transcript_file": fname}
        if label:
            link["sentiment"] = label
            if score is not None:
                link["sentiment_score"] = score
        kw = keywords_of(doc)
        if kw:
            link["keywords"] = kw
        status, body = call(INTERNAL + "/call-recording", link, key=key, timeout=30)
        if status < 300 and b'"success":true' in body:
            open(path + ".linked", "w").write(json.dumps({"row": row["id"], "db": db, "file": fname, "sentiment": label}))
            if payload.get("_path"):
                os.makedirs(DONE_DIR, exist_ok=True)
                shutil.move(payload["_path"], os.path.join(DONE_DIR, os.path.basename(payload["_path"])))
            stats["linked"] += 1
            print(f"    linked as {fname}")
        else:
            print(f"    link failed ({status}): {body[:160]!r}")
            stats["failed"] += 1

    verb = "linked" if apply_ else "would link"
    print(f"{verb}: {stats['linked']}  already linked: {stats['already']}  waiting for row: {stats['waiting']}  "
          f"no company: {stats['no_company']}  failed: {stats['failed']}  done earlier: {stats['done_before']}")
    if not apply_:
        print("PLAN ONLY - nothing uploaded, nothing linked.")


def load_json_bytes(b):
    try:
        return json.loads(b)
    except Exception:
        return {}


if __name__ == "__main__":
    main()
