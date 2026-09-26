#!/usr/bin/env python3
"""Runs ON each fleet box (via ssh -i monitor_key), prints one JSON line.

Kept dependency-free (stdlib only) since we cannot assume any package is
installed on a box we do not control the environment of.
"""
import json
import socket
import subprocess


def sh(cmd, timeout=8):
    try:
        p = subprocess.run(cmd, shell=True, capture_output=True, text=True, timeout=timeout)
        return p.stdout.strip()
    except Exception:
        return ""


def port_open(host, port, timeout=3):
    try:
        s = socket.create_connection((host, port), timeout=timeout)
        s.close()
        return True
    except Exception:
        return False


result = {}

# PM2 process list
pm2_raw = sh("pm2 jlist 2>/dev/null")
try:
    procs = json.loads(pm2_raw) if pm2_raw else []
    result["pm2"] = [
        {
            "name": p.get("name"),
            "status": p.get("pm2_env", {}).get("status"),
            "restarts": p.get("pm2_env", {}).get("restart_time"),
        }
        for p in procs
    ]
except Exception:
    result["pm2"] = None

# Local MySQL (root socket auth — true on every box in this fleet)
mysql_out = sh("mysql -N -e 'SELECT 1;' 2>&1")
result["mysql_local"] = mysql_out.strip() == "1"

# Local MongoDB, if this box runs one
mongo_out = sh("mongosh --quiet --eval 'db.runCommand({ping:1}).ok' 2>&1")
result["mongo_local"] = mongo_out.strip() == "1"

# Docker containers (FreeSWITCH / LiveKit / etc.)
docker_raw = sh("docker ps --format '{{.Names}}|{{.Status}}' 2>/dev/null")
result["docker"] = [line for line in docker_raw.splitlines() if line]

# Telephony ports, checked locally on the box
result["ports"] = {
    "sip_5060": port_open("127.0.0.1", 5060),
    "sip_5061": port_open("127.0.0.1", 5061),
    "sip_ws_8080": port_open("127.0.0.1", 8080),
    "turn_3478": port_open("127.0.0.1", 3478),
}

print(json.dumps(result))
