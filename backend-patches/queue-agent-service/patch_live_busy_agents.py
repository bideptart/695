"""Stop the queue ringing agents who are already on a call.

THE BUG. With "Ring All", every agent rings. One answers; a second caller
arrives moments later and the agent who is mid-conversation is rung again.

WHY IT HAPPENS. The service already refuses to ring anyone whose status says
they are on a call - duty_state() returns ON_A_CALL and is_ringable() drops
them. Nothing ever sets that status. The switch's Lua fires a `call-start`
event, esl-manager has a setAgentOnCall() to record it, and the one place that
would mark an agent on-call when the bridge succeeds is commented out
(CallController.ts, "Update agent status when bridge succeeds"). Confirmed on
the live box: zero `call-start` actions reached this service in seven days, no
agent has ever carried an on-call status, and last_bridge_start is 0 for every
agent but one.

WHY THIS FIXES IT HERE RATHER THAN THERE. Re-enabling that commented block
alone would swap one bug for a worse one. Marking an agent on-call sets BOTH
status and state, but the release path on call-end resets only state - so the
status would stay "On Queue Call" for ever and the agent would never be rung
again. Ringing a busy agent is annoying; silently removing agents from their
queue after one call each is an outage.

So availability is answered from the switch instead: an agent on a call has a
live channel. That is ground truth, and it is self-healing - the channel
disappears when the call ends, so nobody can get stuck "busy". It needs no
event to arrive on time and no flag to be cleared correctly.

FAILING OPEN IS DELIBERATE. If FreeSWITCH cannot be reached, the check is
skipped and behaviour is exactly what it is today. The alternative - treating
an unknown answer as "everyone is busy" - would take every queue off the air
the moment this lookup broke.
"""

import io
import sys

TARGET_DEFAULT = "/opt/queue-agent-service/queue_agent_service.py"

ANCHOR = '''def duty_state(row, now, wrap_default=0):'''

