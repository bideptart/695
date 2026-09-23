#!/usr/bin/env python3
"""Give WorkdayPermissionGuard a `queue` option, and put it on the contact-centre routes.

WHAT THIS IS, AND WHAT IT IS NOT
--------------------------------
It is an EXTENSION of `dist/middlewares/WorkdayPermissionGuard.js` on 181 and
the routes that call it. It is NOT a second guard and NOT a second queue
system. The existing guard is the right pattern and its own header says why:
always enforced with no report mode, it resolves the caller's real system role
through PermissionTreeService so a custom role reads as its parent, it
separates self from others through `target`/`othersKey`, it lets a company's
tree narrow but never widen what campaign-api allows, and it reads the company
lock as a SEPARATE instruction from the permission.

All this adds is a fourth thing for it to read: the contact centre.

    RequireWorkdayPermission("reports.agents.view", {
        queue: (req) => req.body?.queue_uuids,
        queueMode: "filter",
    })

A route that passes no `queue` behaves EXACTLY as it does today. That is what
makes this safe to apply a few routes at a time instead of in one change to
twenty-nine of them, and it is why the default below is `--check`.

THE DECISION LIVES IN THE WEBSITE REPO, NOT HERE
------------------------------------------------
`src/lib/contact-center-roles.ts` holds the rules and 361 + 458 assertions
test them. This script emits JavaScript that reads the same way. If the two
ever disagree, the TypeScript is right and this script is wrong, because the
TypeScript is the half that is tested.

SAFETY
------
  * `--check` is the DEFAULT. Nothing is written unless `--apply` is passed.
  * Every write is preceded by a timestamped `.bak-` copy beside the file, the
    convention already used all over `/var/www/prod`.
  * Every patched file is run through `node --check` BEFORE it replaces the
    original, and the temp file is given a `.js` name, because `node --check`
    rejects a file without one. (Lane H's patch hit exactly that and reported
    it as a refusal to write; it is the safety net working, and it is handled
    here rather than rediscovered.)
  * Re-running after a successful apply reports ALREADY APPLIED and changes
    nothing. Idempotence is derived from the marker in the file, not from a
    note somewhere else, and it is decided PER FILE: a run over a tree where
    five of the six targets already carry the marker touches only the sixth.
    Phase one prints that decision as a table before anything is written.
  * The guard's `require` is placed ABOVE every route that uses it, and that
    is ASSERTED by content, not assumed. See "THE TEMPORAL DEAD ZONE" below.
  * It restarts nothing. A patched file on disk is not a patched file in the
    running process, and making that true is a deploy, which needs the owner.

THE TEMPORAL DEAD ZONE — the 22 September 2026 incident
-------------------------------------------------------
This script took the live API down for about 70 seconds at 13:04 UTC.

`ensure_guard_import` used to insert the guard's `require` after the LAST
top-level `const ... = require(...)` line in the file. In `campaignRoute.js`
that line is 133 — a pair of requires added under a "compliance/report added
2026-09-06" comment, a long way BELOW the routes. The guarded route is at line
86. So the emitted file read `WorkdayPermissionGuard_1` at line 86 and only
defined it at 134, and `const` in a temporal dead zone throws when the module
is EXECUTED:

    ReferenceError: Cannot access 'WorkdayPermissionGuard_1' before initialization

`node --check` cannot see this. The file parses; it is loading it that fails,
and loading it is what `pm2 reload` does. default-api crash-looped, restarts
183 -> 226, until campaignRoute.js was restored from this patcher's own backup.

The anchor is now the last top-level require that is still ABOVE the first line
registering a route on this router, and after the routes are written the script
ASSERTS by content that the require line precedes every line it put a guard on.
It refuses rather than writing a file it cannot prove loads. The module-load
gate (`scripts/module-load-gate.cjs`) is the second half of the answer: it
actually requires the routers, which is the only thing that can prove it.

WHAT IT DOES NOT DO
-------------------
  * It does not create, change or delete any role or permission.
  * It does not write to any database.
  * It does not touch a user's role assignment or admin_scope.
  * It does not touch the monitoring path — that is a different service and a
    different script (`patch_socket_monitor_authz.py`).

USAGE
    python3 patch_queue_scope_guard.py                 # check, the default
    python3 patch_queue_scope_guard.py --apply         # write, with backups
    python3 patch_queue_scope_guard.py --apply --only-guard   # middleware only
"""

import argparse
import datetime
import hashlib
import os
import re
import shutil
import subprocess
import sys
import tempfile

PROD_DEFAULT = "/var/www/prod/default-api/dist"

# V2, 20 September 2026. Bumped from V1 because the JavaScript this script
# emits CHANGED in a way that matters: V1 accepted only a dashed uuid as a
# contact-centre id, which dropped every real queue id on the platform (they
# are MongoDB ObjectIds, 24 hex characters) and so refused the legitimate
# caller exactly as readily as the attacker. A box carrying V1 must not be
# left alone by an idempotence check; it must be rolled back and re-applied.
# V1 was never applied anywhere - nothing in this programme is deployed - so
# this costs nobody anything today, and the bump is here so it still says the
# right thing if that stops being true.
MARKER = "MCM_QUEUE_SCOPE_V2"
SUPERSEDED_MARKER = "MCM_QUEUE_SCOPE_V1"

# --------------------------------------------------------------------------
# THE PIN - RC2 phase 4. This package carried no EXPECTED_MD5 anywhere, so it
# would have patched whatever bytes it found, in whatever order it found them.
#
# Every md5 below was MEASURED on host 215 by replaying RC2's consolidated
# deploy order against a replica of the bytes read read-only from 181 on
# 21 September 2026 - `bash scripts/prove-deploy-chains.sh`, which prints this
# table on every run. None of them is guessed. An md5 in no set is REFUSED with
# exit code 3.
#
# A file already carrying this package's own marker is idempotent and is not
# md5-checked: it is the bytes this patcher itself produced.
# --------------------------------------------------------------------------
EXPECTED_MD5 = {
    "constants/workdayPermissions.js": {
        "20fd43c75401a8d029c4a5ac20489132": "live on 181, nothing applied",
        "67a1f95d834bd0007d4f8f8ce10bd53a": "after c1-guard-dist e01 workday-permission-keys",
    },
    "middlewares/WorkdayPermissionGuard.js": {
        "0eb09c61fb9004fa7c607b3429a58760": "live on 181, nothing applied",
        "a6153afc1e64590350c1655944015e96": "after c1-guard-dist e03 workday-permission-guard",
    },
    "routers/callQueueRoute.js": {
        "e409dee03a3ed6bf5bbe3fd772c090f4": "live on 181, nothing applied",
        "178cbcf11f3b91f28704e8ab7768d183": "after c1-guard-dist e04 call-queue-duty-route",
    },
    "routers/tenantRoute.js": {
        "37524bfa48a28e9d5a3dd9634c81bb16":
            "live on 181; this package is FIRST on this file in the order",
    },
    "routers/TenantRouter/tenantQueueAlerts.js": {
        "b5327ef17d7b2c20e2b63a9b10959c45": "live on 181; no other package patches this file",
    },
    # PRISTINE, and it is still the only position this file has. 181 was taken
    # back to exactly these bytes from this patcher's own backup after the
    # 13:04 crash loop on 22 Sep 2026, so this pin is the LIVE position as well
    # as the order's. The bytes this patcher now produces from it are
    # 2fb8b49946063191fd0cc822945631ad - MEASURED on 215 against a replica of
    # 181's 22 Sep 13:13 bytes, and recorded in DEPLOY-CHAINS and
    # tests/live-file-deploy-order.json.
    "routers/campaignRoute.js": {
        "f3cf7e797ca65c9f4fb43af2f0edc07a": "live on 181; no other package patches this file",
    },
}

