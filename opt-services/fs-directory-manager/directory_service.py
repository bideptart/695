#!/usr/bin/env python3
"""FreeSWITCH Directory Service - handles xml_curl directory lookups against MySQL."""

import os
import re
import json
import datetime
import hashlib
from http.server import HTTPServer, BaseHTTPRequestHandler
from urllib.parse import parse_qs
import pymysql
import pymysql.cursors

LISTEN_ADDR = os.environ.get("HTTP_LISTEN_ADDR", "localhost:9001")
BASE_DOMAIN = os.environ.get("BASE_DOMAIN", "mycountrymobile.com")
MYSQL_DSN = os.environ.get("MYSQL_DSN", "")
DATABASE_PREFIX = os.environ.get("DATABASE_PREFIX", "mcm_")
LOG_LEVEL = os.environ.get("LOG_LEVEL", "info")

DIRECTORY_TPL = """<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<document type="freeswitch/xml">
  <section name="directory">
    <domain name="{domain}">
      <params>
        <param name="dial-string" value="{{presence_id=${{dialed_user}}@${{dialed_domain}}}}${{sofia_contact(*/${{dialed_user}}@${{dialed_domain}})}}"/>
      </params>
      <users>
        <user id="{user_id}">
          <params>
            <param name="password" value="{password}"/>
            <param name="vm-enabled" value="false"/>
            <param name="vm-password" value="1234"/>
            <param name="dial-string" value="{dial_string}"/>
          </params>
          <variables>
            <variable name="user_context" value="default"/>
            <variable name="domain_name" value="{domain}"/>
            <variable name="domain" value="{domain}"/>
            <variable name="caller_id_name" value="{caller_name}"/>
            <variable name="caller_id_number" value="{extension}"/>
            <variable name="accountcode" value="{extension}"/>
            <variable name="user_uuid" value="{user_uuid}"/>
            <variable name="company_uuid" value="{company_uuid}"/>
          </variables>
        </user>
      </users>
    </domain>
  </section>
</document>"""

# What a user's dial-string is unless the lookup says otherwise: the one
# registration under that login.
DEFAULT_DIAL_STRING = "{presence_id=${dialed_user}@${dialed_domain}}${sofia_contact(*/${dialed_user}@${dialed_domain})}"


def fanout_dial_string(extension, logins):
    """Ring every handset of an extension at once. `logins` are the handsets'
    own SIP logins; the bare extension is kept in the list for a phone that
    was provisioned before logins carried a suffix and has not fetched its
    new config yet. A login with no registration contributes a leg that fails
    at once, which the bridge ignores."""
    names = [extension] + [l for l in logins if l != extension]
    contacts = ",".join("${sofia_contact(*/%s@${dialed_domain})}" % n for n in names)
    return "{presence_id=%s@${dialed_domain}}%s" % (extension, contacts)


NOT_FOUND_TPL = """<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<document type="freeswitch/xml">
  <section name="result">
    <result status="not found" />
  </section>
</document>"""

EMPTY_DIR_TPL = """<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<document type="freeswitch/xml">
  <section name="directory">
    <domain name="{domain}">
      <params>
        <param name="dial-string" value="{{presence_id=${{dialed_user}}@${{dialed_domain}}}}${{sofia_contact(*/${{dialed_user}}@${{dialed_domain}})}}"/>
      </params>
      <users/>
    </domain>
  </section>
</document>"""


def parse_dsn(dsn):
    m = re.match(r'^(\w+):(.+)@tcp\(([^)]+)\)/([^?]+)(\?.*)?$', dsn)
    if not m:
        raise ValueError(f"Cannot parse DSN: {dsn}")
    host_port = m.group(3)
    host, port = host_port.rsplit(":", 1) if ":" in host_port else (host_port, "3306")
    params = m.group(5) or ""
    use_ssl = "tls" in params
    return {
        "user": m.group(1),
        "password": m.group(2),
        "host": host,
        "port": int(port),
        "database": m.group(4),
        "use_ssl": use_ssl,
    }


DB_CONFIG = None