HELPERS = '''# ---------------------------------------------------------------------------
# Who is on a call, according to the switch itself
# ---------------------------------------------------------------------------
#
# The status field that was supposed to answer this is never written (see the
# patch header). A live channel is the fact underneath it, so it is read
# directly and cached for a moment, because the switch asks this question
# every couple of seconds per waiting caller.

FS_ESL_HOST = os.environ.get("FS_ESL_HOST", "127.0.0.1")
FS_ESL_PORT = int(os.environ.get("FS_ESL_PORT", "8021") or 8021)
FS_ESL_PASSWORD = os.environ.get("FS_ESL_PASSWORD", "")
FS_ESL_CONTAINER = os.environ.get("FS_ESL_CONTAINER", "mcm-freeswitch")
# Short: two callers arriving a second apart must not share a stale answer.
BUSY_CACHE_SECONDS = float(os.environ.get("FS_BUSY_CACHE_SECONDS", "2") or 2)
# The caller is on hold while this runs, so it gives up quickly.
FS_ESL_TIMEOUT = float(os.environ.get("FS_ESL_TIMEOUT", "2") or 2)

_busy_lock = threading.Lock()
_busy_cache = {"at": 0.0, "names": None}
_esl_password_cache = {"value": None}


def _esl_password():
    """The socket password. From the environment when set; otherwise read once
    from the switch's own config, so this works on a box where nobody has
    copied the secret into a second place."""
    if FS_ESL_PASSWORD:
        return FS_ESL_PASSWORD
    if _esl_password_cache["value"] is not None:
        return _esl_password_cache["value"]

    value = ""
    try:
        out = subprocess.run(
            ["docker", "exec", FS_ESL_CONTAINER, "cat",
             "/etc/freeswitch/autoload_configs/event_socket.conf.xml"],
            capture_output=True, text=True, timeout=10,
        ).stdout
        for line in out.splitlines():
            if 'name="password"' in line and 'value="' in line:
                value = line.split('value="', 1)[1].split('"', 1)[0]
                break
    except Exception as e:
        log("warn", "could not read the switch socket password", error=str(e))

    _esl_password_cache["value"] = value
    return value


def _esl_api(command):
    """One api command over the event socket. Returns the body, or "" on any
    problem - callers treat "" as "the switch did not answer"."""
    password = _esl_password()
    if not password:
        return ""

    sock = None
    try:
        sock = socket.create_connection((FS_ESL_HOST, FS_ESL_PORT), timeout=FS_ESL_TIMEOUT)
        sock.settimeout(FS_ESL_TIMEOUT)
        buf = b""

        while b"auth/request" not in buf:
            chunk = sock.recv(4096)
            if not chunk:
                return ""
            buf += chunk

        sock.sendall(("auth %s\\n\\n" % password).encode())
        buf = b""
        while b"\\n\\n" not in buf:
            chunk = sock.recv(4096)
            if not chunk:
                return ""
            buf += chunk

        sock.sendall(("api %s\\n\\n" % command).encode())
        buf = b""
        while b"\\n\\n" not in buf:
            chunk = sock.recv(4096)
            if not chunk:
                return ""
            buf += chunk

        head, _, rest = buf.partition(b"\\n\\n")
        length = 0
        for line in head.decode("utf-8", "replace").splitlines():
            if line.lower().startswith("content-length:"):
                try:
                    length = int(line.split(":", 1)[1].strip())
                except ValueError:
                    length = 0
        body = rest
        while len(body) < length:
            chunk = sock.recv(4096)
            if not chunk:
                break
            body += chunk
        return body[:length].decode("utf-8", "replace")
    except Exception as e:
        log("warn", "the switch did not answer a channel query", error=str(e))
        return ""
    finally:
        if sock is not None:
            try:
                sock.close()
            except Exception:
                pass


def _endpoint_keys(value):
    """Every "extension@domain" this text could refer to, normalised.

    A channel names the same person several ways - sofia/internal/1000_web@d,
    a presence id of 1000@d, a destination of 1000. Each is reduced to
    extension@domain with the device suffix stripped, so it can be compared
    with an agent's name.
    """
    text = str(value or "").strip().lower()
    if not text or "@" not in text:
        return set()
    # Drop any "sofia/internal/" style prefix before the user part.
    if "/" in text:
        text = text.rsplit("/", 1)[-1]
    user, _, domain = text.partition("@")
    # Trailing ";parameters" or a port on the domain are not part of identity.
    domain = domain.split(";", 1)[0].split(":", 1)[0].strip()
    user = user.split(";", 1)[0].strip()
    if not user or not domain:
        return set()
    plain = strip_device_suffix(user)
    return {"%s@%s" % (plain, domain), "%s@%s" % (user, domain)}


def busy_agent_names(now=None):
    """Names of agents the switch currently shows on a call.

    Returns None when the switch could not be asked, which callers treat as
    "no opinion" and carry on - see the note about failing open.
    """
    started = time.time()
    with _busy_lock:
        if _busy_cache["names"] is not None and (started - _busy_cache["at"]) < BUSY_CACHE_SECONDS:
            return _busy_cache["names"]

    raw = _esl_api("show channels as json")
    if not raw:
        with _busy_lock:
            _busy_cache["at"] = started
            _busy_cache["names"] = None
        return None

    names = set()
    try:
        data = json.loads(raw)
        for chan in (data.get("rows") or []):
            for field in ("name", "presence_id", "cid_num", "dest", "callee_num"):
                names |= _endpoint_keys(chan.get(field))
    except Exception:
        # "0 total." and similar non-JSON replies mean no channels, which is a
        # real answer: nobody is busy.
        if "total" not in raw.lower():
            with _busy_lock:
                _busy_cache["at"] = started
                _busy_cache["names"] = None
            return None

    with _busy_lock:
        _busy_cache["at"] = started
        _busy_cache["names"] = names
    return names


def agent_on_live_call(row):
    """True only when the switch positively shows this agent on a channel."""
    busy = busy_agent_names()
    if not busy:
        return False
    for value in (row.get("name"), row.get("contact")):
        if _endpoint_keys(value) & busy:
            return True
    return False


'''

OLD_BLOCK = '''    if status in ON_CALL_STATUSES or state in ON_CALL_STATES:
        return ON_A_CALL
'''

NEW_BLOCK = '''    if status in ON_CALL_STATUSES or state in ON_CALL_STATES:
        return ON_A_CALL
    # The switch's own view, which is the one that is actually maintained.
    # Placed here so it reaches every ring strategy at once: each of them ends
    # up asking is_ringable(), and is_ringable() asks this.
    if agent_on_live_call(row):
        return ON_A_CALL
'''


def main():
    target = sys.argv[1] if len(sys.argv) > 1 else TARGET_DEFAULT
    text = io.open(target, encoding="utf-8").read()

    if "agent_on_live_call" in text:
        raise SystemExit("already applied - agent_on_live_call is present")

    for module in ("import socket", "import threading", "import json",
                   "import os", "import time"):
        if module not in text:
            raise SystemExit("expected %r near the top of the file" % module)

    # Only used to read the switch's socket password when it is not in the
    # environment, so it is added rather than assumed.
    if "\nimport subprocess\n" not in text:
        if text.count("\nimport socket\n") != 1:
            raise SystemExit("could not place the subprocess import safely")
        text = text.replace("\nimport socket\n", "\nimport socket\nimport subprocess\n", 1)

    if text.count(ANCHOR) != 1:
        raise SystemExit("duty_state anchor matched %d times, expected 1" % text.count(ANCHOR))
    if text.count(OLD_BLOCK) != 1:
        raise SystemExit("on-call block matched %d times, expected 1" % text.count(OLD_BLOCK))

    text = text.replace(ANCHOR, HELPERS + ANCHOR)
    text = text.replace(OLD_BLOCK, NEW_BLOCK)

    io.open(target, "w", encoding="utf-8").write(text)
    print("patched %s" % target)


if __name__ == "__main__":
    main()