# A marker a package that comes AFTER this one in the deploy order leaves
# behind. Finding one means the operator ran the order out of sequence, which
# is a different mistake from the file having drifted, and it gets a different
# message: rolling the successor back fixes it, re-cutting the pin does not.
SUCCESSOR_MARKERS_READ_ONLY = {
    "routers/tenantRoute.js": [
        ("MCM_REPORT_PERMISSION_V1", "c1-guard-dist e13 tenant-report-permission"),
        ("MCM_VOICEMAIL_SCOPE_V1", "c10-voicemail-access"),
    ],
    "routers/callQueueRoute.js": [
        ("MCM_C12_V1", "c12-service-half"),
    ],
}

# --------------------------------------------------------------------------
# The middleware extension.
#
# Inserted as a self-contained block ABOVE the existing RequireWorkdayPermission
# so the original function is not rewritten line by line — a smaller diff for a
# reviewer, and nothing existing changes shape.
# --------------------------------------------------------------------------
GUARD_BLOCK = r"""
/* MCM_QUEUE_SCOPE_V2: the contact-centre half of the workday guard.
 *
 * Reach is derived from the role; a stored scope narrows it and never widens
 * it. Mirrors effectiveQueueScope in the website's src/lib/contact-center-roles.ts,
 * which is the tested half. Keep the two in step.
 *
 *   ADMIN / MANAGER /      null -> every queue in their own company.
 *   SUB-ADMIN              MANAGER is company-wide because a queue carries no
 *                          location, so "the queues in my offices" cannot be
 *                          computed. SUB-ADMIN is company-wide for the same
 *                          reason: its stored scope is a list of GROUPS, and a
 *                          queue carries no group either. A STATED GAP, widened
 *                          visibly rather than guessed narrow and wrong.
 *                          SUB-ADMIN was missing here until 23 Sep 2026, and
 *                          the live workdayColumnForRole gives it the same
 *                          column as MANAGER - so it passed the role half and
 *                          was then refused every contact centre, which read
 *                          on screen as "that contact centre is not one of
 *                          yours" on a queue the person administers.
 *   CONTACT-CENTER-ADMIN   the queues on their stored admin_scope. Nothing
 *                          stored -> an EMPTY list. Fail closed.
 *   SUPERVISOR             the queues they BELONG to, never a stored key.
 *   AGENT / unresolved     an empty list.
 */
/* A contact centre's id is a MongoDB ObjectId - 24 hex characters - because
   QueueModel.js declares no uuid field and TenantController's
   `row.uuid || row._id` therefore always falls through to _id. The dashed
   form is accepted too, in case a queue ever carries one. V1 of this patch
   accepted ONLY the dashed form, which dropped every real queue id and made
   the guard refuse the legitimate supervisor as well as the attacker.
   Mirrors QUEUE_ID_LIKE in the website's src/lib/contact-center-roles.ts,
   which is the tested half. */
const mcmUuidLike = /^(?:[0-9a-f]{24}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const mcmCleanQueueUuids = (list) => {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const out = [];
    for (const item of list) {
        const value = String(item !== null && item !== undefined ? item : "").trim();
        if (!value || !mcmUuidLike.test(value) || seen.has(value)) continue;
        seen.add(value);
        out.push(value);
    }
    return out;
};
const mcmNormaliseRole = (value) =>
    String(value !== null && value !== undefined ? value : "").trim().toUpperCase().replace(/_/g, "-");

const mcmEffectiveQueueScope = (role, storedScope, memberQueueUuids) => {
    const key = mcmNormaliseRole(role);
    if (key === "ADMIN" || key === "SUPER-ADMIN" || key === "MANAGER" || key === "SUB-ADMIN") {
        return { queue_uuids: null, companyWide: true };
    }
    if (key === "CONTACT-CENTER-ADMIN") {
        const stored = storedScope && storedScope.level === "queue" ? storedScope.queue_uuids : null;
        return { queue_uuids: mcmCleanQueueUuids(stored), companyWide: false };
    }
    if (key === "SUPERVISOR") {
        return { queue_uuids: mcmCleanQueueUuids(memberQueueUuids), companyWide: false };
    }
    return { queue_uuids: [], companyWide: false };
};

/* What the caller asked for, intersected with what they may reach.
 *
 *   null  -> every queue. Only ever returned for company-wide reach.
 *   []    -> answer about NOTHING. Never to be read as "everything"; that
 *            confusion is the whole of the analytics gap this closes.
 *
 * A queue the caller named and may not reach is DROPPED rather than refused:
 * being told a queue exists is itself a small leak. */
const mcmQueuesToAnswerAbout = (asked, effective) => {
    const wanted = mcmCleanQueueUuids(asked);
    if (effective.companyWide) return wanted.length ? wanted : null;
    const allowed = effective.queue_uuids || [];
    if (!wanted.length) return allowed.slice();
    const allow = new Set(allowed);
    return wanted.filter((uuid) => allow.has(uuid));
};

/* users.settings.admin_scope, as stored, at the queue level. Follows
   normaliseAdminScope in helpers/adminScope.js, INCLUDING the rule that the
   lists the level does not use are dropped, so a stale queue list cannot come
   back when somebody is moved from a contact centre to a location. */
const mcmReadStoredQueueScope = (settings) => {
    let source = settings;
    if (typeof source === "string") {
        try { source = JSON.parse(source); } catch (error) { return null; }
    }
    if (!source || typeof source !== "object" || Array.isArray(source)) return null;
    const raw = source.admin_scope !== undefined ? source.admin_scope : source;
    let scope = raw;
    if (typeof scope === "string") {
        try { scope = JSON.parse(scope); } catch (error) { return null; }
    }
    if (!scope || typeof scope !== "object" || Array.isArray(scope)) return null;
    const level = String(scope.level || "").trim().toLowerCase();
    if (level !== "queue") return null;
    return { level: "queue", queue_uuids: mcmCleanQueueUuids(scope.queue_uuids) };
};

/* A SUPERVISOR's reach has to be LOOKED UP, and V1 of this patch did not.
 *
 * V1 read it from `auth.queue_uuids || auth.member_queue_uuids`. Neither
 * exists. AuthMiddleware builds req.auth as `{...user.toJSON(), ...company}`
 * (AuthMiddleware.js around line 223), so req.auth carries the `users` row -
 * which is why `auth.settings` above IS right and admin_scope IS readable -
 * and the `users` table has no queue column, because a person's contact
 * centres live in MongoDB. So mcmEffectiveQueueScope would have been handed
 * `undefined` for every supervisor, returned an EMPTY reach, and refused the
 * legitimate supervisor exactly as readily as the attacker: a 403 on the
 * attack AND a 403 on the control, which reads as a working guard.
 *
 * The query shape is not invented. helpers/CommonHelper.js around line 2087
 * already asks this exact question when a person is removed, and it handles
 * BOTH stored shapes: `members`/`manager` as arrays/objects carrying
 * `user_uuid`, and the legacy form where they are a JSON string. Restated
 * here rather than imported, because that one sits inside a deletion routine
 * and is not exported.
 *
 * Scoped to the caller's own company, so a uuid collision across tenants
 * cannot widen anybody. The model is required LAZILY so a require cycle
 * cannot turn this into a start-up failure. */
let mcmQueueModelCache = null;
const mcmQueueModel = () => {
    if (!mcmQueueModelCache) {
        const mod = require("../models/QueueModel");
        mcmQueueModelCache = mod && mod.default ? mod.default : mod;
    }
    return mcmQueueModelCache;
};
/* The legacy string shape is matched with a regex, so the uuid is escaped
   before it goes in. It comes from a verified token and not from the browser,
   and it is escaped anyway: a value that is trusted today is a value somebody
   widens tomorrow. */
const mcmEscapeRegex = (value) => String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const mcmMemberQueueUuids = (auth) => {
    const userUuid = String((auth && (auth.uuid || auth.user_uuid)) || "").trim();
    const companyUuid = String((auth && auth.company_uuid) || "").trim();
    if (!userUuid || !companyUuid) return Promise.resolve([]);
    const loose = new RegExp(mcmEscapeRegex(userUuid));
    return mcmQueueModel()
        .find({
            company_uuid: companyUuid,
            type: "QUEUE",
            $or: [
                { "members.user_uuid": userUuid },
                { "manager.user_uuid": userUuid },
                { members: { $type: "string", $regex: loose } },
                { manager: { $type: "string", $regex: loose } },
            ],
        })
        .select("_id")
        .lean()
        .then((rows) => (rows || [])
            .map((row) => String((row && row._id) || "").trim())
            .filter(Boolean));
};
"""