def get_db_connection():
    global DB_CONFIG
    if DB_CONFIG is None:
        DB_CONFIG = parse_dsn(MYSQL_DSN)

    kwargs = {
        "host": DB_CONFIG["host"],
        "port": DB_CONFIG["port"],
        "user": DB_CONFIG["user"],
        "password": DB_CONFIG["password"],
        "database": DB_CONFIG["database"],
        "connect_timeout": 5,
        "cursorclass": pymysql.cursors.DictCursor,
    }
    if DB_CONFIG["use_ssl"]:
        import ssl as _ssl
        ctx = _ssl.create_default_context()
        ctx.check_hostname = False
        ctx.verify_mode = _ssl.CERT_NONE
        kwargs["ssl"] = ctx

    return pymysql.connect(**kwargs)


# person_states: a person who is not ACTIVE, or is removed, has no phone
#
# Removing a person is a soft delete: the row stays with deleted_at set and
# status still ACTIVE. Suspending sets status = 'SUSPENDED'; an invite not yet
# accepted is 'PENDING'. None of them may register or be rung. The decision is
# made here, in code, rather than in the SQL, so the log can say which it was.
def person_switch_refusal(row):
    """None when the person may use the phone; otherwise the reason, as the
    product names the state: REMOVED, SUSPENDED, PENDING, INACTIVE, EXPIRED."""
    if not row:
        return None
    if row.get("deleted_at"):
        return "REMOVED"
    status = str(row.get("status") or "").strip().upper()
    if status == "ACTIVE":
        return None
    return status or "UNKNOWN"


def lookup_sip_user(domain, username, action=""):
    username = re.sub(r'_(web|mobile|pstn)$', '', username)
    domain_part = domain.replace(f".{BASE_DOMAIN}", "")
    db_name = f"{DATABASE_PREFIX}{domain_part}"

    query = """
        SELECT u.extension, u.uuid, CONCAT(u.first_name, ' ', u.last_name) AS name,
               u.caller_id, u.company_uuid, u.password, u.status, u.deleted_at
        FROM users u
        JOIN companies c ON c.uuid = u.company_uuid
        WHERE c.db_name = %s AND u.extension = %s
        LIMIT 1
    """
    try:
        conn = get_db_connection()
        with conn.cursor() as cursor:
            cursor.execute(query, (db_name, username))
            row = cursor.fetchone()
        conn.close()
        refusal = person_switch_refusal(row)
        if refusal:
            log("info", f"person refused on the switch: ext={row['extension']}, state={refusal}, db_name={db_name}, action={action or 'lookup'}")
            return None
        if row:
            log("info", f"Found user: ext={row['extension']}, name={row['name']}, db_name={db_name}")
        else:
            log("warn", f"User not found: ext={username}, db_name={db_name}, domain={domain}")
        return row
    except Exception as e:
        log("error", f"MySQL query error: {e}")
        return None


# desk phones: a handset logs in as the bare extension and has its OWN password
#
# The browser is `1000_web` and the mobile app `1000_mobile`; both keep using
# users.password below. A physical phone (Yealink, Poly) registers as plain
# `1000` and the platform gives every handset its own SIP secret in
# sip_devices (Company > Desk phones). A room phone has no person at all: its
# sip_username is a room extension that exists in no users row, so it can only
# be found here. When the bare login matches no device we fall through to the
# person lookup, so nothing that worked before this patch stops working.
DEVICE_LOGIN_RE = re.compile(r'^\d{2,8}(_p\d{1,3})?$')
LOGIN_SUFFIX_RE = re.compile(r'_p\d{1,3}$')


def digest_matches(password, params):
    """Does this password produce the digest the phone sent? None when the
    request carries no digest (a user_call lookup, or a first REGISTER before
    the challenge), so the caller can tell "no" from "cannot tell"."""
    response = params.get("sip_auth_response")
    nonce, uri, method = params.get("sip_auth_nonce"), params.get("sip_auth_uri"), params.get("sip_auth_method")
    if not (response and nonce and uri and method):
        return None
    user = params.get("sip_auth_username") or params.get("user") or ""
    realm = params.get("sip_auth_realm") or params.get("domain") or ""
    ha1 = hashlib.md5(f"{user}:{realm}:{password}".encode()).hexdigest()
    ha2 = hashlib.md5(f"{method}:{uri}".encode()).hexdigest()
    qop = params.get("sip_auth_qop")
    if qop:
        nc, cnonce = params.get("sip_auth_nc") or "", params.get("sip_auth_cnonce") or ""
        expected = hashlib.md5(f"{ha1}:{nonce}:{nc}:{cnonce}:{qop}:{ha2}".encode()).hexdigest()
    else:
        expected = hashlib.md5(f"{ha1}:{nonce}:{ha2}".encode()).hexdigest()
    return expected.lower() == str(response).lower()


