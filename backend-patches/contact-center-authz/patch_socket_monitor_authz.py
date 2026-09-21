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

WHAT THIS HALF DECIDES, AND WHAT IT DOES NOT (corrected 20 September 2026)
--------------------------------------------------------------------------
It refuses an AGENT outright, which closes the finding lane L reported, and it
CARRIES the caller's contact-centre reach to the one participant that can
resolve the target's queue.

It does not decide the queue itself, and V1's attempt to was inert: it checked
`data.queue_uuid || data.target_queue_uuid` and nothing ever set either. The
audit was right to call S-3 partial on exactly that. socket-api is handed a call
uuid or an agent extension by the browser and has no view of the switch, so any
queue id it could see would be one the browser chose, which is not
authorization. It now DELETES any queue the browser did send, so a caller
cannot talk past the resolver by naming one of their own.

The queue decision is made in esl-manager, off the live channel, beside the
tenant proof it already does. See patch_esl_monitor_queue.py, which is the
third half and lands with these two.

  1. default-api   mints `monitor` on socket-verify   ]  this script
  2. socket-api    forwards it as `monitor_scope`     ]
  3. esl-manager   resolves cc_queue_id and refuses   ]  the other script

Applying 3 without 1 and 2 refuses everybody, because a missing `monitor_scope`
fails closed. Applying 1 and 2 without 3 leaves the queue half open, which is
where lane R stopped.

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

