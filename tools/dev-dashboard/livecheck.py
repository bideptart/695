#!/usr/bin/env python3
"""Runs the dashboard's live checks: outside-in probes from 215 plus the read-only checker on 96 (restricted SSH key).
Prints one JSON object. GET/HEAD/TCP only, except two POSTs to handlers the audit proved read-only (S2, S20)."""
import json, socket, subprocess, time

HOST96 = "104.131.68.96"
API = "https://api2.mycountrymobile.com/api"
R = {}


def put(i, ok, ev, src="outside"):
    R[i] = {"pass": ok, "evidence": ev, "from": src}


def tcp_open(host, port, fam=socket.AF_INET):
    try:
        with socket.create_connection((host, port), timeout=4):
            return True
    except Exception:
        return False


def curl(args, timeout=15):
    try:
        out = subprocess.run(["curl", "-s", "-m", str(timeout), "-o", "/dev/null", "-w", "%{http_code}"] + args,
                             capture_output=True, text=True, timeout=timeout + 5).stdout.strip()
        return out or "000"
    except Exception:
        return "000"


def header(url, name):
    try:
        out = subprocess.run(["curl", "-s", "-m", "15", "-D", "-", "-o", "/dev/null", url], capture_output=True, text=True, timeout=20).stdout
        for line in out.splitlines():
            if line.lower().startswith(name.lower() + ":"):
                return line.split(":", 1)[1].strip()
    except Exception:
        pass
    return ""


# ports that must be closed from the internet
for i, ports in (("A4", [4222, 8222]), ("S5", [9004, 45334]), ("S6", [4500]), ("S31", [6060, 7880])):
    opened = [p for p in ports if tcp_open(HOST96, p)]
    put(i, not opened, "from 215: " + ", ".join("%d %s" % (p, "OPEN" if p in opened else "closed") for p in ports))

# routes that must need a login
code = curl([API + "/crm/logs"])
put("A6a", code == "401", "GET /api/crm/logs with no login: %s" % code)
code = curl([API + "/admin/otp/master"])
put("C6", code in ("401", "403"), "GET /api/admin/otp/master: %s (404 would mean the route is missing)" % code)
code = curl(["-X", "POST", "-H", "Content-Type: application/json", "-d", "{}", API + "/user/info/via/email"])
put("S2", code in ("401", "403", "404"), "POST /api/user/info/via/email with no login: %s (422 = still open)" % code)
code = curl(["-X", "POST", "-H", "Content-Type: application/json", "-d", "{}", API + "/campaign/user/context"])
put("S20", code in ("401", "403", "404"), "POST /api/campaign/user/context with no login: %s (422 = still open)" % code)
code = curl([API + "/audit/timeline"])
put("C7", code != "404", "GET /api/audit/timeline: %s (404 = route missing)" % code)

# admin console and admin API from an address that is not on the allowlist (215's IPv6)
code = curl(["-6", "-H", "X-Forwarded-For: 134.119.214.215", "-H", "CF-Connecting-IP: 134.119.214.215", "https://admin-unified.mycountrymobile.com/"])
put("A7", code == "403", "admin console from a non-allowed address with forged headers: %s" % code)
code = curl(["-6", API + "/admin/plan/list"])
put("S13", code == "403", "admin API from a non-allowed address: %s (401 = reachable from anywhere; 2-step code needs the deep audit)" % code)

# direct access to the server, bypassing Cloudflare
code = curl(["-k", "--resolve", "api2.mycountrymobile.com:443:" + HOST96, "https://api2.mycountrymobile.com/api/plan/list"])
put("S16", code in ("000", "403", "421", "444"), "api2 sent straight to 104.131.68.96: %s (200/401 = reachable without Cloudflare)" % code)

# browser security header
hsts = header("https://unified.mycountrymobile.com/", "strict-transport-security")
try:
    age = int(hsts.split("max-age=")[1].split(";")[0]) if "max-age=" in hsts else 0
except Exception:
    age = 0
put("S24", age >= 15552000, "HSTS on unified: %s" % (hsts or "none"))

# public services
code = curl(["https://ai2.mycountrymobile.com/"])
put("B7b", code not in ("000", "502", "503", "504", "521"), "ai2.mycountrymobile.com: %s" % code)
code = curl(["https://status.mycountrymobile.com/"])
put("B9", code in ("200", "301", "302", "401"), "status.mycountrymobile.com: %s (302/401 = up behind its login)" % code)

# backup key on 215 limited to rsync
try:
    lines = [l for l in open("/root/.ssh/authorized_keys") if "104.131.68.96" in l or "mcm_backup_offsite" in l]
    put("S11", bool(lines) and all("command=" in l for l in lines), "%d backup key line(s) on 215; limited to a command: %s" % (len(lines), "yes" if lines and all("command=" in l for l in lines) else "NO"), "215")
except Exception as e:
    put("S11", None, "could not read authorized_keys", "215")

# the read-only checker on 96
err = ""
BK = []
try:
    out = subprocess.run(["ssh", "-i", "/root/.ssh/mcm_livecheck", "-o", "IdentitiesOnly=yes", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15",
                          "-o", "ControlPath=none", "root@" + HOST96], capture_output=True, text=True, timeout=120)
    data = json.loads(out.stdout)
    for k, v in data["results"].items():
        v["from"] = "96"
        R[k] = v
    BK = data.get("backups", [])
except Exception as e:
    err = "server checker failed: %s" % (str(e)[:120])

# copies that must have arrived on 215
import glob, os
def newest(pat):
    fs = sorted(glob.glob(pat), key=os.path.getmtime)
    return (os.path.basename(fs[-1]), round((time.time() - os.path.getmtime(fs[-1])) / 3600, 1)) if fs else (None, None)
off = {}
for k, pat in (("db", "/home/mcm-offsite-backups/20*"), ("secrets", "/home/mcm-offsite-backups/secrets/secrets-*.age"), ("mongo", "/home/mcm-offsite-backups/mongo-*")):
    n, a = newest(pat); off[k] = {"newest": n, "age_h": a}
for b in BK:
    if b["id"] in off: b["offsite_215"] = off[b["id"]]
print(json.dumps({"at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "results": R, "error": err, "backups": BK}))
