#!/usr/bin/env python3
"""Call Park report for the console: read-only, one endpoint.

    GET /api/park/report?days=7
    Authorization: Bearer <the user's login JWT>

The CDR loader writes one row per park into <tenant>.call_park_events
(cdr_park.py). This answers "how much parking happened, how long did callers
wait, how many were picked up, gave up or came back" for the caller's own
company, and nothing else:

  * the company comes from the token's user (users.company_uuid), then that
    company's database (companies.db_name) - never from the request;
  * every statement is a SELECT with bound parameters;
  * a company that has never parked a call answers zeros, not an error.

Modelled on /opt/recording-control/recording_control.py: same token check,
same database credentials (default-api's .env), same 127.0.0.1-only listener
behind an nginx location of its own. Times are the switch's clock (UTC).
"""
import base64
import hashlib
import hmac
import json
import re
import time
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

ENV_PATH = "/var/www/prod/default-api/.env"
LISTEN = ("127.0.0.1", 9101)
PATH = "/api/park/report"
MAX_DAYS = 92


def read_env(key):
    try:
        for line in open(ENV_PATH, encoding="utf-8"):
            line = line.strip()
            if line.startswith(key + "="):
                return line.split("=", 1)[1].strip().strip('"').strip("'")
    except Exception:
        pass
    return ""


JWT_SECRET = read_env("JWT_SECRET")


def b64url_decode(seg):
    seg += "=" * (-len(seg) % 4)
    return base64.urlsafe_b64decode(seg)


def verify_jwt(token):
    try:
        h, p, sig = token.split(".")
        expected = hmac.new(JWT_SECRET.encode(), (h + "." + p).encode(), hashlib.sha256).digest()
        if not hmac.compare_digest(expected, b64url_decode(sig)):
            return None
        claims = json.loads(b64url_decode(p))
        exp = claims.get("exp")
        if exp and time.time() > float(exp):
            return None
        return claims
    except Exception:
        return None


def connect(database=None):
    import pymysql
    return pymysql.connect(
        host=read_env("DB_HOST") or "127.0.0.1", port=int(read_env("DB_PORT") or 3306),
        user=read_env("DB_USER"), password=read_env("DB_PASSWORD"),
        database=database or read_env("DB_NAME") or "mycountrymobile_db",
        connect_timeout=3, read_timeout=10, charset="utf8mb4",
        cursorclass=pymysql.cursors.DictCursor,
    )


def tenant_db(claims):
    """The caller's company database, or None. From the token's user only."""
    user_uuid = str(claims.get("uuid") or claims.get("user_uuid") or claims.get("id") or "").strip()
    if not user_uuid:
        return None
    conn = connect()
    try:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT c.db_name FROM users u JOIN companies c ON c.uuid = u.company_uuid "
                "WHERE u.uuid = %s LIMIT 1",
                (user_uuid,),
            )
            row = cur.fetchone()
    finally:
        conn.close()
    name = str((row or {}).get("db_name") or "")
    return name if re.fullmatch(r"[A-Za-z0-9_]{1,64}", name) else None


def window(query):
    """[start, end) in UTC from ?days=N (1 = today so far)."""
    try:
        days = int((query.get("days") or ["7"])[0])
    except ValueError:
        days = 7
    days = max(1, min(MAX_DAYS, days))
    end = datetime.now(timezone.utc).replace(tzinfo=None)
    start = (end - timedelta(days=days - 1)).replace(hour=0, minute=0, second=0, microsecond=0)
    return days, start, end


def num(value):
    return int(value or 0)


