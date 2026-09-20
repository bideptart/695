#!/usr/bin/env python3
"""A server-side role check on listen / whisper / barge / take-over / hang-up.

THE FINDING THIS CLOSES
-----------------------
Listening to, whispering into, barging into, taking over or hanging up a
colleague's live call has NO server-side role check anywhere on the path. It is
not an HTTP route, which is why every route-by-route audit missed it:

    browser --socket.io "call-monitor"--> socket-api
            --NATS "callcenter.monitor"--> esl-manager --> FreeSWITCH

Measured on 104.194.8.181 (hostname `reliablesite`) on 20 September 2026 in
`/var/www/prod/socket-api/dist/src/index.js` (mtime 2026-09-15 11:41:53; pm2
id 9, up 5 days, so the process is newer than the file and this is what it
loaded). Counted with `grep -o | wc -l`:

    SUPERVISOR 0   ADMIN 0   MANAGER 0   AGENT 0
    permission 0   RequirePermission 0
    ensureVerifiedUser 4   call-monitor 3   supervisor_extension 5
    callcenter.monitor 2                      <- positive controls
    zzqqnotathing 0                           <- negative control

The zeroes are real: the same search finds four controls in the same file.

What IS already checked, and is not the finding: the tenant. socket-api takes
the domain and the supervisor's extension from the verified token and never
from the browser, and esl-manager proves the target channel's X-Domain matches
before it acts. So this is within a company, not across companies. That is the
difference between a serious internal exposure and an emergency, and it is
stated rather than blurred.

And the permission tree GRANTS it: all four PREDEFINED `roles` rows carry
`action: { barge, hangup, listen, wishper }` over `ALL_CALLS`, byte-identical
across ADMIN, AGENT, MANAGER and SUB-ADMIN. An agent is granted barge and
hang-up by the data as well as by the absent check.

HOW THIS CONNECTS WITHOUT A SECOND AUTH SYSTEM
----------------------------------------------
socket-api cannot reach MySQL and has no role tree. It does not need one: it
already asks default-api who the caller is.

    SocketController.ensureVerifiedUser  --POST--> default-api "socket-verify"
    AuthController.verifySocketToken     returns req.auth verbatim
    socket.user = result.user

So the whole connection is: default-api attaches the caller's RESOLVED system
role and queue reach to that same reply, and socket-api refuses on what it was
handed. No new endpoint, no new secret, no second decision engine, and the
decision is still made where the tree is.

This script patches BOTH halves and they must be applied together. Applying
only the socket half with a default-api that does not send `monitor` would
refuse everybody, because this decision deliberately fails CLOSED.

WHY FAIL CLOSED HERE AND OPEN IN THE WORKDAY GUARD
--------------------------------------------------
Deliberate, and the opposite of `WorkdayPermissionGuard`, which falls back to
the role string when a tree lookup fails. That guard is right to: a database
hiccup must not lock a whole company out of their own shift buttons. Losing
the ability to barge for a few minutes costs nobody anything. Letting an agent
barge into a colleague's call because a lookup failed is the whole finding.

WHAT IS STILL OPEN AFTER THIS
-----------------------------
This refuses an AGENT outright. It does NOT stop a supervisor of one contact
centre listening to a call in another, because socket-api is not told which
queue the target channel is in. Closing that needs esl-manager to return the
queue on `callcenter.monitor` — switch-side work, in the VoIP lane.

NOT PROVED BEHAVIOURALLY, AND MUST NOT BE MARKED CONFIRMED
----------------------------------------------------------
Firing this joins a real call on a real handset. The work order forbids it and
is right to. What is owed before anyone writes CONFIRMED:

    ATTACK   an AGENT's real token emits call-monitor against a colleague's
             live call -> expect a refusal.
    CONTROL  a SUPERVISOR of that contact centre emits the same event against
             the same call -> expect it to connect.

Without the control, a refusal only proves the event stopped working.

USAGE
    python3 patch_socket_monitor_authz.py           # check, the default
    python3 patch_socket_monitor_authz.py --apply   # write, with backups
"""

import argparse
import datetime
import hashlib
import os
import shutil
import subprocess
import sys
import tempfile

SOCKET_BUNDLE = "/var/www/prod/socket-api/dist/src/index.js"
DEFAULT_API = "/var/www/prod/default-api/dist"
AUTH_CONTROLLER = os.path.join(DEFAULT_API, "controllers", "AuthController.js")

MARKER = "MCM_MONITOR_AUTHZ_V1"

# --------------------------------------------------------------------------
# The socket-api half.
#
# The bundle is webpack `eval()` strings, so the insertion is made inside the
# existing call-monitor handler by anchoring on a string that is already there
# and unique. Anchoring on anything vaguer would be guessing.
# --------------------------------------------------------------------------
SOCKET_ANCHOR = r'data.type = \"call-monitor\";\n            delete data.endpoint_override;'

