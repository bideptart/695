#!/usr/bin/env python3
"""Patch /opt/fs-directory-manager/directory_service.py so a desk phone logs in
with its OWN password from sip_devices.

Writes directory_service.py.new next to the live file; never touches the live
file itself. Refuses to run if the anchors it edits are not where it expects.
"""
import sys

SRC = "/opt/fs-directory-manager/directory_service.py"
DST = "/opt/fs-directory-manager/directory_service.py.new"

s = open(SRC).read()
if "lookup_sip_device" in s:
    print("already patched"); sys.exit(0)

# ---- 1. the device lookup, placed before log() ------------------------------
anchor_fn = "def log(level, msg):\n"
assert anchor_fn in s, "anchor: def log"
device_fn = '''# desk phones: a handset logs in as the bare extension and has its OWN password
#
# The browser is `1000_web` and the mobile app `1000_mobile`; both keep using
# users.password below. A physical phone (Yealink, Poly) registers as plain
# `1000` and the platform gives every handset its own SIP secret in
# sip_devices (Company > Desk phones). A room phone has no person at all: its
# sip_username is a room extension that exists in no users row, so it can only
# be found here. When the bare login matches no device we fall through to the
# person lookup, so nothing that worked before this patch stops working.
DEVICE_LOGIN_RE = re.compile(r'^\\d{2,8}$')


def lookup_sip_device(domain, username, action=""):
    domain_part = domain.replace(f".{BASE_DOMAIN}", "")
    db_name = f"{DATABASE_PREFIX}{domain_part}"
    query = """
        SELECT d.uuid AS device_uuid, d.sip_username AS extension, d.sip_password AS password,
               d.label, d.user_uuid, d.company_uuid, d.vendor, d.model,
               u.first_name, u.last_name, u.status, u.deleted_at
        FROM sip_devices d
        JOIN companies c ON c.uuid = d.company_uuid
        LEFT JOIN users u ON u.uuid = d.user_uuid
        WHERE c.db_name = %s AND d.sip_username = %s
        ORDER BY d.created_at DESC
        LIMIT 1
    """
    conn = get_db_connection()
    try:
        with conn.cursor() as cursor:
            cursor.execute(query, (db_name, username))
            row = cursor.fetchone()
    finally:
        conn.close()
    if not row:
        return None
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
        "extension": row["extension"],
        "uuid": owner_uuid,
        "name": name,
        "password": row["password"],
        "company_uuid": row["company_uuid"],
        "device_uuid": row["device_uuid"],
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


'''
s = s.replace(anchor_fn, device_fn + anchor_fn, 1)

# ---- 2. the request path: device first for a bare login, else the person ----
old = '''        if action in ("sip_auth", "user_call", "") and domain and user:
            row = lookup_sip_user(domain, user, action)
            if row:
'''
new = '''        if action in ("sip_auth", "user_call", "") and domain and user:
            row = None
            if DEVICE_LOGIN_RE.match(user):
                try:
                    row = lookup_sip_device(domain, user, action)
                except Exception as e:
                    # A missing table or a database hiccup must not take
                    # registration down: fall through to the person lookup.
                    log("error", f"desk phone lookup error (falling back to person): {e}")
                    row = None
                if row and action == "sip_auth":
                    note_device_seen(row["device_uuid"], params)
            if row is None:
                row = lookup_sip_user(domain, user, action)
            if row:
'''
assert old in s, "anchor: do_POST lookup block"
s = s.replace(old, new, 1)

open(DST, "w").write(s)
import py_compile
py_compile.compile(DST, doraise=True)
print("wrote", DST)
