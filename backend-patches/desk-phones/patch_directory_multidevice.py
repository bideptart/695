"""Directory: several desk phones on one extension, each with its own password.

Until now the lookup took the newest sip_devices row for an extension and
returned that one password, so adding a second phone to a person silently
locked the first one out. On a registration the switch hands the directory
the digest the phone computed (sip_auth_response with its nonce, uri, method
and qop), so the directory can work out which of the extension's devices is
asking and answer with THAT device's password.
"""
p = "/opt/fs-directory-manager/directory_service.py"
s = open(p).read()


def swap(old, new):
    global s
    assert s.count(old) == 1, "anchor not found once: " + old[:120]
    s = s.replace(old, new)


swap('''def lookup_sip_device(domain, username, action=""):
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
''', '''def digest_matches(password, params):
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
        WHERE c.db_name = %s AND d.sip_username = %s
        ORDER BY d.created_at DESC
    """
    conn = get_db_connection()
    try:
        with conn.cursor() as cursor:
            cursor.execute(query, (db_name, username))
            rows = cursor.fetchall() or []
    finally:
        conn.close()
    if not rows:
        return None
    row = pick_device(list(rows), params or {}, action)
''')

swap('''                    row = lookup_sip_device(domain, user, action)
''', '''                    row = lookup_sip_device(domain, user, action, params)
''')

open(p, "w").write(s)
print("directory patched")
