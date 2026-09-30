"""Directory: one SIP login per handset ("1000_p1"), and the bare extension
fans out to every handset of that extension when the switch dials it."""
p = "/opt/fs-directory-manager/directory_service.py"
s = open(p).read()


def swap(old, new):
    global s
    assert s.count(old) == 1, "anchor not found once: " + old[:120]
    s = s.replace(old, new)


# 1. template: the user's dial-string becomes a placeholder
swap('''            <param name="dial-string" value="{{presence_id=${{dialed_user}}@${{dialed_domain}}}}${{sofia_contact(*/${{dialed_user}}@${{dialed_domain}})}}"/>
          </params>
          <variables>''', '''            <param name="dial-string" value="{dial_string}"/>
          </params>
          <variables>''')

swap('''NOT_FOUND_TPL = """''', '''# What a user's dial-string is unless the lookup says otherwise: the one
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


NOT_FOUND_TPL = """''')

# 2. logins: bare extension (legacy) or extension_pN
swap('''DEVICE_LOGIN_RE = re.compile(r'^\\d{2,8}$')''',
     '''DEVICE_LOGIN_RE = re.compile(r'^\\d{2,8}(_p\\d{1,3})?$')
LOGIN_SUFFIX_RE = re.compile(r'_p\\d{1,3}$')''')

# 3. lookup: exact login, or every handset of a bare extension
swap('''        WHERE c.db_name = %s AND d.sip_username = %s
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
''', '''        WHERE c.db_name = %s AND (d.sip_username = %s OR d.sip_username LIKE %s)
        ORDER BY d.created_at ASC
    """
    # "1000_p2" is one handset; "1000" is every handset of that extension
    # (their "_p" logins, plus a handset still logging in as plain "1000").
    exact = LOGIN_SUFFIX_RE.search(username) is not None
    like = username if exact else username + "\\\\_p%"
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
''')

# 4. the returned identity: extension is the part before _p; dial string
swap('''    return {
        "extension": row["extension"],
        "uuid": owner_uuid,
        "name": name,
        "password": row["password"],
        "company_uuid": row["company_uuid"],
        "device_uuid": row["device_uuid"],
    }
''', '''    return {
        "extension": LOGIN_SUFFIX_RE.sub("", str(row["extension"])),
        "uuid": owner_uuid,
        "name": name,
        "password": row["password"],
        "company_uuid": row["company_uuid"],
        "device_uuid": row["device_uuid"],
        "dial_string": fanout,
    }
''')

# 5. the response carries the dial string
swap('''                response = DIRECTORY_TPL.format(
                    domain=domain,
                    user_id=user,
                    password=row.get("password", "1234"),''', '''                response = DIRECTORY_TPL.format(
                    domain=domain,
                    user_id=user,
                    dial_string=row.get("dial_string") or DEFAULT_DIAL_STRING,
                    password=row.get("password", "1234"),''')

open(p, "w").write(s)
print("directory patched")