def pick_device(rows, params, action):
    """One extension, several phones: the one that is actually asking.

    A registration carries the phone's digest, so try each device's password
    and keep the match. Without a digest (the switch dialling the extension,
    or the first unchallenged REGISTER) the password returned does not decide
    anything, so the phone seen most recently is the sensible answer."""
    if len(rows) == 1:
        return rows[0]
    if action == "sip_auth":
        verdicts = [digest_matches(r["password"], params) for r in rows]
        for row, ok in zip(rows, verdicts):
            if ok:
                return row
        if any(v is False for v in verdicts):
            log("info", f"no desk phone password matched for ext={rows[0]['extension']} "
                        f"({len(rows)} phones); answering with the most recent")
    rows = sorted(rows, key=lambda r: (r.get("last_seen_at") or datetime.datetime.min,
                                       r.get("created_at") or datetime.datetime.min), reverse=True)
    return rows[0]


def lookup_sip_device(domain, username, action="", params=None):
    domain_part = domain.replace(f".{BASE_DOMAIN}", "")
    db_name = f"{DATABASE_PREFIX}{domain_part}"
    query = """
        SELECT d.uuid AS device_uuid, d.sip_username AS extension, d.sip_password AS password,
               d.label, d.user_uuid, d.company_uuid, d.vendor, d.model,
               d.created_at, d.last_seen_at,
               u.first_name, u.last_name, u.status, u.deleted_at
        FROM sip_devices d
        JOIN companies c ON c.uuid = d.company_uuid
        LEFT JOIN users u ON u.uuid = d.user_uuid
        WHERE c.db_name = %s AND (d.sip_username = %s OR d.sip_username LIKE %s)
        ORDER BY d.created_at ASC
    """
    # "1000_p2" is one handset; "1000" is every handset of that extension
    # (their "_p" logins, plus a handset still logging in as plain "1000").
    exact = LOGIN_SUFFIX_RE.search(username) is not None
    like = username if exact else username + "\\_p%"
    conn = get_db_connection()
    try:
        with conn.cursor() as cursor:
            cursor.execute(query, (db_name, username, like))
            rows = cursor.fetchall() or []
    finally:
        conn.close()
    if not rows:
        return None
    rows = list(rows)
    fanout = None
    if not exact and action != "sip_auth" and len(rows) >= 1:
        # the switch is dialling the extension: ring all of its handsets
        fanout = fanout_dial_string(username, [r["extension"] for r in rows if r.get("extension")])
    row = pick_device(rows, params or {}, action)
    if row.get("user_uuid"):
        refusal = person_switch_refusal(row)
        if refusal:
            log("info", f"desk phone refused with its person: ext={row['extension']}, state={refusal}, db_name={db_name}, action={action or 'lookup'}")
            return None
        name = f"{row.get('first_name') or ''} {row.get('last_name') or ''}".strip() or row.get("label") or row["extension"]
        owner_uuid = row["user_uuid"]
    else:
        name = row.get("label") or row["extension"]
        owner_uuid = row["device_uuid"]
    log("info", f"Found desk phone: ext={row['extension']}, {row.get('vendor')} {row.get('model')}, name={name}, db_name={db_name}, action={action or 'lookup'}")
    return {
        "extension": LOGIN_SUFFIX_RE.sub("", str(row["extension"])),
        "uuid": owner_uuid,
        "name": name,
        "password": row["password"],
        "company_uuid": row["company_uuid"],
        "device_uuid": row["device_uuid"],
        "dial_string": fanout,
    }


def note_device_seen(device_uuid, params):
    """Best effort: remember which handset last asked for this login. Not a
    proof of registration (the switch checks the digest after this lookup),
    so last_seen_at is left alone; only the agent and address are recorded."""
    agent = (params.get("sip_user_agent") or "")[:120]
    ip = (params.get("ip") or params.get("sip_contact_host") or "")[:45]
    if not agent and not ip:
        return
    try:
        conn = get_db_connection()
        try:
            with conn.cursor() as cursor:
                cursor.execute(
                    "UPDATE sip_devices SET last_user_agent = %s, last_ip = %s WHERE uuid = %s",
                    (agent or None, ip or None, device_uuid),
                )
            conn.commit()
        finally:
            conn.close()
    except Exception as e:
        log("warn", f"could not note desk phone agent: {e}")