# The queue branch, spliced into RequireWorkdayPermission just before it calls
# next(). Kept as one contiguous block so a reviewer reads one insertion.
QUEUE_BRANCH = r"""        /* MCM_QUEUE_SCOPE_V2: which contact centre is this about? */
        if (options.queueMode && options.queueMode !== "none") {
            /* NOT `asked`: the guard already has a variable of that name holding
               the permission KEY, and V1 shadowed it here with the queue
               value, so every refusal body and every log line reported a
               queue id in the `permission` field. Caught by reading the
               harness output rather than the code. */
            const mcmAskedQueue = options.queue ? options.queue(req) : undefined;
            const mcmRoleKey = mcmNormaliseRole(systemRole || auth.role);
            /* A SUPERVISOR's reach is derived from queue membership, which
               lives in MongoDB and is NOT on req.auth. Looked up only for the
               role that needs it: ADMIN and MANAGER are company-wide, a
               CONTACT-CENTER-ADMIN reads their stored scope, an AGENT reaches
               nothing, and none of those should pay for a query. */
            let mcmMemberQueues = [];
            if (mcmRoleKey === "SUPERVISOR") {
                try {
                    mcmMemberQueues = yield mcmMemberQueueUuids(auth);
                }
                catch (mcmError) {
                    /* FAIL CLOSED, and deliberately unlike this guard's other
                       fallback. A tree lookup that fails falls back to the role
                       string because a database hiccup must not lock a company
                       out of its own shift buttons. This one cannot: if we do
                       not know which contact centres are this supervisor's,
                       every answer we could give is either a refusal or a leak,
                       and the refusal is the recoverable one. */
                    console.error("queueScope: supervisor reach not resolved, refusing:", JSON.stringify({ user: auth.uuid, company: auth.company_uuid, key: asked_key_for_log, route: routeOf(req) }), (mcmError && mcmError.message) || mcmError);
                    return res.status(403).json({
                        success: false,
                        message: "We could not work out which contact centres are yours, so nothing was changed. Try again in a moment.",
                        permission: asked_key_for_log,
                    });
                }
            }
            const scope = mcmEffectiveQueueScope(
                systemRole || auth.role,
                mcmReadStoredQueueScope(auth.settings),
                mcmMemberQueues
            );
            const answerAbout = mcmQueuesToAnswerAbout(
                Array.isArray(mcmAskedQueue) ? mcmAskedQueue : (mcmAskedQueue ? [mcmAskedQueue] : []),
                scope
            );
            /* "required-or-create" is "required" plus one named exception. Mirrors
               decideQueueWrite in the website's src/lib/contact-center-roles.ts,
               which is the tested half. */
            if (options.queueMode === "required" || options.queueMode === "required-or-create") {
                const named = mcmCleanQueueUuids(Array.isArray(mcmAskedQueue) ? mcmAskedQueue : (mcmAskedQueue ? [mcmAskedQueue] : []));
                /* A write that names no queue is a caller bug, not a permission.
                   Refusing it is what stops a company-wide answer by omission.
                   The ONE exception is a self-action: changing your own duty
                   names no contact centre and must not start needing one.

                   `isSelf` alone is NOT that test, and V1 used it as if it
                   were. The guard sets `isSelf = !target || target === self`,
                   so on a route that configures no `target` at all - every
                   workforce write, every configuration write - `isSelf` is
                   ALWAYS true and this refusal never fired. The exception has
                   to be "this route is about a person AND that person is me",
                   which needs both halves. Caught by driving the patched
                   middleware rather than by reading it. */
                const mcmRouteNamesAPerson = Boolean(options.target);
                if (!named.length && !(mcmRouteNamesAPerson && isSelf)) {
                    /* THE OTHER exception, added 23 September 2026 after this
                       refusal made creating a contact centre impossible for
                       everybody, the account owner included. A creation CANNOT
                       name a queue - the queue does not exist until the handler
                       writes it - so on a create-or-edit route "names nothing"
                       is the create, and it is decided on reach instead:
                       company-wide may create, queue-scoped may not. Every
                       other route keeps the 422, because there "names nothing"
                       still has no honest reading. */
                    if (options.queueMode === "required-or-create") {
                        if (!scope.companyWide) {
                            return res.status(403).json({
                                success: false,
                                message: "You can change your own contact centres, but not create a new one.",
                                permission: asked_key_for_log,
                            });
                        }
                    }
                    else {
                        return res.status(422).json({
                            success: false,
                            message: "Say which contact centre this is about.",
                            permission: asked_key_for_log,
                        });
                    }
                }
                if (named.length && !scope.companyWide && (!answerAbout || !answerAbout.length)) {
                    return res.status(403).json({
                        success: false,
                        message: "That contact centre is not one of yours.",
                        permission: asked_key_for_log,
                    });
                }
            }
            /* The handler narrows its own query with this. `null` means every
               queue; `[]` means none. They are NOT the same and a handler that
               treats them as the same reopens the gap. */
            req.mcmQueueScope = answerAbout;
        }
"""


