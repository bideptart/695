#!/usr/bin/env python3
"""
Recording control — on-demand call recording triggered from the softphone Record
button (DTMF does not survive this WebRTC setup, so the button calls this).

Isolated service on 127.0.0.1:9100; nginx proxies one path to it. A bug here
cannot affect any other service.

POST /api/internal/recording-control/toggle
  Authorization: Bearer <the user's login JWT>
  { "sip_call_id": "<JsSIP Call-ID>", "action": "start"|"stop"|"status"|"hangup" }

The service validates the browser session with default-api and requires the
authenticated company and person to own the matched FreeSWITCH channel.  The
hangup action is also used as a best-effort server cleanup when a browser SIP
dialog fails or the page is closed before JsSIP can deliver its BYE.

Channel discovery is batched to keep ownership checks fast. Mutating commands
run separately so their individual switch replies can be verified before the
service reports success or changes its tracking flags.
"""
import base64, hashlib, hmac, json, re, subprocess, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

ENV_PATH = "/var/www/prod/default-api/.env"
CONTAINER = "mcm-freeswitch"
SOUNDS = "/etc/freeswitch/sounds/mcm/"
RECDIR = "/opt/call-recordings/tmp/"
LISTEN = ("127.0.0.1", 9100)
AUTH_VERIFY_URL = "http://127.0.0.1:3000/api/socket-verify"
UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", re.I)


class SwitchUnavailable(RuntimeError):
    """FreeSWITCH did not return an authoritative result."""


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
        # default-api may rotate its signing secret during a release.  This
        # helper is long-lived under PM2, so read the authoritative value for
        # each control request instead of keeping a stale process-start copy.
        secret = read_env("JWT_SECRET")
        if not secret:
            return None
        h, p, sig = token.split(".")
        expected = hmac.new(secret.encode(), (h + "." + p).encode(), hashlib.sha256).digest()
        if not hmac.compare_digest(expected, b64url_decode(sig)):
            return None
        claims = json.loads(b64url_decode(p))
        exp = claims.get("exp")
        if exp and time.time() > float(exp):
            return None
        return claims
    except Exception:
        return None


def authenticated_user(token, client_ip=""):
    """Ask the main API to validate the *current* device session.

    Signature validation alone is insufficient: a token can have been logged
    out, removed by the concurrent-session limit, blocked by the company IP
    allowlist, or belong to a disabled person.  socket-api already uses this
    endpoint for the same reason.
    """
    headers = {
        "Authorization": "Bearer " + token,
        "Content-Type": "application/json",
    }
    if client_ip:
        headers["cf-connecting-ip"] = client_ip
        headers["x-forwarded-for"] = client_ip
    request = Request(AUTH_VERIFY_URL, data=b"{}", headers=headers, method="POST")
    try:
        with urlopen(request, timeout=8) as response:
            payload = json.loads(response.read() or b"{}")
    except (HTTPError, URLError, TimeoutError, ValueError, json.JSONDecodeError):
        return None

    try:
        user = payload["data"]["result"]["user"]
    except (KeyError, TypeError):
        return None
    return user if isinstance(user, dict) else None


def fs_x(cmd):
    """One fs_cli command (one docker exec)."""
    try:
        result = subprocess.run(
            ["docker", "exec", CONTAINER, "fs_cli", "-x", cmd],
            capture_output=True,
            text=True,
            timeout=15,
        )
    except Exception as error:
        raise SwitchUnavailable("FreeSWITCH command failed") from error
    if result.returncode != 0:
        raise SwitchUnavailable((result.stderr or "FreeSWITCH command failed").strip())
    return result.stdout or ""


def fs_script(script):
    """Several shell/fs_cli commands in ONE docker exec."""
    try:
        result = subprocess.run(
            ["docker", "exec", CONTAINER, "sh", "-c", script],
            capture_output=True,
            text=True,
            timeout=20,
        )
    except Exception as error:
        raise SwitchUnavailable("FreeSWITCH command batch failed") from error
    if result.returncode != 0:
        raise SwitchUnavailable((result.stderr or "FreeSWITCH command batch failed").strip())
    return result.stdout or ""


def _clean_var(value):
    value = str(value or "").strip()
    return "" if value in ("_undef_", "undefined", "null") else value


def _normal_extension(value):
    return re.sub(r"_(?:web|hw|p\d+)$", "", _clean_var(value), flags=re.I)