SOCKET_INSERT = r"""data.type = \"call-monitor\";\n            delete data.endpoint_override;\n            /* MCM_MONITOR_AUTHZ_V1: a server-side role check. Until this, listen,\n               whisper, barge, take-over and hang-up had none anywhere on the path.\n               The block is minted by default-api on socket-verify and carries the\n               caller's RESOLVED system role - a custom role reads as its parent,\n               and the free-text users.role column is never trusted on its own.\n               Fails CLOSED: an unreadable block refuses, because the cost of\n               refusing a barge for a minute is nothing and the cost of allowing\n               one wrongly is the finding. */\n            const mcmMonitorAuthz = (user && user.monitor) || null;\n            const mcmRole = String((mcmMonitorAuthz && mcmMonitorAuthz.system_role) || \"\").trim().toUpperCase().replace(/_/g, \"-\");\n            const mcmMode = String(data.code || data.mode || data.action || \"listen\").trim().toLowerCase();\n            const mcmMayMonitor = [\"ADMIN\", \"SUPER-ADMIN\", \"MANAGER\", \"CONTACT-CENTER-ADMIN\", \"SUPERVISOR\"].indexOf(mcmRole) !== -1;\n            if (!mcmMonitorAuthz || !mcmMayMonitor) {\n                console.log(JSON.stringify({ kind: \"monitor-refused\", reason: mcmMonitorAuthz ? \"role-may-not\" : \"not-verified\", role: mcmRole, mode: mcmMode, domain: trustedDomain, requested_by: data.requested_by, target_call_uuid: data.call_uuid || data.uuid || \"\", at: new Date().toISOString() }));\n                if (typeof callback === \"function\") callback({ status: mcmMonitorAuthz ? 403 : 401, ok: false, error: mcmMonitorAuthz ? (mcmMode === \"listen\" ? \"Listening to a colleague's call is for supervisors and administrators.\" : \"Joining or ending a colleague's call is for supervisors and administrators.\") : \"Sign in again to monitor calls.\" });\n                return;\n            }\n            /* THE QUEUE HALF, corrected 20 September 2026.\n\n               V1 checked `data.queue_uuid || data.target_queue_uuid` and\n               nothing ever set either, so the check was inert and the audit\n               was right to call S-3 partial. socket-api cannot resolve the\n               queue: the browser hands it a call uuid or an extension and it\n               has no view of the switch. Trusting a queue id the browser sent\n               would not be authorization.\n\n               So socket-api's job here is to CARRY the reach, not to decide on\n               it. esl-manager reads the target channel's cc_queue_id and\n               intersects the two, beside the tenant proof it already does.\n               See patch_esl_monitor_queue.py.\n\n               This block is minted by default-api and never touched by the\n               browser - the same trust chain `domain` already uses. Any\n               queue_uuid the browser did send is DELETED, so a caller cannot\n               talk past the resolver by naming a queue of their own. */\n            delete data.queue_uuid;\n            delete data.target_queue_uuid;\n            data.monitor_scope = { system_role: mcmRole, queue_uuids: mcmMonitorAuthz.queue_uuids };"""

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
                else if (mcmRoleKey === "SUPERVISOR") {
                    /* CORRECTED 20 September 2026. A SUPERVISOR's reach is
                       DERIVED from queue membership, never written by hand -
                       the same rule adminScope already applies to a
                       supervisor's group scope. V1 read `settings.admin_scope`
                       for every non-admin role, and admin_scope is set on 0 of
                       4,166 users (positive control settings.recording 4,165),
                       so every supervisor would have been minted an EMPTY reach
                       and esl-manager would have refused the legitimate
                       supervisor exactly as readily as the attacker: a refusal
                       on the attack AND on the control, which reads as a
                       working guard.

                       Query shape from helpers/CommonHelper.js around line
                       2087, which already asks this when a person is removed,
                       and which handles BOTH stored shapes - `members` and
                       `manager` as objects carrying user_uuid, and the legacy
                       form where they are a JSON string. Scoped to the
                       caller's own company. */
                    try {
                        const mcmQueueModelMod = require("../models/QueueModel");
                        const mcmQueueModel = (mcmQueueModelMod && mcmQueueModelMod.default) || mcmQueueModelMod;
                        const mcmUserUuid = String((user && (user.uuid || user.user_uuid)) || "").trim();
                        const mcmCompanyUuid = String((user && user.company_uuid) || "").trim();
                        if (mcmUserUuid && mcmCompanyUuid) {
                            /* The legacy shape stores `members`/`manager` as a
                               JSON STRING, so matching it needs a regex. Rather
                               than escape the uuid into one - two levels of
                               escaping in a generated patch is how a character
                               class ends up unterminated - the legacy clauses
                               are only used when the uuid is plainly safe to
                               put in a pattern. A uuid that is not is still
                               matched by the two object clauses, which are
                               exact equality and need no escaping at all. */
                            const mcmSafeId = /^[A-Za-z0-9_-]+$/.test(mcmUserUuid);
                            const mcmClauses = [
                                { "members.user_uuid": mcmUserUuid },
                                { "manager.user_uuid": mcmUserUuid },
                            ];
                            if (mcmSafeId) {
                                const mcmLoose = new RegExp(mcmUserUuid);
                                mcmClauses.push({ members: { $type: "string", $regex: mcmLoose } });
                                mcmClauses.push({ manager: { $type: "string", $regex: mcmLoose } });
                            }
                            const mcmRows = yield mcmQueueModel
                                .find({
                                    company_uuid: mcmCompanyUuid,
                                    type: "QUEUE",
                                    $or: mcmClauses,
                                })
                                .select("_id")
                                .lean();
                            mcmQueueUuids = (mcmRows || [])
                                .map((row) => String((row && row._id) || "").trim())
                                .filter(Boolean);
                        }
                    }
                    catch (mcmError) {
                        /* Fail closed: an empty reach refuses every contact
                           centre, and a supervisor who cannot barge for a
                           minute has lost nothing. */
                        console.warn("socket-verify: supervisor reach not resolved, monitoring will refuse:", (mcmError && mcmError.message) || mcmError);
                        mcmQueueUuids = [];
                    }
                }
                else {
                    /* CONTACT-CENTER-ADMIN and everything else: the stored
                       scope, and nothing stored means an EMPTY reach. */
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
    parser.add_argument("--socket-bundle", default=SOCKET_BUNDLE,
                        help="socket-api's bundle. Point it at a COPY to "
                             "rehearse this off the live box.")
    parser.add_argument("--auth-controller", default=AUTH_CONTROLLER,
                        help="default-api's AuthController.js. Point it at a "
                             "COPY to rehearse this off the live box.")
    args = parser.parse_args()
    socket_bundle = args.socket_bundle
    auth_controller = args.auth_controller
    rehearsal = (socket_bundle != SOCKET_BUNDLE) or (auth_controller != AUTH_CONTROLLER)

    say("=" * 70)
    say("Live-call monitoring authorisation — {0}".format(
        "APPLY" if args.apply else "CHECK (default; nothing will be written)"))
    say("Host: {0}".format(os.uname().nodename))
    if rehearsal:
        say("REHEARSAL - pointed at copies, not at the live files")
    say("=" * 70)
    say("")
    say("BOTH halves must land together. The socket half fails CLOSED, so")
    say("applying it against a default-api that does not send `monitor` would")
    say("refuse everybody.")

    say("")
    say("1. default-api — put the decision material on socket-verify's reply")
    a = patch_one(auth_controller, AUTH_ANCHOR, AUTH_INSERT, args.apply)

    say("")
    say("2. socket-api — refuse on what it was handed")
    b = patch_one(socket_bundle, SOCKET_ANCHOR, SOCKET_INSERT, args.apply)

    say("")
    say("THESE TWO ARE NOT THE WHOLE FIX. The third half is")
    say("  patch_esl_monitor_queue.py, which reads the target channel's")
    say("  cc_queue_id and intersects it with the reach carried here. All")
    say("  three land together: this pair without it leaves the queue half")
    say("  open, and it without this pair refuses everybody.")
    say("")
    say("NOT PROVED BEHAVIOURALLY. Firing it joins a real call on a real")
    say("handset. Owed before anyone writes CONFIRMED:")
    say("  DENIED   an AGENT's token emits call-monitor  -> expect a refusal")
    say("  ALLOWED  a SUPERVISOR's emits the same        -> expect it to work")
    say("  DENIED   that SUPERVISOR against a call in a contact centre that is")
    say("           NOT theirs, same event, same shape -> expect a refusal")
    say("  Without the allow, a 403 only proves the event stopped working.")
    say("  Both queue ids must be real 24-hex ObjectIds. A dashed uuid is")
    say("  dropped by the id check and BOTH halves would refuse.")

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