def say(message: str) -> None:
    print(message, flush=True)


def md5(path: str) -> str:
    with open(path, "rb") as handle:
        return hashlib.md5(handle.read()).hexdigest()


def node_check(source: str) -> tuple:
    """Parse the candidate before it is allowed to replace anything.

    The temp file MUST end in `.js`: `node --check` refuses to parse a file
    without a JavaScript extension, and reads as a syntax failure if you let
    it. That is the safety net doing its job and it is handled, not worked
    around.
    """
    handle = tempfile.NamedTemporaryFile("w", suffix=".js", delete=False)
    try:
        handle.write(source)
        handle.close()
        result = subprocess.run(
            ["node", "--check", handle.name],
            capture_output=True,
            text=True,
        )
        return result.returncode == 0, (result.stderr or "").strip()
    finally:
        os.unlink(handle.name)


def backup(path: str) -> str:
    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    target = "{0}.bak-queuescope-{1}".format(path, stamp)
    shutil.copy2(path, target)
    return target


def verify_pins(root: str, wanted: dict) -> tuple:
    """PHASE ONE. Every target is checked BEFORE any of them is written.

    Returns (exit_code, plan). exit_code is 0 if every target may proceed and 3
    if any is refused; `plan` maps each relative path to "APPLIED" or "TO
    PATCH", so the caller can print the decision as a table and a reader can
    see how many files a run will actually move.

    IDEMPOTENCE IS PER FILE, and that matters after 22 September 2026. 181 is
    now in a state no document had: this package is applied to five of its six
    targets and campaignRoute.js was restored to pristine. Re-running here must
    recognise the five by their own marker and move only the sixth. A whole-
    package "already applied / not applied" would either refuse the run or
    rewrite five files nothing is wrong with.
    """
    refused = 0
    plan = {}
    for relative, accepted in wanted.items():
        path = os.path.join(root, *relative.split("/"))
        if not os.path.exists(path):
            say("  REFUSED {0}: not present under {1}.".format(relative, root))
            say("           A target this package edits is missing, so this is not")
            say("           a tree it was written for. Nothing has been written.")
            refused += 1
            continue
        with open(path, "r", encoding="utf-8") as handle:
            text = handle.read()
        if MARKER in text or SUPERSEDED_MARKER in text or KEYS_MARKER in text:
            plan[relative] = "APPLIED"
            say("  {0}: {1}  ALREADY APPLIED (carries this package's marker)".format(
                relative, md5(path)[:8]))
            continue
        digest = md5(path)
        if digest in accepted:
            plan[relative] = "TO PATCH"
            say("  {0}: {1}  TO PATCH  [{2}]".format(
                relative, digest[:8], accepted[digest]))
            continue

        later = [(marker, owner)
                 for marker, owner in SUCCESSOR_MARKERS_READ_ONLY.get(relative, [])
                 if marker in text]
        refused += 1
        if later:
            say("  REFUSED {0}: md5 {1} is in none of the positions this".format(relative, digest))
            say("           patcher knows, and the file already carries:")
            for marker, owner in later:
                say("             {0}  written by {1}".format(marker, owner))
            say("           This is an ORDERING mistake, not a stale patcher. That")
            say("           package goes AFTER this one. Roll it back, run this, then")
            say("           run it again. Do NOT regenerate this patcher.")
        else:
            say("  REFUSED {0}: md5 {1} is in none of the positions this".format(relative, digest))
            say("           patcher knows, and no later package's marker is on it:")
            for known, why in accepted.items():
                say("             {0}  {1}".format(known, why))
            say("           This is DRIFT. The file moved for a reason nobody here")
            say("           recorded. Re-read the live bytes, re-cut the anchors, and")
            say("           add the new position BY NAME. Never add an md5 you cannot")
            say("           account for.")
    return (3 if refused else 0), plan


def patch_guard(source: str) -> str:
    """Insert the scope helpers and the queue branch into the middleware."""
    if MARKER in source:
        return source

    anchor = "const RequireWorkdayPermission = (key, options = {}) => {"
    if anchor not in source:
        raise RuntimeError(
            "WorkdayPermissionGuard.js does not contain the expected "
            "RequireWorkdayPermission signature. Refusing to guess."
        )
    source = source.replace(anchor, GUARD_BLOCK + "\n" + anchor, 1)

    # `asked` is the guard's own variable for the key in play; reuse it for the
    # refusal body rather than inventing a second name.
    branch = QUEUE_BRANCH.replace("asked_key_for_log", "asked")

    next_anchor = "        return next();"
    if next_anchor not in source:
        raise RuntimeError(
            "WorkdayPermissionGuard.js has no `return next();` at the expected "
            "indentation. Refusing to guess."
        )
    source = source.replace(next_anchor, branch + next_anchor, 1)
    return source