def find_call(sip_call_id, channel_uuids=None):
    """Return ownership metadata for the channel matching this SIP Call-ID.

    The variables are fetched in one container round-trip so ownership checks
    do not turn a button press into a sequence of slow shell calls.
    """
    raw = fs_x("show channels as json")
    if not raw.strip():
        raise SwitchUnavailable("FreeSWITCH returned no channel inventory")
    try:
        document = json.loads(raw)
        rows = document.get("rows", [])
        if not isinstance(rows, list):
            raise ValueError("rows is not a list")
    except Exception as error:
        raise SwitchUnavailable("FreeSWITCH returned an invalid channel inventory") from error
    uuids = [r.get("uuid") for r in rows if UUID_RE.match(str(r.get("uuid") or ""))]
    if not uuids:
        return None
    keys = (
        "sip_call_id",
        "company_uuid",
        "user_uuid",
        "agent_extension",
        "signal_bond",
        "bridge_uuid",
        "partner_uuid",
    )
    parts = []
    for u in uuids:
        command = ["printf '%s' '{u}'".format(u=u)]
        for key in keys:
            command.append("printf '|' ; fs_cli -x 'uuid_getvar {u} {key}' | tr -d '\\n'".format(u=u, key=key))
        command.append("printf '\\n'")
        parts.append(" ; ".join(command))
    out = fs_script(" ; ".join(parts))
    if not out.strip():
        raise SwitchUnavailable("FreeSWITCH returned no channel metadata")
    candidates = {
        str(value or "").strip().lower()
        for value in (channel_uuids or [])
        if UUID_RE.match(str(value or "").strip())
    }
    parsed = []
    for line in out.splitlines():
        bits = line.split("|")
        if len(bits) >= 1 + len(keys) and UUID_RE.match(bits[0].strip()):
            values = [_clean_var(value) for value in bits[1:1 + len(keys)]]
            parsed.append(dict({"uuid": bits[0].strip()}, **dict(zip(keys, values))))
    if not parsed and uuids:
        raise SwitchUnavailable("FreeSWITCH channel metadata was incomplete")
    # A modern client sends the exact switch UUIDs observed for its own call.
    # Treat those as authoritative. If they are already gone, do not fall back
    # to a Call-ID that may now identify a surviving merge/transfer participant.
    if candidates:
        for call in parsed:
            if call.get("uuid", "").lower() in candidates:
                return call
        return None
    for call in parsed:
        if call.get("sip_call_id") == sip_call_id:
            return call
    return None


def user_owns_call(user, call):
    """Fail closed across both tenant and person boundaries."""
    if not isinstance(user, dict) or not isinstance(call, dict):
        return False
    user_uuid = _clean_var(user.get("uuid") or user.get("user_uuid"))
    company_uuid = _clean_var(user.get("company_uuid"))
    extension = _normal_extension(user.get("extension"))
    call_company = _clean_var(call.get("company_uuid"))
    call_user = _clean_var(call.get("user_uuid"))
    if not user_uuid or not company_uuid or not call_company or company_uuid != call_company:
        return False
    if call_user:
        return call_user == user_uuid
    if not extension:
        return False
    # Only server-set agent ownership may be used as a fallback. Caller ID and
    # SIP From/To can reflect external or user-supplied values and are not an
    # authorization boundary.
    return extension == _normal_extension(call.get("agent_extension"))


def _command_ok(reply):
    return any(line.strip().startswith("+OK") for line in str(reply or "").splitlines())


def start_recording(uuid, company):
    path = RECDIR + uuid + ".wav"
    if company and not UUID_RE.match(company):
        return {"path": path, "company": "", "recording": False, "locked": False,
                "record_command_confirmed": False, "message": "invalid company identity"}
    if company:
        hook_reply = fs_x(
            'uuid_setvar {u} api_hangup_hook "lua upload_recording.lua {u} {c}"'.format(
                u=uuid,
                c=company,
            )
        )
        if not _command_ok(hook_reply):
            return {"path": path, "company": company, "recording": False, "locked": False,
                    "record_command_confirmed": False}

    record_reply = fs_x("uuid_record {u} start {p} both".format(u=uuid, p=path))
    if not _command_ok(record_reply):
        return {"path": path, "company": company, "recording": False, "locked": False,
                "record_command_confirmed": False, "switch_reply": _clean_var(record_reply)}

    follow_reply = fs_x("uuid_setvar {u} recording_follow_transfer true".format(u=uuid))
    demand_reply = fs_x("uuid_setvar {u} ondemand_recording true".format(u=uuid))
    flags_confirmed = _command_ok(follow_reply) and _command_ok(demand_reply)
    if not flags_confirmed:
        # Do not leave an untracked recording running when its state flags
        # cannot be persisted for subsequent status checks. Every rollback
        # step is checked; an unconfirmed stop is reported conservatively as
        # still recording so the UI never hides a possibly active recording.
        rollback_stop = fs_x("uuid_record {u} stop {p}".format(u=uuid, p=path))
        rollback_demand = fs_x("uuid_setvar {u} ondemand_recording false".format(u=uuid))
        rollback_follow = fs_x("uuid_setvar {u} recording_follow_transfer false".format(u=uuid))
        rollback_confirmed = all(_command_ok(reply) for reply in (
            rollback_stop,
            rollback_demand,
            rollback_follow,
        ))
        state = call_status(uuid)
        if not _command_ok(rollback_stop):
            state = {"recording": True, "locked": False}
        return dict({
            "path": path,
            "company": company,
            "record_command_confirmed": False,
            "rollback_confirmed": rollback_confirmed,
            "message": (
                "Recording state could not be saved and rollback was not confirmed."
                if not rollback_confirmed
                else "Recording state could not be saved; recording was rolled back."
            ),
        }, **state)

    # Announce only after the switch has accepted the recording command.
    fs_x("uuid_broadcast {u} {s}recording-on-demand-start.wav both".format(u=uuid, s=SOUNDS))
    state = call_status(uuid)
    return dict({"path": path, "company": company, "record_command_confirmed": True}, **state)


