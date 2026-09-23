"""Lane M: suspending, reactivating and signing a person out leave an audit record.

NOT DEPLOYED. This file is the reviewed, runnable patch; running it is a
separate, approved act.

WHAT IS WRONG ON THE LIVE BOX (104.194.8.181, read 20 September 2026)
---------------------------------------------------------------------
`dist/routers/userRoute.js` line 14 mounts the audit middleware:

    userRoute.use(AuditTrail(PEOPLE_RULES));

`dist/routers/personStateRoute.js` mounts nothing. It carries the three
lifecycle verbs an administrator uses on somebody else's account:

    POST /api/person/suspend/:uuid
    POST /api/person/reactivate/:uuid
    POST /api/person/sign-out/:uuid

so suspending a colleague, switching them back on, or ending every session
they have, leaves no record of who did it, to whom, or when.

The control that makes this a finding rather than a guess: eight routers in
the same dist DO mount AuditTrail (did, media, number, roles, sipDevice,
site, siteRoute.candidate, user), and `company_audit_logs` on 181 holds live
rows for people.add (22), people.update (44), people.remove (4) and
people.role.bulk (3). The middleware works; this router simply never calls it.

Worse, one rule was already WRITTEN for a route on this router and can never
fire. `PEOPLE_RULES` contains

    { method: "POST", path: P("/sign-out/:uuid"), action: "people.sign-out", ... }

and `P` is an exact match on the express route path, so it would match
personStateRoute's `/sign-out/:uuid` precisely. Somebody wrote the rule, put
it in the array mounted on the other router, and it has recorded nothing
since. `people.sign-out` has zero rows in company_audit_logs.

WHAT THIS PATCH DOES
--------------------
dist/middlewares/AuditTrail.js   PEOPLE_RULES gains two entries:
                                 people.suspend and people.reactivate.
dist/routers/personStateRoute.js gains one require and one `.use(...)` line,
                                 placed BEFORE the routes, which is what the
                                 middleware's own comment requires so the
                                 finish listener is attached.

It records nothing on a refusal, because AuditTrail only records 2xx — a
refused suspend is the SecurityActionGuard's business, not this one.
`/state/:uuid` and `/state` are reads and are deliberately not recorded:
they are polled by the People screen and would bury the log.

Usage:  cd /var/www/prod/default-api && python3 patch_person_state_audit.py [--check] [ROOT]

Idempotent. A second run reports "already applied" for both files and writes
nothing. Prove it by running it twice and diffing the file against its own
backup after the second run.

Every file it touches is backed up in the same command that touches it, to
<file>.bak-person-state-audit-<UTC timestamp>.
"""
import sys
import shutil
import datetime
from pathlib import Path

ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
ROOT = Path(ARGS[0]) if ARGS else Path(".")
CHECK = "--check" in sys.argv

AUDIT_FILE = ROOT / "dist/middlewares/AuditTrail.js"
ROUTE_FILE = ROOT / "dist/routers/personStateRoute.js"

STAMP = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%d-%H%M%S")

# --------------------------------------------------------------- the rules

# Placed immediately after the sign-out rule so the three lifecycle verbs read
# together. The anchor is the whole sign-out line, matched literally, so a
# reworded neighbour cannot make this patch land somewhere else.
SIGN_OUT_ANCHOR = (
    '    { method: "POST", path: P("/sign-out/:uuid"), action: "people.sign-out", '
    'entity_type: "person", summary: "Signed a person out everywhere" },\n'
)

NEW_RULES = (
    '    { method: "POST", path: P("/suspend/:uuid"), action: "people.suspend", '
    'entity_type: "person", summary: "Suspended a person" },\n'
    '    { method: "POST", path: P("/reactivate/:uuid"), action: "people.reactivate", '
    'entity_type: "person", summary: "Switched a person back on" },\n'
)

RULES_MARKER = 'action: "people.suspend"'

# --------------------------------------------------------------- the mount

ROUTE_ANCHOR = "const personStateRoute = express_1.default.Router();\n"

ROUTE_MOUNT = (
    "/*MCM_LANE_M_PERSON_STATE_AUDIT*/const AuditTrail_1 = require(\"../middlewares/AuditTrail\");\n"
    "/* Mounted BEFORE the routes, as the middleware requires: it attaches a\n"
    "   finish listener to every request and decides what to record only once\n"
    "   the response is done. Suspending, reactivating and signing somebody out\n"
    "   are things one person does to another's account; each one now leaves a\n"
    "   row naming the actor, the target and the time. */\n"
    "personStateRoute.use((0, AuditTrail_1.AuditTrail)(AuditTrail_1.PEOPLE_RULES));\n"
)

ROUTE_MARKER = "MCM_LANE_M_PERSON_STATE_AUDIT"


def fail(message):
    print(f"REFUSED: {message}")
    sys.exit(2)


def patch(path, marker, anchor, insert_after):
    """Insert `insert_after` directly after `anchor`. Returns a status word."""
    if not path.exists():
        fail(f"{path} does not exist. Run this from the default-api root.")

    text = path.read_text(encoding="utf-8")

    if marker in text:
        return "already applied"

    count = text.count(anchor)
    if count != 1:
        # Never guess. A missing or duplicated anchor means the live file is
        # not the one this patch was written against.
        fail(f"{path}: expected exactly one anchor, found {count}. Nothing written.")

    if CHECK:
        return "would apply"

    backup = path.with_name(path.name + f".bak-person-state-audit-{STAMP}")
    shutil.copy2(path, backup)

    path.write_text(text.replace(anchor, anchor + insert_after, 1), encoding="utf-8")
    return f"applied (backup {backup.name})"


print(f"AuditTrail.js        : {patch(AUDIT_FILE, RULES_MARKER, SIGN_OUT_ANCHOR, NEW_RULES)}")
print(f"personStateRoute.js  : {patch(ROUTE_FILE, ROUTE_MARKER, ROUTE_ANCHOR, ROUTE_MOUNT)}")

print(
    "\nNext, in this order, and none of it is done by this script:\n"
    "  1. node --check dist/middlewares/AuditTrail.js\n"
    "  2. node --check dist/routers/personStateRoute.js\n"
    "  3. run this script a SECOND time; both lines must say 'already applied'\n"
    "  4. reload default-api (owner approval required)\n"
    "  5. suspend and reactivate a disposable account, then read\n"
    "     company_audit_logs for people.suspend and people.reactivate.\n"
    "     The control for that read: people.add already has rows, so a zero\n"
    "     from the same query would be a real zero.\n"
)