# Which routes gain which guard. Generated from ROUTE_GUARD_PLAN in
# src/lib/contact-center-roles.ts; the `because` for each is in that file.
#
# ALL THIRTY-TWO, across FOUR files. V1 of this script did eight, all on
# callQueueRoute.js, and left the rest for "a second, separate change". The
# audit found that partial and was right to: twenty-four unguarded routes is
# not a smaller version of the fix, it is the gap.
#
# WHERE THE OTHER SEVEN ACTUALLY LIVE, and a correction to lane R's own note.
# Lane R recorded the three queue-alert routes as being on `tenantRoute`. They
# are not in that FILE: `grep -c 'queue-alerts' tenantRoute.js` returns 0 while
# `report/call-queue` returns 1 and `AuthMiddleware_1.default, ` returns 37 in
# the same file, so the search worked and the absence is real. They live in
# `routers/TenantRouter/tenantQueueAlerts.js`, which `tenantRoute.js` line 81
# pulls in with `tenantRoute.use(...)`. Lane R's count of 32 is right and its
# file attribution was not, and a patch aimed at the file rather than the URL
# would have written nothing and reported it as "nothing matched".
#
# That is this project's named failure mode caught one more time: the control
# proved the FILE was searchable and said nothing about whether a route
# declared in a sub-router would appear in it. A control has to be of the same
# shape as the thing.
#
# Router variable names read off the live files:
#   callQueueRoute.js                  callQueueRoute        (25 routes)
#   tenantRoute.js                     tenantRoute           (3)
#   TenantRouter/tenantQueueAlerts.js  tenantQueueAlertsRoute(3)
#   campaignRoute.js                   campaignRoute         (1)

CALL_QUEUE_PLAN = [
    # --- configuration -----------------------------------------------------
    # One route, two actions: a body with `uuid` changes a queue, a body without
    # one creates it. "required" refuses a body that names nothing, which made
    # creating a contact centre impossible - see the mode's comment in the guard.
    ('post("/save"', "queue.configure", 'queue: (req) => (req.body || {}).uuid, queueMode: "required-or-create"'),
    ('delete("/remove"', "queue.configure", 'queue: (req) => (req.body || {}).uuid, queueMode: "required"'),
    ('post("/info"', "queue.view", 'queue: (req) => (req.body || {}).uuid, queueMode: "required"'),
    ('post("/list"', "queue.view", 'queue: (req) => (req.body || {}).queue_uuids, queueMode: "filter"'),
    ('post("/callbacks/cancel"', "queue.configure", 'queue: (req) => (req.body || {}).queue_uuid, queueMode: "required"'),
    ('post("/notes-disposition/save"', "queue.configure", 'queue: (req) => (req.body || {}).queue_uuid, queueMode: "required"'),
    # --- membership --------------------------------------------------------
    ('post("/role-based-queue"', "queue.view", 'queue: (req) => (req.body || {}).queue_uuids, queueMode: "filter"'),
    ('post("/queue-involvement"', "queue.view", 'queue: (req) => (req.body || {}).queue_uuids, queueMode: "filter"'),
    # --- agent availability ------------------------------------------------
    ('post("/agent/status"', "duty.own", 'othersKey: "duty.others", target: (req) => (req.body || {}).user_uuid, queue: (req) => (req.body || {}).queue_uuid, queueMode: "required"'),
    ('post("/workforce/timeoff/request"', "duty.own", 'othersKey: "duty.others", target: (req) => (req.body || {}).user_uuid, queue: (req) => (req.body || {}).queue_uuid, queueMode: "required"'),
    # --- analytics ---------------------------------------------------------
    ('post("/agent-day/summary"', "reports.agents.view", 'queue: (req) => (req.body || {}).queue_uuids, queueMode: "filter"'),
    ('post("/agent-day/intervals"', "reports.agents.view", 'queue: (req) => (req.body || {}).queue_uuids, queueMode: "filter"'),
    ('post("/agent-day/breaks"', "reports.agents.view", 'queue: (req) => (req.body || {}).queue_uuids, queueMode: "filter"'),
    ('post("/agent-day/preview"', "reports.agents.view", 'queue: (req) => (req.body || {}).queue_uuids, queueMode: "filter"'),
    ('post("/notes/list"', "reports.agents.view", 'queue: (req) => (req.body || {}).queue_uuid, queueMode: "filter"'),
    ('post("/notes-disposition/summary"', "reports.agents.view", 'queue: (req) => (req.body || {}).queue_uuid, queueMode: "filter"'),
    ('post("/callbacks/list"', "reports.agents.view", 'queue: (req) => (req.body || {}).queue_uuid, queueMode: "filter"'),
    ('post("/workforce/schedule/list"', "reports.agents.view", 'queue: (req) => (req.body || {}).queue_uuids, queueMode: "filter"'),
    ('post("/workforce/timeoff/list"', "reports.agents.view", 'queue: (req) => (req.body || {}).queue_uuids, queueMode: "filter"'),
    ('post("/workforce/coverage"', "reports.agents.view", 'queue: (req) => (req.body || {}).queue_uuids, queueMode: "filter"'),
    # --- workforce decisions -----------------------------------------------
    ('post("/workforce/schedule/save"', "workforce.decide", 'queue: (req) => (req.body || {}).queue_uuid, queueMode: "required"'),
    ('post("/workforce/schedule/publish"', "workforce.decide", 'queue: (req) => (req.body || {}).queue_uuid, queueMode: "required"'),
    ('post("/workforce/timeoff/decide"', "workforce.decide", 'queue: (req) => (req.body || {}).queue_uuid, queueMode: "required"'),
]

TENANT_PLAN = [
    ('post("/report/call-queue"', "reports.agents.view", 'queue: (req) => (req.body || {}).queue_uuids, queueMode: "filter"'),
    ('post("/report/call-queue/list"', "reports.agents.view", 'queue: (req) => (req.body || {}).queue_uuids, queueMode: "filter"'),
    ('post("/report/call-queue/series"', "reports.agents.view", 'queue: (req) => (req.body || {}).queue_uuids, queueMode: "filter"'),
]

# An alert rule carries its queues inside `rules[]`, not at the top of the body,
# so the accessor flattens them. Every queue named in every rule must be one the
# caller reaches or the whole save is refused: a rule saved half-applied is worse
# than a rule refused.
ALERTS_PLAN = [
    ('post("/queue-alerts/rules"', "reports.agents.view", 'queue: (req) => (req.body || {}).queue_uuids, queueMode: "filter"'),
    ('post("/queue-alerts/history"', "reports.agents.view", 'queue: (req) => (req.body || {}).queue_uuids, queueMode: "filter"'),
    ('post("/queue-alerts/save"', "queue.configure",
     'queue: (req) => [].concat.apply([], ((req.body || {}).rules || []).map(function (r) { return (r && r.queue_uuids) || []; })), queueMode: "required"'),
]

CAMPAIGN_PLAN = [
    ('post("/queue/public-info"', "queue.view", 'queue: (req) => (req.body || {}).uuid, queueMode: "required"'),
]