def stop_recording(uuid):
    path = RECDIR + uuid + ".wav"
    record_reply = fs_x("uuid_record {u} stop {p}".format(u=uuid, p=path))
    if not _command_ok(record_reply):
        state = call_status(uuid)
        return dict({"stopped": False, "record_command_confirmed": False,
                     "switch_reply": _clean_var(record_reply)}, **state)

    demand_reply = fs_x("uuid_setvar {u} ondemand_recording false".format(u=uuid))
    follow_reply = fs_x("uuid_setvar {u} recording_follow_transfer false".format(u=uuid))
    flags_confirmed = _command_ok(demand_reply) and _command_ok(follow_reply)
    if flags_confirmed:
        fs_x("uuid_broadcast {u} {s}recording-on-demand-stop.wav both".format(u=uuid, s=SOUNDS))
    state = call_status(uuid)
    return dict({"stopped": flags_confirmed and not state["recording"],
                 "record_command_confirmed": flags_confirmed}, **state)


def hangup_call(call):
    if isinstance(call, str):
        call = {"uuid": call}
    uuids = []
    for key in ("uuid", "signal_bond", "bridge_uuid", "partner_uuid"):
        value = _clean_var(call.get(key))
        if UUID_RE.match(value) and value not in uuids:
            uuids.append(value)
    if not uuids:
        raise SwitchUnavailable("No switch channel was available to hang up")

    replies = {}
    for channel_uuid in uuids:
        reply = fs_x("uuid_kill {u} NORMAL_CLEARING".format(u=channel_uuid))
        if not str(reply or "").strip():
            raise SwitchUnavailable("FreeSWITCH did not acknowledge hangup")
        replies[channel_uuid] = _clean_var(reply)

    still_live = []
    for channel_uuid in uuids:
        exists_reply = _clean_var(fs_x("uuid_exists {u}".format(u=channel_uuid))).lower()
        if exists_reply not in ("true", "false"):
            raise SwitchUnavailable("FreeSWITCH did not confirm channel absence")
        if exists_reply == "true":
            still_live.append(channel_uuid)
    return {"ended": not still_live, "switch_replies": replies, "still_live": still_live}


