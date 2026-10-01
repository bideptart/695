#!/usr/bin/env python3
"""Collect one database archive from each platform and put it in Google Drive.

Runs on 104.131.68.96. Drive gets a folder per PLATFORM (unified, 695, acepeak,
india) inside the shared parent, and one dated .tar.gz inside each - so a
restore means opening the platform you care about, not sorting filenames.

Unified uses the dumps mcm-db-backup.sh already writes at 21:30 (those include
Mongo, because that script holds the credentials). The other platforms are
dumped on demand over SSH by mcm-dump-one.sh, which reads any credentials on
that host and never sends them here.

A platform that cannot be reached, or whose dump is incomplete, is reported
loudly and does NOT silently succeed.
"""
import json, os, sys, time, subprocess, urllib.request, urllib.parse, urllib.error
import jwt

KEY      = "/root/gdrive-backup.json"
# The shared parent folder. Must be shared with the service account as Editor.
PARENT   = os.environ.get("MCM_DRIVE_PARENT", "1VmPnD_0NGfDgvr8zMewc3unUu7jpB1Is")
MONITOR  = "/root/.ssh/monitor_key"
DUMPER   = "/usr/local/sbin/mcm-dump-one.sh"
KEEP     = int(os.environ.get("MCM_KEEP_DAYS", "30"))
WORK     = "/var/tmp"
LOG      = "/var/log/mcm-db-to-drive.log"
API      = "https://www.googleapis.com/drive/v3"
UPLOAD   = "https://www.googleapis.com/upload/drive/v3/files"
CHUNK    = 8 * 1024 * 1024          # a single PUT of a large file times out

PLATFORMS = {
    "unified": None,                 # this host
    "695":     "45.58.113.194",
    "acepeak": "206.221.176.179",
    "india":   "185.100.212.46",
}

def log(msg):
    line = "%s  %s" % (time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), msg)
    with open(LOG, "a") as fh:
        fh.write(line + "\n")
    print(line, flush=True)


def token():
    sa = json.load(open(KEY))
    now = int(time.time())
    claim = {"iss": sa["client_email"], "scope": "https://www.googleapis.com/auth/drive",
             "aud": "https://oauth2.googleapis.com/token", "iat": now, "exp": now + 3600}
    body = urllib.parse.urlencode({
        "grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
        "assertion": jwt.encode(claim, sa["private_key"], algorithm="RS256")}).encode()
    return json.load(urllib.request.urlopen(
        "https://oauth2.googleapis.com/token", body, timeout=60))["access_token"]


def api(tok, path, method="GET", body=None):
    req = urllib.request.Request(API + path, method=method,
                                 data=json.dumps(body).encode() if body else None)
    req.add_header("Authorization", "Bearer " + tok)
    if body:
        req.add_header("Content-Type", "application/json")
    return json.load(urllib.request.urlopen(req, timeout=120))


def folder(tok, name, parent):
    q = ("name='%s' and '%s' in parents and mimeType='application/vnd.google-apps.folder' "
         "and trashed=false" % (name.replace("'", "\\'"), parent))
    got = api(tok, "/files?q=%s&fields=files(id,name)&supportsAllDrives=true"
              % urllib.parse.quote(q))
    if got.get("files"):
        return got["files"][0]["id"]
    return api(tok, "/files?supportsAllDrives=true", "POST",
               {"name": name, "parents": [parent],
                "mimeType": "application/vnd.google-apps.folder"})["id"]


def upload(tok, path, parent, name):
    """Resumable upload in 8 MB chunks; replaces same-named file in that folder."""
    q = "name='%s' and '%s' in parents and trashed=false" % (name, parent)
    old = api(tok, "/files?q=%s&fields=files(id)&supportsAllDrives=true"
              % urllib.parse.quote(q)).get("files", [])
    size = os.path.getsize(path)
    meta = {"name": name} if old else {"name": name, "parents": [parent]}
    url = UPLOAD + ("/%s?uploadType=resumable&supportsAllDrives=true" % old[0]["id"]
                    if old else "?uploadType=resumable&supportsAllDrives=true")
    req = urllib.request.Request(url, method="PATCH" if old else "POST",
                                 data=json.dumps(meta).encode())
    req.add_header("Authorization", "Bearer " + tok)
    req.add_header("Content-Type", "application/json; charset=UTF-8")
    session = urllib.request.urlopen(req, timeout=120).headers["Location"]

    sent = 0
    with open(path, "rb") as fh:
        while sent < size:
            block = fh.read(CHUNK)
            r = urllib.request.Request(session, method="PUT", data=block)
            r.add_header("Content-Length", str(len(block)))
            r.add_header("Content-Range",
                         "bytes %d-%d/%d" % (sent, sent + len(block) - 1, size))
            try:
                urllib.request.urlopen(r, timeout=600)
            except urllib.error.HTTPError as e:
                if e.code != 308:          # 308 = this chunk stored, send the next
                    raise
            sent += len(block)
    return size