SOCKET_INSERT = r"""data.type = \"call-monitor\";\n            delete data.endpoint_override;\n            /* MCM_MONITOR_AUTHZ_V1: a server-side role check. Until this, listen,\n               whisper, barge, take-over and hang-up had none anywhere on the path.\n               The block is minted by default-api on socket-verify and carries the\n               caller's RESOLVED system role - a custom role reads as its parent,\n               and the free-text users.role column is never trusted on its own.\n               Fails CLOSED: an unreadable block refuses, because the cost of\n               refusing a barge for a minute is nothing and the cost of allowing\n               one wrongly is the finding. */\n            const mcmMonitorAuthz = (user && user.monitor) || null;\n            const mcmRole = String((mcmMonitorAuthz && mcmMonitorAuthz.system_role) || \"\").trim().toUpperCase().replace(/_/g, \"-\");\n            const mcmMode = String(data.code || data.mode || data.action || \"listen\").trim().toLowerCase();\n            const mcmMayMonitor = [\"ADMIN\", \"SUPER-ADMIN\", \"MANAGER\", \"CONTACT-CENTER-ADMIN\", \"SUPERVISOR\"].indexOf(mcmRole) !== -1;\n            if (!mcmMonitorAuthz || !mcmMayMonitor) {\n                console.log(JSON.stringify({ kind: \"monitor-refused\", reason: mcmMonitorAuthz ? \"role-may-not\" : \"not-verified\", role: mcmRole, mode: mcmMode, domain: trustedDomain, requested_by: data.requested_by, target_call_uuid: data.call_uuid || data.uuid || \"\", at: new Date().toISOString() }));\n                if (typeof callback === \"function\") callback({ status: mcmMonitorAuthz ? 403 : 401, ok: false, error: mcmMonitorAuthz ? (mcmMode === \"listen\" ? \"Listening to a colleague's call is for supervisors and administrators.\" : \"Joining or ending a colleague's call is for supervisors and administrators.\") : \"Sign in again to monitor calls.\" });\n                return;\n            }\n            /* The queue half is NOT closed here: socket-api is not told which\n               contact centre the target channel is in. When esl-manager starts\n               returning it, this is where it is checked. Honoured already if it\n               ever arrives on the request, so the narrowing lands with one edit. */\n            const mcmReach = mcmMonitorAuthz.queue_uuids;\n            const mcmTargetQueue = String(data.queue_uuid || data.target_queue_uuid || \"\").trim();\n            if (Array.isArray(mcmReach) && mcmTargetQueue && mcmReach.indexOf(mcmTargetQueue) === -1) {\n                console.log(JSON.stringify({ kind: \"monitor-refused\", reason: \"not-attached-to-queue\", role: mcmRole, mode: mcmMode, domain: trustedDomain, requested_by: data.requested_by, target_queue_uuid: mcmTargetQueue, at: new Date().toISOString() }));\n                if (typeof callback === \"function\") callback({ status: 403, ok: false, error: \"That contact centre is not one of yours.\" });\n                return;\n            }"""

# --------------------------------------------------------------------------
# The default-api half: put the decision material on socket-verify's reply.
# --------------------------------------------------------------------------
AUTH_ANCHOR = """                return _super.sendSuccess.call(this, response, "Success", {
                    message: "User.",
                    user: user,
                });"""

AUTH_INSERT = """                /* MCM_MONITOR_AUTHZ_V1: socket-api has no role tree and no MySQL.
                   Hand it the decision material on the reply it already makes,
                   rather than building a second authorisation path.

                   `system_role` is the RESOLVED role, so a custom role reads as
                   its parent and the free-text users.role column is never
                   trusted on its own. `queue_uuids` is the caller's contact-centre
                   reach: null means every queue in their own company. */
                let mcmSystemRole = null;
                let mcmQueueUuids = [];
                try {
                    const mcmContext = yield PermissionTreeService_1.default.contextForCaller(user);
                    mcmSystemRole = mcmContext.systemRole;
                    if (!mcmSystemRole && mcmContext.customRoleUuid) mcmSystemRole = "AGENT";
                }
                catch (mcmError) {
                    /* A tree lookup that fails leaves system_role null, and a null
                       role refuses. Fail closed: see the header of
                       patch_socket_monitor_authz.py for why this one is not the
                       workday guard's fail-open. */
                    console.warn("socket-verify: role not resolved, monitoring will refuse:", (mcmError && mcmError.message) || mcmError);
                }
                const mcmRoleKey = String(mcmSystemRole || "").trim().toUpperCase().replace(/_/g, "-");
                if (mcmRoleKey === "ADMIN" || mcmRoleKey === "SUPER-ADMIN" || mcmRoleKey === "MANAGER") {
                    mcmQueueUuids = null;
                }
                else {
                    try {
                        const mcmSettings = typeof user.settings === "string" ? JSON.parse(user.settings) : user.settings;
                        const mcmScope = mcmSettings && mcmSettings.admin_scope;
                        if (mcmScope && String(mcmScope.level || "").toLowerCase() === "queue" && Array.isArray(mcmScope.queue_uuids)) {
                            mcmQueueUuids = mcmScope.queue_uuids.map((u) => String(u || "").trim()).filter(Boolean);
                        }
                    }
                    catch (mcmError) {
                        mcmQueueUuids = [];
                    }
                }
                return _super.sendSuccess.call(this, response, "Success", {
                    message: "User.",
                    user: Object.assign({}, user, {
                        monitor: {
                            system_role: mcmSystemRole,
                            queue_uuids: mcmQueueUuids,
                            domain: user && user.domain,
                        },
                    }),
                });"""