def report(db, start, end):
    empty = {
        "totals": {"parked": 0, "picked_up": 0, "timed_out": 0, "abandoned": 0, "other": 0,
                   "avg_wait_seconds": 0, "max_wait_seconds": 0, "pickup_rate": 0},
        "by_day": [], "by_agent": [], "by_slot": [], "recent": [],
    }
    conn = connect(db)
    try:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT 1 FROM information_schema.tables WHERE table_schema = %s AND table_name = 'call_park_events'",
                (db,),
            )
            if not cur.fetchone():
                return empty
            where = "parked_at >= %s AND parked_at < %s"
            span = (start, end + timedelta(seconds=1))
            cur.execute(
                "SELECT COUNT(*) parked, SUM(outcome='picked_up') picked_up, SUM(outcome='timed_out') timed_out, "
                "SUM(outcome='abandoned') abandoned, SUM(outcome NOT IN ('picked_up','timed_out','abandoned')) other, "
                "ROUND(AVG(park_seconds)) avg_wait, MAX(park_seconds) max_wait "
                f"FROM call_park_events WHERE {where}", span)
            t = cur.fetchone() or {}
            parked = num(t.get("parked"))
            totals = {
                "parked": parked, "picked_up": num(t.get("picked_up")), "timed_out": num(t.get("timed_out")),
                "abandoned": num(t.get("abandoned")), "other": num(t.get("other")),
                "avg_wait_seconds": num(t.get("avg_wait")), "max_wait_seconds": num(t.get("max_wait")),
                "pickup_rate": round(100.0 * num(t.get("picked_up")) / parked) if parked else 0,
            }
            cur.execute(
                "SELECT DATE(parked_at) day, COUNT(*) parked, SUM(outcome='picked_up') picked_up, "
                "SUM(outcome='abandoned') abandoned, SUM(outcome='timed_out') timed_out, ROUND(AVG(park_seconds)) avg_wait "
                f"FROM call_park_events WHERE {where} GROUP BY DATE(parked_at) ORDER BY day", span)
            by_day = [{"day": str(r["day"]), "parked": num(r["parked"]), "picked_up": num(r["picked_up"]),
                       "abandoned": num(r["abandoned"]), "timed_out": num(r["timed_out"]),
                       "avg_wait_seconds": num(r["avg_wait"])} for r in cur.fetchall()]
            cur.execute(
                "SELECT ext, SUM(parked) parked, SUM(picked) picked_up FROM ("
                f" SELECT parked_by ext, COUNT(*) parked, 0 picked FROM call_park_events WHERE {where} AND parked_by IS NOT NULL GROUP BY parked_by"
                " UNION ALL"
                f" SELECT picked_up_by ext, 0 parked, COUNT(*) picked FROM call_park_events WHERE {where} AND picked_up_by IS NOT NULL GROUP BY picked_up_by"
                ") x GROUP BY ext ORDER BY parked DESC, picked_up DESC LIMIT 50", span + span)
            by_agent = [{"extension": str(r["ext"]), "parked": num(r["parked"]), "picked_up": num(r["picked_up"])}
                        for r in cur.fetchall()]
            cur.execute(
                "SELECT slot, COUNT(*) parked, ROUND(AVG(park_seconds)) avg_wait "
                f"FROM call_park_events WHERE {where} AND slot IS NOT NULL GROUP BY slot ORDER BY slot", span)
            by_slot = [{"slot": str(r["slot"]), "parked": num(r["parked"]), "avg_wait_seconds": num(r["avg_wait"])}
                       for r in cur.fetchall()]
            cur.execute(
                "SELECT parked_at, slot, parked_by, caller_number, park_seconds, outcome, picked_up_by "
                f"FROM call_park_events WHERE {where} ORDER BY parked_at DESC LIMIT 50", span)
            recent = [{"parked_at": r["parked_at"].strftime("%Y-%m-%dT%H:%M:%SZ") if r["parked_at"] else None,
                       "slot": r["slot"], "parked_by": r["parked_by"], "caller_number": r["caller_number"],
                       "wait_seconds": num(r["park_seconds"]), "outcome": r["outcome"],
                       "picked_up_by": r["picked_up_by"]} for r in cur.fetchall()]
    finally:
        conn.close()
    return {"totals": totals, "by_day": by_day, "by_agent": by_agent, "by_slot": by_slot, "recent": recent}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _send(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        url = urlparse(self.path)
        if url.path.rstrip("/") != PATH:
            return self._send(404, {"success": False, "message": "not found"})
        auth = self.headers.get("Authorization", "")
        token = auth[7:].strip() if auth.lower().startswith("bearer ") else ""
        claims = verify_jwt(token) if token else None
        if claims is None:
            return self._send(401, {"success": False, "message": "unauthorized"})
        try:
            db = tenant_db(claims)
        except Exception:
            return self._send(503, {"success": False, "message": "could not look up your company"})
        if not db:
            return self._send(403, {"success": False, "message": "no company for this login"})
        days, start, end = window(parse_qs(url.query))
        try:
            data = report(db, start, end)
        except Exception as exc:
            print(f"park report failed for {db}: {type(exc).__name__}: {exc}", flush=True)
            return self._send(500, {"success": False, "message": "the park report could not be read"})
        return self._send(200, {"success": True, "days": days,
                                "from": start.strftime("%Y-%m-%dT%H:%M:%SZ"),
                                "to": end.strftime("%Y-%m-%dT%H:%M:%SZ"), **data})


if __name__ == "__main__":
    if not JWT_SECRET:
        raise SystemExit("JWT_SECRET not found in %s" % ENV_PATH)
    print(f"park report listening on {LISTEN[0]}:{LISTEN[1]}", flush=True)
    ThreadingHTTPServer(LISTEN, Handler).serve_forever()