def log(level, msg):
    if level == "debug" and LOG_LEVEL != "debug":
        return
    ts = datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
    print(json.dumps({"level": level, "@timestamp": ts, "msg": msg}), flush=True)


class DirectoryHandler(BaseHTTPRequestHandler):
    def do_POST(self):
        length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(length).decode("utf-8")
        params = {k: v[0] for k, v in parse_qs(body).items()}

        action = params.get("action", "")
        domain = params.get("domain", params.get("key_value", ""))
        user = params.get("user", params.get("sip_auth_username", ""))
        purpose = params.get("purpose", "")

        log("debug", f"action={action}, domain={domain}, user={user}, purpose={purpose}")

        response = NOT_FOUND_TPL

        if action in ("sip_auth", "user_call", "") and domain and user:
            row = None
            if DEVICE_LOGIN_RE.match(user):
                try:
                    row = lookup_sip_device(domain, user, action, params)
                except Exception as e:
                    # A missing table or a database hiccup must not take
                    # registration down: fall through to the person lookup.
                    log("error", f"desk phone lookup error (falling back to person): {e}")
                    row = None
                if row and action == "sip_auth":
                    note_device_seen(row["device_uuid"], params)
            if row is None:
                row = lookup_sip_user(domain, user, action)
            # An account with no password must not be given one. The
            # template used to fall back to a literal, so a person whose
            # password column was empty was published to the switch with the
            # placeholder as their SIP secret - anyone who guessed it could
            # register as that extension from anywhere on the internet and
            # place calls billed to the company. Two live accounts were in
            # that state on 9 Sep 2026. No password now means no answer:
            # FreeSWITCH gets "user not found" and the registration fails,
            # which is the only safe reading of "there is nothing to check".
            if row and not str(row.get("password") or "").strip():
                log("warn", "refusing to authenticate an account with no password "
                            f"(user={user}, domain={domain}) - set a password for it")
                row = None
            if row:
                response = DIRECTORY_TPL.format(
                    domain=domain,
                    user_id=user,
                    dial_string=row.get("dial_string") or DEFAULT_DIAL_STRING,
                    password=row["password"],
                    caller_name=row.get("name", row["extension"]),
                    extension=row["extension"],
                    user_uuid=row["uuid"],
                    company_uuid=row["company_uuid"],
                )
                # MCM_SIP_CALL_AUTH_V1: answering FreeSWITCH's INVITE challenge. The
                # password and every refusal above are the same as for REGISTER;
                # only the call's variables differ: publishing the person's
                # <variables> would move the call to context "default" and add
                # caller_id/accountcode/... variables no call carries today
                # (esl-manager and cdr-ingest expect context "internal").
                if action == "sip_auth" and str(params.get("sip_auth_method") or "").upper() == "INVITE":
                    response = re.sub(
                        r"<variables>.*?</variables>",
                        '<variables>\n            <variable name="user_context" value="internal"/>\n          </variables>',
                        response, count=1, flags=re.S)
        elif purpose in ("gateways", "network-list"):
            response = EMPTY_DIR_TPL.format(domain=domain or BASE_DOMAIN)

        body_bytes = response.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/xml")
        self.send_header("Content-Length", str(len(body_bytes)))
        self.end_headers()
        self.wfile.write(body_bytes)

    def log_message(self, fmt, *args):
        pass


def main():
    if not MYSQL_DSN:
        log("fatal", "MYSQL_DSN environment variable is required")
        return

    host, port = LISTEN_ADDR.rsplit(":", 1)
    host = host if host and host != "localhost" else "127.0.0.1"
    port = int(port)

    try:
        conn = get_db_connection()
        conn.close()
        log("info", "MySQL connection verified OK")
    except Exception as e:
        log("error", f"MySQL connection failed: {e}")

    server = HTTPServer((host, port), DirectoryHandler)
    log("info", f"Directory service listening on {host}:{port}")
    server.serve_forever()


if __name__ == "__main__":
    main()