def say(message: str) -> None:
    print(message, flush=True)


def md5(path: str) -> str:
    with open(path, "rb") as handle:
        return hashlib.md5(handle.read()).hexdigest()


def node_check(source: str) -> tuple:
    """The temp file MUST end in `.js`; node --check refuses to parse otherwise
    and it reads as a syntax failure if you let it."""
    handle = tempfile.NamedTemporaryFile("w", suffix=".js", delete=False)
    try:
        handle.write(source)
        handle.close()
        result = subprocess.run(["node", "--check", handle.name],
                                capture_output=True, text=True)
        return result.returncode == 0, (result.stderr or "").strip()
    finally:
        os.unlink(handle.name)


def backup(path: str) -> str:
    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    target = "{0}.bak-monitorauthz-{1}".format(path, stamp)
    shutil.copy2(path, target)
    return target


def patch_one(path: str, anchor: str, replacement: str, apply: bool) -> bool:
    if not os.path.exists(path):
        say("  MISSING: {0} — nothing done".format(path))
        return False

    with open(path, "r", encoding="utf-8") as handle_in:
        original = handle_in.read()

    if MARKER in original:
        say("  ALREADY APPLIED: {0} (md5 {1})".format(path, md5(path)))
        return False

    count = original.count(anchor)
    if count == 0:
        say("  ANCHOR NOT FOUND in {0}.".format(os.path.basename(path)))
        say("    Treat this as a FAILURE, not a pass. The file has moved on and")
        say("    the patch must be re-derived against what is actually there.")
        return False
    if count > 1:
        say("  ANCHOR IS AMBIGUOUS in {0} ({1} matches). Refusing to guess.".format(
            os.path.basename(path), count))
        return False
    say("  anchor found exactly once")

    patched = original.replace(anchor, replacement, 1)

    good, error = node_check(patched)
    if not good:
        say("  REFUSED: the patched file does not parse. Nothing written.")
        say("    node --check said: {0}".format(error))
        return False
    say("  parses clean (node --check)")

    if not apply:
        say("  CHECK ONLY: would change {0}. Pass --apply to write it.".format(path))
        return False

    saved = backup(path)
    say("  backup: {0}".format(saved))
    with open(path, "w", encoding="utf-8") as handle_out:
        handle_out.write(patched)
    say("  WRITTEN: {0} (md5 {1})".format(path, md5(path)))
    return True


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true",
                        help="write the changes. Without it, nothing is written.")
    args = parser.parse_args()

    say("=" * 70)
    say("Live-call monitoring authorisation — {0}".format(
        "APPLY" if args.apply else "CHECK (default; nothing will be written)"))
    say("Host: {0}".format(os.uname().nodename))
    say("=" * 70)
    say("")
    say("BOTH halves must land together. The socket half fails CLOSED, so")
    say("applying it against a default-api that does not send `monitor` would")
    say("refuse everybody.")

    say("")
    say("1. default-api — put the decision material on socket-verify's reply")
    a = patch_one(AUTH_CONTROLLER, AUTH_ANCHOR, AUTH_INSERT, args.apply)

    say("")
    say("2. socket-api — refuse on what it was handed")
    b = patch_one(SOCKET_BUNDLE, SOCKET_ANCHOR, SOCKET_INSERT, args.apply)

    say("")
    say("STILL OPEN after this, and not to be reported as closed:")
    say("  A supervisor of one contact centre can still monitor a call in")
    say("  another, because socket-api is not told which queue the target")
    say("  channel is in. esl-manager must return it on callcenter.monitor.")
    say("")
    say("NOT PROVED BEHAVIOURALLY. Firing it joins a real call on a real")
    say("handset. Owed before anyone writes CONFIRMED:")
    say("  ATTACK   an AGENT's token emits call-monitor  -> expect a refusal")
    say("  CONTROL  a SUPERVISOR's emits the same        -> expect it to work")
    say("  Without the control a 403 only proves the event stopped working.")

    if args.apply and (a or b):
        say("")
        say("A patched file on disk is NOT a patched file in the running process.")
        say("socket-api and default-api must both be restarted, and a restart is")
        say("a DEPLOY, which needs the owner's explicit approval. Nothing was")
        say("restarted, and restarting only one of the two refuses everybody.")
    elif not args.apply:
        say("")
        say("Nothing was written.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
