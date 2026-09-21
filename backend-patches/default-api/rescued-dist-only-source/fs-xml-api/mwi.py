"""The message waiting light: how many unread messages, and telling the phone.

A desk phone asks the switch to keep it informed about its mailbox, and the
switch has always accepted the question and then answered with nothing - no
count, no waiting flag - so the lamp could never come on. Proved 9 Sep 2026
with a software phone: the subscription is accepted (202) and the NOTIFY that
follows carries an empty body.

Two things were missing and both are here.

COUNTING. Until today a voicemail row did not say whose mailbox it was in:
`extension` holds the CALLER's number and `destination_number` the DID that
was dialled. `vm_target_extension` now records the owner, so a count per
person is finally a single honest query.

TELLING. Nothing publishes mailbox state, because the voicemail module is not
loaded - voicemail here is our own scripting. FreeSWITCH will still send a
proper NOTIFY to every subscribed handset if it is handed a MESSAGE_WAITING
event, so that is what push() does, over the event socket.

Deliberate choices:

  * A light that turns on and never off is worse than no light at all. So the
    caller is expected to push again when a message is read, and the router
    re-checks anything it has lit until the count reaches zero.
  * Counting failures never light a lamp. Anything unreadable returns None,
    which every caller treats as "do not touch the light", never as zero.
  * The account is the person's extension at their own company domain, which
    is exactly the address the phone subscribed with. Getting that wrong lights
    the wrong desk, so it is built in one place and nowhere else.
"""

import re
import socket
import urllib.parse

# The switch's event socket. Loopback only: it is not reachable off the box.
ESL_HOST = "127.0.0.1"
ESL_PORT = 8021
ESL_PASSWORD = "ClueCon"
ESL_TIMEOUT = 4


def mailbox_account(extension, domain):
    """The address a handset subscribed with, and the one FreeSWITCH matches
    a MESSAGE_WAITING event against. Returns "" when either half is missing,
    which callers read as "nothing to tell"."""
    ext = str(extension or "").strip()
    dom = str(domain or "").strip()
    if not ext or not dom:
        return ""
    return "sip:%s@%s" % (ext, dom)


def voice_message_value(new_count, old_count=0):
    """The `MWI-Voice-Message` value: "new/old (new-urgent/old-urgent)".
    Urgent counts are always zero here - nothing in this platform marks a
    message urgent, and inventing a number would be a lie a phone displays."""
    new = max(0, int(new_count or 0))
    old = max(0, int(old_count or 0))
    return "%d/%d (0/0)" % (new, old)


def event_body(account, new_count, old_count=0):
    """The MESSAGE_WAITING event, exactly as the event socket wants it:
    the command, the headers, then a blank line to send it.

    `MWI-Messages-Waiting` is what actually drives the lamp; the counts are
    what a phone with a screen shows next to it."""
    waiting = "yes" if int(new_count or 0) > 0 else "no"
    return "\n".join([
        "sendevent MESSAGE_WAITING",
        "MWI-Messages-Waiting: %s" % waiting,
        "MWI-Message-Account: %s" % account,
        "MWI-Voice-Message: %s" % voice_message_value(new_count, old_count),
        "", "",
    ])


UNREAD_SQL = (
    "SELECT COUNT(*) AS n FROM `%s`.call_history "
    "WHERE is_voicemail = 1 AND seen_at IS NULL AND vm_target_extension = %%s"
)


def unread_count(conn, db_name, extension, log=None):
    """How many unread messages this extension has, or None when it cannot be
    worked out. None never means zero: a database that will not answer must
    leave the lamp exactly as it is rather than switch it off.

    `is_voicemail` is a tinyint. Comparing it to 'Y' silently matches every
    ordinary call, because MySQL reads 'Y' as 0 - that mistake made 282 normal
    calls look like unread messages while this was being written."""
    ext = str(extension or "").strip()
    name = str(db_name or "").strip()
    if not ext or not name or not name.replace("_", "").isalnum():
        return None
    try:
        with conn.cursor() as cur:
            cur.execute(UNREAD_SQL % name, (ext,))
            row = cur.fetchone()
        if row is None:
            return 0
        return int(row["n"] if isinstance(row, dict) else row[0])
    except Exception as e:
        if log:
            log("warn", "could not count unread voicemail: %s" % e, extension=ext, db=name)
        return None


def push(account, new_count, old_count=0, host=ESL_HOST, port=ESL_PORT,
         password=ESL_PASSWORD, timeout=ESL_TIMEOUT, log=None):
    """Tell the switch the mailbox state so it notifies every subscribed
    handset. True when the switch accepted it.

    Never raises: the lamp is a courtesy, and a switch that will not take the
    event must not break whatever call flow asked for it."""
    if not account:
        return False
    sock = None
    try:
        sock = socket.create_connection((host, port), timeout=timeout)
        sock.settimeout(timeout)
        sock.recv(4096)                                   # auth/request greeting
        sock.sendall(("auth %s\n\n" % password).encode())
        reply = sock.recv(4096).decode(errors="replace")
        if "+OK" not in reply:
            if log:
                log("warn", "event socket refused the password, voicemail light not sent")
            return False
        sock.sendall(event_body(account, new_count, old_count).encode())
        reply = sock.recv(4096).decode(errors="replace")
        ok = "+OK" in reply
        if log and not ok:
            log("warn", "switch would not take the voicemail light event: %s" % reply.strip()[:80])
        return ok
    except Exception as e:
        if log:
            log("warn", "could not reach the event socket for the voicemail light: %s" % e)
        return False
    finally:
        if sock is not None:
            try:
                sock.close()
            except Exception:
                pass