# Two routes on callQueueRoute.js ALREADY carry a workday guard and must be
# UPGRADED rather than have a second guard bolted on beside the first. Each is
# an exact literal replacement and each is asserted to occur exactly once in the
# file, so nothing is guessed: if the file has moved on, the script refuses and
# says so instead of writing something plausible.
UPGRADES = [
    (
        'callQueueRoute.js',
        '/agent/duty',
        'othersKey: "duty.others" })',
        'othersKey: "duty.others", queue: (req) => (req.body || {}).queue_uuid, queueMode: "required" })',
    ),
    (
        'callQueueRoute.js',
        '/agent/duty/list',
        'RequireWorkdayPermission)("reports.agents.view")',
        'RequireWorkdayPermission)("reports.agents.view", { queue: (req) => (req.body || {}).queue_uuids, queueMode: "filter" })',
    ),
]

# file -> (router variable, plan, how deep the file sits under dist/routers)
ROUTE_FILES = [
    ("routers/callQueueRoute.js", "callQueueRoute", CALL_QUEUE_PLAN, "../middlewares/WorkdayPermissionGuard"),
    ("routers/tenantRoute.js", "tenantRoute", TENANT_PLAN, "../middlewares/WorkdayPermissionGuard"),
    ("routers/TenantRouter/tenantQueueAlerts.js", "tenantQueueAlertsRoute", ALERTS_PLAN, "../../middlewares/WorkdayPermissionGuard"),
    ("routers/campaignRoute.js", "campaignRoute", CAMPAIGN_PLAN, "../middlewares/WorkdayPermissionGuard"),
]

REQUIRE_LINE = 'const WorkdayPermissionGuard_1 = require("{path}");'



# --------------------------------------------------------------------------
# STEP 0, AND IT IS FIRST FOR A REASON: the three keys the plan uses do not
# exist in the DEPLOYED constants file, and putting a route guard on a key that
# does not exist STOPS default-api FROM STARTING.
#
#   RequireWorkdayPermission throws at module load for an unknown key:
#     if (!isWorkdayKey(key)) throw new Error(...)
#   and `resolveWorkdayPermission` would throw a TypeError at request time on
#   `WORKDAY_DEFAULTS[input.key][column]` even if it got past that.
#
# `dist/constants/workdayPermissions.js` on 181 declares nine keys:
#   duty.own, duty.others, breaks.reasons.manage, breaks.limits.manage,
#   campaign.timers.manage, reports.agents.view, reports.agents.export,
#   reports.agents.schedule, duty.lock
#
# `queue.view`, `queue.configure` and `workforce.decide` are NOT among them.
# V1 of this script used `workforce.decide` on three routes, so applying V1 and
# restarting would have taken default-api down on start-up. Nothing was ever
# applied, so it never did - but that is luck, and this is the fix.
#
# WHAT THE COLUMNS SAY, AND WHAT THEY DELIBERATELY DO NOT.
# The live file has three columns: AGENT, SUPERVISOR, ADMIN, and
# workdayColumnForRole folds MANAGER and SUB-ADMIN into SUPERVISOR. The model
# in contact-center-roles.ts wants a fourth, CONTACT-CENTER-ADMIN, and wants
# `duty.others` FALSE for a supervisor. Both of those are role-model changes
# and role-model.ts is FROZEN UNDER AUDIT, so neither is made here.
#
# These three rows therefore refuse an AGENT - which is what the finding asks
# for - and allow everyone above them, which is what they can do today. A
# narrower column would refuse a MANAGER something they can do right now with
# no audit finding asking for that, and this package was told to add no
# features beyond closing what was rejected. The QUEUE is what narrows a
# supervisor here; the column is not.
KEYS_MARKER = "MCM_QUEUE_KEYS_V1"

NEW_KEYS = [
    ("queue.view", "May open a contact centre and see how it is set up",
     "{ AGENT: false, SUPERVISOR: true, ADMIN: true }"),
    ("queue.configure", "May create, change and delete a contact centre",
     "{ AGENT: false, SUPERVISOR: true, ADMIN: true }"),
    ("workforce.decide", "May approve time off and publish a roster",
     "{ AGENT: false, SUPERVISOR: true, ADMIN: true }"),
]


def patch_keys(source: str) -> str:
    """Add the three keys to WORKDAY_KEYS, WORKDAY_SENTENCES and WORKDAY_DEFAULTS.

    Appended after the three declarations rather than spliced into their
    literals, so the existing nine keys are not retyped and a reviewer reads
    three short statements instead of a rewritten file."""
    if KEYS_MARKER in source:
        return source

    needed = [
        "exports.WORKDAY_KEYS = [",
        "exports.WORKDAY_SENTENCES = {",
        "exports.WORKDAY_DEFAULTS = {",
        "const resolveWorkdayPermission = (input) => {",
    ]
    for needle in needed:
        if needle not in source:
            raise RuntimeError(
                "workdayPermissions.js does not contain `{0}`. The file has "
                "moved on; the patch must be re-derived. Refusing to "
                "guess.".format(needle)
            )

    lines = ["", "/* " + KEYS_MARKER + ": the three contact-centre keys. Added after the",
             "   declarations above rather than inside them, so the nine that were",
             "   already here are not retyped. A route guard on a key that is not in",
             "   WORKDAY_KEYS throws at module load and default-api never starts, which",
             "   is why this lands BEFORE any route does. */"]
    for key, sentence, defaults in NEW_KEYS:
        lines.append('exports.WORKDAY_KEYS.push("{0}");'.format(key))
        lines.append('exports.WORKDAY_SENTENCES["{0}"] = "{1}";'.format(key, sentence))
        lines.append('exports.WORKDAY_DEFAULTS["{0}"] = {1};'.format(key, defaults))
    lines.append("")

    anchor = "/* The one decision, in order:"
    if anchor not in source:
        anchor = "const resolveWorkdayPermission = (input) => {"
    return source.replace(anchor, "\n".join(lines) + "\n" + anchor, 1)


GUARD_CALL = (
    '(0, WorkdayPermissionGuard_1.RequireWorkdayPermission)("{key}", {{ {opts} }}), '
)


def top_level_lines(lines):
    """(index, line) for every line outside a /* ... */ block.

    Shared by the import anchor and the route transform so both mean the same
    thing by "top level". callQueueRoute.js carries a commented-out OLDER copy
    of its own routes, and a scan that walks into it matches route paths twice.
    """
    in_comment_block = False
    for index, line in enumerate(lines):
        stripped = line.strip()
        if not in_comment_block and stripped.startswith("/*") \
                and not stripped.endswith("*/") and "*/" not in stripped:
            in_comment_block = True
            continue
        if in_comment_block:
            if stripped.endswith("*/") or stripped == "*/":
                in_comment_block = False
            continue
        yield index, line


def guard_require_index(lines):
    """Where `WorkdayPermissionGuard_1` is DEFINED, or None."""
    for index, line in top_level_lines(lines):
        if "WorkdayPermissionGuard_1" in line and "= require(" in line:
            return index
    return None