def collect(name, host, stamp):
    """Return the local path of this platform's archive, or None."""
    out = "%s/%s-db-%s.tar.gz" % (WORK, name, stamp)

    if host is None:
        # unified: reuse tonight's real dumps. Take only the NEWEST entry from
        # each directory - they keep 14 days, and tarring all of them would
        # re-upload a fortnight of data every night (271 MB instead of ~20).
        picks = []
        for d in ("/home/mysql", "/home/mongo", "/home/redis"):
            if not os.path.isdir(d):
                continue
            kids = [os.path.join(d, k) for k in os.listdir(d)]
            if not kids:
                log("%s: WARNING %s is empty" % (name, d)); continue
            picks.append(max(kids, key=os.path.getmtime))
        if not picks:
            log("%s: FAIL no local dumps found" % name); return None
        newest = max(os.path.getmtime(p) for p in picks)
        if time.time() - newest > 36 * 3600:
            log("%s: WARNING newest local dump is %.1f hours old"
                % (name, (time.time() - newest) / 3600.0))
        rc = subprocess.run(["tar", "-czf", out, "-C", "/"]
                            + [p.lstrip("/") for p in picks],
                            capture_output=True).returncode
        if rc != 0 or not os.path.exists(out):
            log("%s: FAIL could not archive local dumps" % name); return None
        return out

    ssh = ["ssh", "-i", MONITOR, "-o", "BatchMode=yes", "-o", "ConnectTimeout=10",
           "-o", "StrictHostKeyChecking=accept-new", "root@" + host]
    if subprocess.run(ssh + ["true"], capture_output=True, timeout=60).returncode != 0:
        log("%s: UNREACHABLE (%s) - NOT BACKED UP" % (name, host)); return None

    subprocess.run(["scp", "-i", MONITOR, "-o", "BatchMode=yes",
                    "-o", "StrictHostKeyChecking=accept-new", "-q",
                    DUMPER, "root@%s:/tmp/mcm-dump-one.sh" % host], capture_output=True)
    r = subprocess.run(ssh + ["bash /tmp/mcm-dump-one.sh %s; rm -f /tmp/mcm-dump-one.sh" % name],
                       capture_output=True, text=True, timeout=3600)
    remote, status = None, "unknown"
    for line in (r.stdout or "").splitlines():
        if line.startswith("ARCHIVE="):
            remote = line.split("=", 1)[1].strip()
        if line.startswith("STATUS="):
            status = line.split("=", 1)[1].strip()
    if not remote:
        log("%s: FAIL remote dump produced nothing" % name); return None
    if status != "complete":
        log("%s: PARTIAL dump - something on that host was not backed up" % name)
    subprocess.run(["scp", "-i", MONITOR, "-o", "BatchMode=yes",
                    "-o", "StrictHostKeyChecking=accept-new", "-q",
                    "root@%s:%s" % (host, remote), out], capture_output=True, timeout=3600)
    subprocess.run(ssh + ["rm -f " + remote], capture_output=True)
    return out if os.path.exists(out) else None


def prune(tok, parent, keep_days):
    cutoff = time.time() - keep_days * 86400
    q = "'%s' in parents and trashed=false" % parent
    for f in api(tok, "/files?q=%s&fields=files(id,name,createdTime)&supportsAllDrives=true"
                 % urllib.parse.quote(q)).get("files", []):
        try:
            made = time.mktime(time.strptime(f["createdTime"][:19], "%Y-%m-%dT%H:%M:%S"))
        except Exception:
            continue
        if made < cutoff:
            api(tok, "/files/%s?supportsAllDrives=true" % f["id"], "DELETE")
            log("pruned %s" % f["name"])


def main():
    only = sys.argv[1] if len(sys.argv) > 1 else None
    stamp = time.strftime("%Y-%m-%d", time.gmtime())
    tok = token()
    try:
        api(tok, "/files/%s?fields=id,name&supportsAllDrives=true" % PARENT)
    except Exception as e:
        log("FATAL: the parent folder %s is not reachable by this service account "
            "- share it as Editor with the account in %s (%s)" % (PARENT, KEY, str(e)[:80]))
        sys.exit(1)

    ok, bad = [], []
    for name, host in PLATFORMS.items():
        if only and name != only:
            continue
        try:
            path = collect(name, host, stamp)
            if not path:
                bad.append(name); continue
            dest = folder(tok, name, PARENT)
            size = upload(tok, path, dest, "%s-db-%s.tar.gz" % (name, stamp))
            log("%s: uploaded %.1f MB" % (name, size / 1048576.0))
            os.remove(path)
            prune(tok, dest, KEEP)
            ok.append(name)
        except Exception as e:
            log("%s: FAIL %s" % (name, str(e)[:160]))
            bad.append(name)
    log("done. ok=%s failed=%s" % (",".join(ok) or "-", ",".join(bad) or "-"))
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