# The address a handset subscribes with is its LOGIN, not the extension.
# Measured 9 Sep 2026 against the live switch: the phone on extension 2002
# had three message-summary subscriptions and every one named "2002_p1".
# Pushing to "sip:2002@..." would have reached nothing at all. A person can
# hold several handsets, so every login gets the event.
LOGINS_SQL = (
    "SELECT d.sip_username FROM sip_devices d "
    "JOIN companies c ON c.uuid = d.company_uuid "
    "WHERE c.db_name = %s AND d.deleted_at IS NULL "
    "AND (d.sip_username = %s OR d.sip_username LIKE %s) "
    "ORDER BY d.created_at ASC, d.id ASC"
)


def handset_logins(conn, db_name, extension, log=None):
    """The SIP logins of this extension's handsets - "1000_p1", "1000_p2", or
    the bare "1000" for one provisioned before logins carried a suffix.

    Returns [] on any failure, which is safe: the caller still pushes to the
    bare extension, so a lookup problem costs at most a lamp, never a wrong one.
    """
    ext = str(extension or "").strip()
    name = str(db_name or "").strip()
    if not ext or not name or not name.replace("_", "").isalnum():
        return []
    try:
        with conn.cursor() as cur:
            cur.execute(LOGINS_SQL, (name, ext, ext + "\\_p%"))
            rows = cur.fetchall() or []
        out = []
        for row in rows:
            login = str((row["sip_username"] if isinstance(row, dict) else row[0]) or "").strip()
            if login and login not in out:
                out.append(login)
        return out
    except Exception as e:
        if log:
            log("warn", "handset login lookup failed: %s" % e, extension=ext, db=name)
        return []


def mailbox_accounts(extension, domain, logins=()):
    """Every address that could be carrying this mailbox's subscription: each
    handset login, and the bare extension for anything registered without a
    suffix. Order is stable and duplicates are dropped.

    Sending to an address nobody subscribed with costs nothing - the switch
    finds no subscription and does nothing - so this errs towards completeness.
    """
    out = []
    for name in list(logins or []) + [extension]:
        account = mailbox_account(name, domain)
        if account and account not in out:
            out.append(account)
    return out


SWEEP_SQL = (
    "SELECT vm_target_extension AS ext, COUNT(*) AS n FROM `%s`.call_history "
    "WHERE is_voicemail = 1 AND seen_at IS NULL "
    "AND vm_target_extension IS NOT NULL AND vm_target_extension <> '' "
    "GROUP BY vm_target_extension"
)


def sweep_counts(conn, db_name, log=None):
    """Every mailbox in one company that has unread messages, and how many.
    Returns None - never {} - when the query fails, because an empty result
    means "nobody has mail" and would put out every lamp in the company.

    One grouped query per company, rather than one per extension, is what
    makes checking everybody often enough to also turn lamps OFF affordable.
    """
    name = str(db_name or "").strip()
    if not name or not name.replace("_", "").isalnum():
        return None
    try:
        with conn.cursor() as cur:
            cur.execute(SWEEP_SQL % name)
            rows = cur.fetchall() or []
        out = {}
        for row in rows:
            ext = str((row["ext"] if isinstance(row, dict) else row[0]) or "").strip()
            n = int(row["n"] if isinstance(row, dict) else row[1])
            if ext:
                out[ext] = n
        return out
    except Exception as e:
        if log:
            log("warn", "could not sweep unread voicemail: %s" % e, db=name)
        return None


# A handset's login says which handset it is; the mailbox belongs to the person.
LOGIN_SUFFIX = re.compile(r'_(web|mobile|pstn|p\d{1,3})$')


def account_parts(account):
    """(extension, domain) from an address a phone subscribed with.
    "sip:1000_p1@example.com" is extension 1000. ("", "") when it is not an
    address we can make sense of, which the caller treats as nothing to do."""
    text = str(account or "").strip()
    if text.lower().startswith("sip:"):
        text = text[4:]
    elif text.lower().startswith("sips:"):
        text = text[5:]
    text = text.split(";", 1)[0].split(">", 1)[0]
    if "@" not in text:
        return "", ""
    user, _, domain = text.partition("@")
    return LOGIN_SUFFIX.sub("", user.strip()), domain.strip()


def query_account(event_text):
    """The mailbox a MESSAGE_QUERY event is asking about.

    FreeSWITCH raises this the moment a handset subscribes, which is the only
    chance to light a lamp on a phone that has just been switched on: the
    switch itself remembers no mailbox state, so a rebooted phone that is not
    answered here stays dark until the count happens to change. The header is
    URL-encoded - "sip%3A1000_p1%40example.com" - and means nothing until it
    is unquoted.
    """
    for line in str(event_text or "").splitlines():
        name, _, value = line.partition(":")
        if name.strip().lower() in ("message-account", "mwi-message-account"):
            return urllib.parse.unquote(value.strip())
    return ""