def call_status(uuid):
    """Whether this live call is recording, and whether it is locked (automatic).
    recording_follow_transfer is set whenever recording is on (automatic or
    on-demand); ondemand_recording is set only by an agent's on-demand toggle. So
    recording-on with no on-demand flag means automatic -> locked."""
    out = fs_script(
        "printf 'RFT='; fs_cli -x 'uuid_getvar {u} recording_follow_transfer'; "
        "printf 'OD='; fs_cli -x 'uuid_getvar {u} ondemand_recording'".format(u=uuid)
    )
    rft = od = ""
    for line in out.splitlines():
        line = line.strip()
        if line.startswith("RFT="):
            rft = line[4:].strip()
        elif line.startswith("OD="):
            od = line[3:].strip()
    def flag_value(name, value):
        normalized = str(value or "").strip().lower()
        if normalized == "true":
            return True
        if normalized in ("false", "_undef_", "undefined", "null"):
            return False
        raise SwitchUnavailable("FreeSWITCH returned invalid %s state" % name)

    follow_transfer = flag_value("recording", rft)
    on_demand = flag_value("on-demand recording", od)
    recording = follow_transfer or on_demand
    locked = follow_transfer and not on_demand
    return {"recording": recording, "locked": locked}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _send(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _audit(self, action, user, call, result):
        print(json.dumps({
            "kind": "recording-control",
            "action": action,
            "person_uuid": _clean_var(user.get("uuid") or user.get("user_uuid")),
            "company_uuid": _clean_var(user.get("company_uuid")),
            "channel_uuid": _clean_var(call.get("uuid")) if call else "",
            "success": bool(result.get("success")),
            "recording": result.get("recording"),
            "locked": result.get("locked"),
            "ended": result.get("ended"),
            "at": int(time.time()),
        }, separators=(",", ":")), flush=True)

    def do_POST(self):
        if self.path.rstrip("/") != "/api/internal/recording-control/toggle":
            return self._send(404, {"success": False, "message": "not found"})
        auth = self.headers.get("Authorization", "")
        token = auth[7:].strip() if auth.lower().startswith("bearer ") else ""
        if not token or verify_jwt(token) is None:
            return self._send(401, {"success": False, "message": "unauthorized"})
        forwarded = self.headers.get("cf-connecting-ip", "") or self.headers.get("x-forwarded-for", "")
        client_ip = str(forwarded).split(",", 1)[0].strip()
        user = authenticated_user(token, client_ip)
        if not user:
            return self._send(401, {"success": False, "message": "session is no longer authorized"})
        try:
            length = int(self.headers.get("Content-Length", 0))
            data = json.loads(self.rfile.read(length) or b"{}")
        except Exception:
            return self._send(400, {"success": False, "message": "bad json"})
        sip_call_id = str(data.get("sip_call_id") or "").strip()
        channel_uuids = data.get("channel_uuids")
        if not isinstance(channel_uuids, list):
            channel_uuids = []
        action = str(data.get("action") or "").strip().lower()
        if not sip_call_id or action not in ("start", "stop", "status", "hangup"):
            return self._send(400, {"success": False, "message": "sip_call_id and action(start|stop|status|hangup) required"})
        try:
            call = find_call(sip_call_id, channel_uuids)
        except SwitchUnavailable as error:
            return self._send(502, {"success": False, "message": str(error)})
        if not call:
            if action == "hangup":
                return self._send(200, {"success": True, "ended": True})
            return self._send(404, {"success": False, "message": "no live call for that id"})
        if not user_owns_call(user, call):
            return self._send(403, {"success": False, "message": "this call is not owned by the signed-in person"})
        uuid = call["uuid"]
        company = call["company_uuid"]
        try:
            if action == "status":
                return self._send(200, dict({"success": True}, **call_status(uuid)))
            if action == "hangup":
                result = hangup_call(call)
                response = dict({"success": result["ended"], "action": action}, **result)
                self._audit(action, user, call, response)
                return self._send(200 if result["ended"] else 502, response)
            current = call_status(uuid)
        except SwitchUnavailable as error:
            return self._send(502, {"success": False, "message": str(error)})
        if current["locked"]:
            response = {
                "success": False,
                "recording": current["recording"],
                "locked": True,
                "message": "Recording is controlled by company policy for this call.",
            }
            self._audit(action, user, call, response)
            return self._send(423, response)
        if action == "start" and current["recording"]:
            response = {"success": True, "action": action, "recording": True, "locked": False}
            self._audit(action, user, call, response)
            return self._send(200, response)
        if action == "stop" and not current["recording"]:
            response = {"success": True, "action": action, "recording": False, "locked": False}
            self._audit(action, user, call, response)
            return self._send(200, response)
        try:
            result = start_recording(uuid, company) if action == "start" else stop_recording(uuid)
        except SwitchUnavailable as error:
            return self._send(502, {"success": False, "message": str(error)})
        expected = action == "start"
        confirmed = (
            result.get("record_command_confirmed") is True
            and result.get("recording") is expected
        )
        if not confirmed:
            response = {
                "success": False,
                "action": action,
                "recording": bool(result.get("recording")),
                "locked": bool(result.get("locked")),
                "message": result.get("message") or "The switch did not confirm the recording change.",
            }
            self._audit(action, user, call, response)
            return self._send(502, response)
        response = {
            "success": True,
            "action": action,
            "recording": expected,
            "locked": False,
        }
        self._audit(action, user, call, response)
        return self._send(200, response)


if __name__ == "__main__":
    if not JWT_SECRET:
        raise SystemExit("JWT_SECRET not found in %s" % ENV_PATH)
    ThreadingHTTPServer(LISTEN, Handler).serve_forever()