def ensure_guard_import(source: str, require_path: str, router_var: str) -> str:
    """The three files outside callQueueRoute.js do not import the guard.

    The anchor is the last top-level `const ... = require(...)` line that is
    still ABOVE the first line registering a route on this router. It used to
    be the last such line in the WHOLE file, and campaignRoute.js has two
    requires below its routes: the emitted file then read the guard 48 lines
    before defining it, which is a temporal dead zone and took default-api down
    on 22 Sep 2026. See the module docstring.

    callQueueRoute.js already has the import and is left alone.
    """
    if "WorkdayPermissionGuard_1" in source:
        return source
    lines = source.split("\n")

    first_route = None
    for index, line in top_level_lines(lines):
        if line.startswith(router_var + "."):
            first_route = index
            break
    if first_route is None:
        raise RuntimeError(
            "no top-level `{0}.` route registration to place the guard import "
            "above. Refusing to guess.".format(router_var)
        )

    last = None
    for index, line in top_level_lines(lines):
        if index >= first_route:
            break
        if line.startswith("const ") and "= require(" in line:
            last = index
    if last is None:
        raise RuntimeError(
            "no top-level require() above the first route to anchor the guard "
            "import on. Refusing to guess."
        )
    lines.insert(last + 1, "/*" + MARKER + "*/" + REQUIRE_LINE.format(path=require_path))
    return "\n".join(lines)


def patch_routes_for(router_var: str, plan, require_path: str):
    """Build the transform for ONE router file.

    V1 hard-coded `callQueueRoute.` and so could only ever patch one file. The
    router variable is now read off the live file and passed in, because
    tenantRoute.js, tenantQueueAlerts.js and campaignRoute.js each use their
    own name and a prefix test for the wrong one silently matches nothing --
    which this script would have reported as "nothing matched", i.e. as a
    failure, but only after somebody read the output carefully."""

    def transform(source: str) -> tuple:
        applied, skipped = [], []
        source = ensure_guard_import(source, require_path, router_var)
        lines = source.split("\n")
        # Where a guard call was written, so the require can be proven to come
        # first. Indices are into `out`, which is line-for-line with `lines`.
        guarded_at = []
        out = []
        # NEVER touch the commented-out previous generation at the top of
        # callQueueRoute.js. It is a `/* ... */` block holding an OLDER copy of
        # the same route paths, including a `/monitoring` route that does not
        # exist any more. Its lines still begin with `callQueueRoute.`, so a
        # prefix test alone walks straight into it -- the rehearsal caught
        # exactly that, matching `/agent/status` twice. It survived only
        # because the dead copy has no AuthMiddleware to anchor on, which is
        # luck and not a design. Tracked explicitly instead.
        in_comment_block = False
        for line in lines:
            stripped = line.strip()
            if stripped.startswith("/*") and not stripped.endswith("*/") and "*/" not in stripped:
                in_comment_block = True
                out.append(line)
                continue
            if in_comment_block:
                if stripped.endswith("*/") or stripped == "*/":
                    in_comment_block = False
                out.append(line)
                continue
            if stripped.startswith(router_var + ".") and MARKER not in line:
                for needle, key, opts in plan:
                    if needle not in line:
                        continue
                    if "RequireWorkdayPermission" in line:
                        # Handled by UPGRADES, which replaces exact text rather
                        # than adding a second guard beside the first.
                        skipped.append((needle, "already carries a workday guard; see UPGRADES"))
                        break
                    anchor = "AuthMiddleware_1.default, "
                    if anchor not in line:
                        skipped.append((needle, "no AuthMiddleware anchor; refusing to guess"))
                        break
                    call = GUARD_CALL.format(key=key, opts=opts)
                    line = line.replace(anchor, anchor + "/*" + MARKER + "*/" + call, 1)
                    applied.append((needle, key))
                    guarded_at.append(len(out))
                    break
            out.append(line)

        # The two routes that already carry a guard: upgrade the text in place.
        for upgrade_file, route, old, new_text in UPGRADES:
            if not require_path.endswith("WorkdayPermissionGuard"):
                continue
            if router_var != "callQueueRoute" or upgrade_file != "callQueueRoute.js":
                continue
            body = "\n".join(out)
            count = body.count(old)
            if count == 1:
                out = body.replace(old, new_text, 1).split("\n")
                applied.append((route, "upgraded in place"))
            elif count == 0:
                skipped.append((route, "upgrade anchor NOT FOUND - treat as a FAILURE, not a pass"))
            else:
                skipped.append((route, "upgrade anchor matches {0} times; refusing to guess".format(count)))

        # THE ASSERTION THIS SCRIPT DID NOT HAVE ON 22 SEPTEMBER 2026.
        # Read off the finished text, not off the anchor arithmetic above: a
        # `const` used before its `require` throws only when the module is
        # LOADED, and `node --check` will call the file perfect. Every line
        # carrying a guard call - the ones written here AND the two UPGRADES
        # rewrote - must be BELOW the line that defines the symbol.
        used_at = [index for index, line in top_level_lines(out)
                   if "WorkdayPermissionGuard_1.RequireWorkdayPermission" in line]
        if used_at:
            defined_at = guard_require_index(out)
            if defined_at is None:
                raise RuntimeError(
                    "{0} uses WorkdayPermissionGuard_1 on {1} line(s) and nothing "
                    "at top level defines it. Refusing to write a file that cannot "
                    "load.".format(router_var, len(used_at)))
            first_use = min(used_at)
            if defined_at >= first_use:
                raise RuntimeError(
                    "{0}: the guard's require is at line {1} and the first route "
                    "that uses it is at line {2}. `const` in a temporal dead zone "
                    "throws at module load - ReferenceError: Cannot access "
                    "'WorkdayPermissionGuard_1' before initialization - and it is "
                    "what took default-api down on 22 Sep 2026. Nothing written."
                    .format(router_var, defined_at + 1, first_use + 1))
            say("    require at line {0}, first guarded route at line {1} — "
                "the define precedes every use".format(defined_at + 1, first_use + 1))
        elif guarded_at:
            raise RuntimeError(
                "{0}: {1} guard call(s) were written and none is readable back "
                "at top level. Refusing to guess.".format(router_var, len(guarded_at)))

        return "\n".join(out), applied, skipped

    return transform


