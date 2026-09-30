"""Call waiting for the router: who is on a call right now, straight from the switch.

Lives beside dialplan_service.py on the switch box (/opt/fs-xml-api-1.2.5/).

The reference behaviour (10 Sep 2026): a person chooses what happens to a
second call while they are already on one - let it ring as a second call
("call waiting", the default and what every phone did here until now) or send
it somewhere (their voicemail unless they picked something else). A group has
a "call waiting for members" switch: off, members already on a call are left
out of that ring.

How "on a call" is decided
--------------------------
The event socket's `show channels as json` lists every live channel with a
`presence_id` of `<login>@<domain>` on BOTH directions (measured on the CDRs of
10 Sep 2026: a desk phone dialling out carries `2002_p1@<domain>`, and the leg
the switch rings carries `2004_p1@<domain>`). A person's logins are their
extension bare, `_web` (browser) and `_p<n>` (desk phones), all under the
company's own domain - so two tenants' "1000" never confuse each other. Only a
channel that is actually in a conversation counts (ACTIVE, HELD, UNHELD):
somebody whose phone is merely ringing is not "on a call".

Never raises past its edge: the socket being down, slow or unreadable means
"not busy", so the call rings exactly as it does today.
"""
import json
import re
import socket

ESL_HOST = "127.0.0.1"
ESL_PORT = 8021
ESL_PASSWORD = "ClueCon"
# The question is asked on the call path, once per call to a person with the
# rule on. A slow answer must not delay the ring: give up and ring.
ESL_TIMEOUT = 1.5

IN_CALL_STATES = ("ACTIVE", "HELD", "UNHELD")


def esl_api(command, host=ESL_HOST, port=ESL_PORT, password=ESL_PASSWORD, timeout=ESL_TIMEOUT):
    """Run one `api` command over the event socket and return its body as text.
    Raises on any failure; callers decide what a failure means for them."""
    sock = socket.create_connection((host, port), timeout=timeout)
    try:
        sock.settimeout(timeout)
        _read_block(sock)                                  # auth/request greeting
        sock.sendall(("auth %s\n\n" % password).encode())
        reply, _ = _read_block(sock)
        if "+OK" not in reply:
            raise RuntimeError("event socket refused the password")
        sock.sendall(("api %s\n\n" % command).encode())
        headers, body = _read_block(sock)
        return body
    finally:
        try:
            sock.close()
        except Exception:
            pass


def _read_block(sock):
    """One ESL message: headers up to the blank line, then exactly
    Content-Length bytes of body when there is one. Returns (headers, body)."""
    buf = b""
    while b"\n\n" not in buf:
        chunk = sock.recv(4096)
        if not chunk:
            raise RuntimeError("event socket closed")
        buf += chunk
    head, _, rest = buf.partition(b"\n\n")
    headers = head.decode(errors="replace")
    m = re.search(r"Content-Length:\s*(\d+)", headers)
    length = int(m.group(1)) if m else 0
    body = rest
    while len(body) < length:
        chunk = sock.recv(min(65536, length - len(body)))
        if not chunk:
            raise RuntimeError("event socket closed mid-body")
        body += chunk
    return headers, body[:length].decode(errors="replace")


def parse_channels(text):
    """The rows of `show channels as json`; [] for anything unreadable."""
    try:
        doc = json.loads(text or "")
    except Exception:
        return []
    rows = doc.get("rows") if isinstance(doc, dict) else None
    return [r for r in rows if isinstance(r, dict)] if isinstance(rows, list) else []


def login_extension(presence_id, domain):
    """'1000_web@d' -> '1000', '1000_p2@d' -> '1000', '1000@d' -> '1000';
    '' when the presence id is not one of this domain's people."""
    pid = str(presence_id or "").strip()
    if not pid or not domain:
        return ""
    user, sep, host = pid.partition("@")
    if not sep or host.lower() != str(domain).lower():
        return ""
    m = re.match(r"^(\d+)(?:_web|_p\d+)?$", user)
    return m.group(1) if m else ""


def in_call_extensions(rows, domain):
    """The extensions of this domain with at least one channel in a
    conversation, from the parsed rows."""
    busy = set()
    for row in rows:
        state = str(row.get("callstate") or "").upper()
        if state not in IN_CALL_STATES:
            continue
        ext = login_extension(row.get("presence_id"), domain)
        if ext:
            busy.add(ext)
    return busy


def on_call_extensions(extensions, domain, log=None, api=esl_api):
    """Which of these extensions are on a call right now. Empty set when the
    switch cannot be asked - the call then rings everybody, as today."""
    wanted = {str(e or "").strip() for e in (extensions or []) if str(e or "").strip()}
    if not wanted or not domain:
        return set()
    try:
        rows = parse_channels(api("show channels as json"))
    except Exception as e:
        if log:
            log("warn", "could not ask the switch who is on a call, ringing as usual: %s" % e)
        return set()
    return in_call_extensions(rows, domain) & wanted


def person_on_call(extension, domain, log=None, api=esl_api):
    """True when this person has a live conversation on any of their devices."""
    return bool(on_call_extensions([extension], domain, log=log, api=api))