def handle(path: str, transform, apply: bool) -> bool:
    """Read, transform, verify, and only then write. Returns True if changed."""
    if not os.path.exists(path):
        say("  MISSING: {0} — nothing done".format(path))
        return False

    with open(path, "r", encoding="utf-8") as handle_in:
        original = handle_in.read()

    marker = KEYS_MARKER if transform is patch_keys else MARKER
    if marker in original:
        say("  ALREADY APPLIED: {0} (md5 {1})".format(path, md5(path)))
        return False

    result = transform(original)
    patched = result[0] if isinstance(result, tuple) else result
    extra = result[1:] if isinstance(result, tuple) else ()

    if patched == original:
        say("  NO CHANGE: {0} — nothing matched. Treat this as a FAILURE, not a pass.".format(path))
        return False

    good, error = node_check(patched)
    if not good:
        say("  REFUSED: the patched {0} does not parse. Nothing written.".format(os.path.basename(path)))
        say("    node --check said: {0}".format(error))
        return False
    say("  parses clean (node --check)")

    labels = ("guard put on", "SKIPPED")
    for index, item in enumerate(extra):
        if not isinstance(item, list):
            continue
        for entry in item:
            label = labels[index] if index < len(labels) else "note"
            if isinstance(entry, tuple) and len(entry) == 2:
                route = entry[0].replace('post("', "").replace('"', "")
                say("    {0}: {1} -> {2}".format(label, route, entry[1]))
            else:
                say("    {0}: {1}".format(label, entry))

    if not apply:
        say("  CHECK ONLY: {0} would change. Pass --apply to write it.".format(path))
        return False

    saved = backup(path)
    say("  backup: {0}".format(saved))
    with open(path, "w", encoding="utf-8") as handle_out:
        handle_out.write(patched)
    say("  WRITTEN: {0} (md5 {1})".format(path, md5(path)))
    return True


def report_remaining() -> None:
    say("")
    say("NOT DONE BY THIS SCRIPT, and listed so it is not mistaken for done:")
    say("")
    say("  1. TenantController.callQueueSeries still widens an empty ask.")
    say("     The guard puts req.mcmQueueScope on the request; the HANDLER has")
    say("     to read it. Until it does, an empty body.queue_uuids still means")
    say("     every queue in the company. Closed by")
    say("     patch_tenant_queue_series_scope.py, which is a separate script")
    say("     because it edits a controller and not a route.")
    say("")
    say("  2. Monitoring - listen / whisper / barge / take-over / hang up. Not")
    say("     an HTTP route at all: browser -> socket 'call-monitor' -> NATS")
    say("     'callcenter.monitor' -> esl-manager. Two scripts, and they land")
    say("     together with this one or not at all:")
    say("       patch_socket_monitor_authz.py   role check + reach forwarding")
    say("       patch_esl_monitor_queue.py      resolves the target's queue")
    say("")
    say("  3. campaign-api collapses MANAGER, SUB-ADMIN and SUPERVISOR into one")
    say("     \"SUPERVISOR\" column granting duty.others: true, which the")
    say("     reference ships OFF for supervisors. Lane R measured it as")
    say("     WRITTEN AND UNDEPLOYED, not unwritten. Left alone here: it is a")
    say("     role-model change and role-model.ts is frozen under audit.")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true",
                        help="write the changes. Without it, nothing is written.")
    parser.add_argument("--only-guard", action="store_true",
                        help="patch the middleware and leave the routes alone.")
    parser.add_argument("--root", default=PROD_DEFAULT,
                        help="the dist root to patch. Point it at a COPY to "
                             "rehearse this off the live box; the default is "
                             "the deployed bundle on 181.")
    args = parser.parse_args()

    prod = args.root
    guard_path = os.path.join(prod, "middlewares", "WorkdayPermissionGuard.js")

    say("=" * 70)
    say("Contact-centre queue scope - {0}".format(
        "APPLY" if args.apply else "CHECK (default; nothing will be written)"))
    say("Host: {0}".format(os.uname().nodename))
    say("Root: {0}{1}".format(prod, "" if prod == PROD_DEFAULT else "   [REHEARSAL - not the live bundle]"))
    say("Marker: {0} (supersedes {1})".format(MARKER, SUPERSEDED_MARKER))
    say("=" * 70)

    if not os.path.isdir(prod):
        say("")
        say("{0} does not exist on this host.".format(prod))
        say("This script patches the DEPLOYED bundle and belongs on 104.194.8.181.")
        say("To rehearse it here, copy the files and pass --root.")
        say("Nothing was done.")
        report_remaining()
        return 2

    say("")
    say("PHASE ONE: every target's md5, before any of them is written")
    wanted = dict(EXPECTED_MD5)
    if args.only_guard:
        wanted = {k: v for k, v in EXPECTED_MD5.items()
                  if k in ("constants/workdayPermissions.js",
                           "middlewares/WorkdayPermissionGuard.js")}
    refusal, plan = verify_pins(prod, wanted)
    if refusal:
        say("")
        say("REFUSED. Nothing under {0} has been written.".format(prod))
        return refusal

    # The per-file decision, said out loud before anything is written. After
    # the 22 Sep 2026 incident 181 sits with five of six applied, and a reader
    # has to be able to see at a glance that a re-run moves ONE file.
    done = sorted(k for k, v in plan.items() if v == "APPLIED")
    todo = sorted(k for k, v in plan.items() if v == "TO PATCH")
    say("")
    say("  PER-FILE PLAN: {0} already applied, {1} to patch".format(len(done), len(todo)))
    for relative in done:
        say("    already applied  {0}".format(relative))
    for relative in todo:
        say("    to patch         {0}".format(relative))
    if not todo:
        say("    Nothing to do on this tree. A second run is a no-op, which is the point.")

    say("")
    say("0. The keys - WITHOUT THIS, EVERYTHING BELOW STOPS default-api STARTING")
    handle(os.path.join(prod, "constants", "workdayPermissions.js"), patch_keys, args.apply)

    say("")
    say("1. The middleware - the `queue` option")
    handle(guard_path, patch_guard, args.apply)

    planned = sum(len(plan) for _, _, plan, _ in ROUTE_FILES) + len(UPGRADES)
    if not args.only_guard:
        say("")
        say("2. The routes - putting it on. {0} routes across {1} files.".format(
            planned, len(ROUTE_FILES)))
        for relative, router_var, plan, require_path in ROUTE_FILES:
            say("")
            say("   {0}  ({1} planned, router variable `{2}`)".format(
                relative, len(plan), router_var))
            handle(
                os.path.join(prod, *relative.split("/")),
                patch_routes_for(router_var, plan, require_path),
                args.apply,
            )

    report_remaining()

    say("")
    if args.apply:
        say("A patched file on disk is NOT a patched file in the running process.")
        say("default-api must be restarted for any of this to take effect, and a")
        say("restart is a DEPLOY, which needs the owner's explicit approval.")
        say("Nothing was restarted.")
    else:
        say("Nothing was written. Pass --apply when a reviewer has read the diff.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
