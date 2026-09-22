#!/usr/bin/env python3
"""C6b/R-2 — removing a person stops silently rewriting a LOCKED routing rule.

WHAT WAS WRONG, AND WHAT WAS NOT

Removing a person rewrites a colleague's
`call_forwarding.incoming_calls.closed_hour_action` back to that colleague's
own voicemail (`helpers/removalRouting.js:183-185` on 181). That node is the
second declared home of the governed `business_hours` rule.

THE WRITE IS RIGHT AND IS NOT TOUCHED. It is admin-only
(`AuthMiddleware + RequireAdminRole + RequirePermission(people.delete, target)`),
it is company-scoped, and removing somebody HAS to be able to re-point routing
that named them or the company is left ringing a person who is gone. What was
wrong is the SILENCE: a company that LOCKED `business_hours` had no record that
the lock had been overridden. This patch adds the record and changes nothing
else.

The fourth sweep is what found it. Its verb and its table name sit on different
lines, inside a template literal, inside a transaction, which is why C5, C6 and
R-1 all missed it — see `live/user-record-writers-r2.json`.

WHERE THIS SITS IN THE CHAIN — LAST, AND IT REFUSES ANYTHING ELSE

    live on 181      b346ec0601c72e79bf94fdd17a98aa4d
    after C7         d30bd3c62170185e8edf1d673e73007d   c7-delete-keeps-routing
    after C6b/user   21c49b549b22d642db3b8271cc277a3e   patch_c6b_user_controller.py  <- pinned here
    after this       616da3ecdf7aa43cbec9e2079bcef4b2

None of those md5s was guessed. Each was produced on 215 by running the
upstream patcher over a copy of the live bytes and reading the md5 off the
result.

C7 NOW COMES FIRST, AND THIS ROW ORDER CHANGED ON 22 Sep 2026. The lane
measured C6b/user before C7 because C6b/user pinned the pre-C7 bytes, while C7
pinned the post-C6b/user bytes - two pin sets no single ordering could satisfy,
which stopped Stage 1 at Step 5b. RC2 section 3 puts C7 at Step 5b and both
C6b rungs at Step 7, so C7 is first and both pin sets were re-cut to that.
Nothing was re-cut to make it fit: C7's anchor block and C6b/user's five
anchors are disjoint regions of the file, each still matching exactly once
either way round, and the two orders converge on the SAME bytes
(21c49b54 here, 1accce1e in the deploy ladder). THIS patcher is LAST of the
three either way, because its anchor is C7's output and its require line is
C6b/user's output.

THE ANCHOR IS C7's OUTPUT, NOT THE LIVE BYTES. C7 re-orders this whole block:
`removalRouting` runs FIRST, the person update becomes ownership-only, the
owner is re-derived, and it is all one transaction. The anchor below is cut
from C7's `expected/UserController.delete-block.after.js` — the SELECT with
`AND uuid <> :exclude_uuid` and the loop beneath it. Handed a tree where C7 has
not run, this exits 3 and says so by name, and the md5 pin refuses it as well.

WHAT IT CHANGES — ONE EDIT, BESIDE THE WRITE, NEVER INSTEAD OF IT

A call to `governedWriteGuard.noteRoutingRewrite` after each colleague's
forwarding is rewritten, filtered to the sub-paths that are actually governed.
It never throws and never refuses. When the rule is not locked it records
NOTHING, which is the control the pair harness is built on.

SAFETY: --check default, backup in the same operation as --apply, two-phase
--rollback, idempotent, foreign file refused with exit 3. Nothing has been run
on any host. A patch on disk is not a patch in the running process.
"""

import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "c6-governed-writers", "patchers"))
import _patchkit as kit  # noqa: E402

MARKER = "MCM_C6B_ROUTING_AUDIT"
REL = "dist/controllers/UserController.js"
# One entry per POSITION IN THE CHAIN. Both values are unchanged by the 22 Sep
# re-cut: C7 and c6b/user edit disjoint regions, so swapping their order moves
# neither of these numbers. Only the reasons were rewritten, to name the order
# that is actually deployed: C7 -> c6b/user -> this, LAST of the three.
KNOWN_MD5 = {
    "21c49b549b22d642db3b8271cc277a3e":
        "after C7 then c6b/user-controller, measured by the lane on its own",
    "1accce1e0444a891679926de2ff83c90":
        "after D-1, account-people-truth, C7 and c6b/user-controller - the deploy order",
}

LIVE_MD5 = "b346ec0601c72e79bf94fdd17a98aa4d"
# After C7 and nothing else: the position one rung short of this one.
POST_C7_ONLY_MD5 = {
    "d30bd3c62170185e8edf1d673e73007d": "on 181's 21 Sep bytes",
    "739699b954badc5439c945acb7652d86": "on the deploy order's Step 5b output",
}

C7_MARKER = "MCM_C7_DELETE_KEEPS_ROUTING_V1"
C6B_FIELD_MARKER = "MCM_C6B_GOVERNED_FIELD"

GUARD_SOURCE = os.path.join(HERE, "..", "..", "c6-governed-writers", "src", "governedWriteGuard.js")
GUARD_REL = "dist/services/governedWriteGuard.js"

# The governed sub-paths a PERSON's forwarding blob can carry. Only
# `incoming_calls.closed_hour_action` is one `stripExtensionFromPersonForwarding`
# can move, but the list is written out so a future home is one line.
GOVERNED_ROUTING_SLOTS = '["incoming_calls.closed_hour_action"]'

OLD_REQUIRE = '''const governedFieldGuard_1 = require("../services/governedFieldGuard");'''

NEW_REQUIRE = OLD_REQUIRE + '''
/* ''' + MARKER + ''': the write guard's routing addition takes the lock ANSWER
   rather than reading one, so the field guard above stays the only thing in
   this process that decides what a lock is. */
const governedWriteGuard_1 = require("../services/governedWriteGuard");
const c6bRoutingDeps = (auth, person) => ({
    isFeatureLocked: (feature) => governedFieldGuard_1.lockDecisionFor({
        feature,
        settingsPath: "operational_hours",
        auth,
        storedSettings: person && person.settings,
        siteUuid: person && person.site_uuid,
    }, c6bDeps()).then((decision) => ({ locked: decision.locked, known: decision.known })),
    record: AuditLogService_1.default.record,
});
const C6B_ROUTING_SLOTS = ''' + GOVERNED_ROUTING_SLOTS + ''';'''

# Cut from C7's expected/UserController.delete-block.after.js. The SELECT above
# the loop carries `AND uuid <> :exclude_uuid`, which is C7's re-ordered form.
OLD_LOOP = '''                    for (const user of users) {
                        const result = (0, removalRouting_1.stripExtensionFromPersonForwarding)(user.call_forwarding, extension, {
                            extension: user.extension,
                            first_name: user.first_name,
                            last_name: user.last_name,
                        });
                        if (!result.changed)
                            continue;
                        yield database_1.sequelize.query(`
                            UPDATE users
                            SET call_forwarding = :call_forwarding
                            WHERE uuid = :uuid AND company_uuid = :company_uuid
                            `, {
                            replacements: {
                                uuid: user.uuid,
                                company_uuid,
                                call_forwarding: JSON.stringify(result.value),
                            },
                            type: sequelize_1.QueryTypes.UPDATE,
                            transaction,
                        });
                        routingCleared.push({ kind: "person", id: String(user.uuid), slots: result.cleared });
                    }'''

NEW_LOOP = '''                    for (const user of users) {
                        const result = (0, removalRouting_1.stripExtensionFromPersonForwarding)(user.call_forwarding, extension, {
                            extension: user.extension,
                            first_name: user.first_name,
                            last_name: user.last_name,
                        });
                        if (!result.changed)
                            continue;
                        yield database_1.sequelize.query(`
                            UPDATE users
                            SET call_forwarding = :call_forwarding
                            WHERE uuid = :uuid AND company_uuid = :company_uuid
                            `, {
                            replacements: {
                                uuid: user.uuid,
                                company_uuid,
                                call_forwarding: JSON.stringify(result.value),
                            },
                            type: sequelize_1.QueryTypes.UPDATE,
                            transaction,
                        });
                        /* ''' + MARKER + ''': this rewrites the second declared
                           home of the governed business_hours rule. It is an
                           admin act and is never refused - routing that named a
                           removed colleague must not dangle - but if the company
                           LOCKED that rule, the override is recorded. Records
                           nothing when it is not locked. Never throws. */
                        const c6bSlots = (result.cleared || []).filter((slot) => C6B_ROUTING_SLOTS.indexOf(String(slot)) !== -1);
                        if (c6bSlots.length) {
                            yield governedWriteGuard_1.noteRoutingRewrite({
                                feature: "business_hours",
                                person: { uuid: user.uuid, company_uuid, settings: user.settings, site_uuid: user.site_uuid },
                                removedUuid: uuid,
                                slots: c6bSlots,
                                beforeBlob: user.call_forwarding,
                                afterBlob: result.value,
                                auth: req.auth,
                            }, c6bRoutingDeps(req.auth, user));
                        }
                        routingCleared.push({ kind: "person", id: String(user.uuid), slots: result.cleared });
                    }'''

# The lock read needs the colleague's own settings and site, and the SELECT that
# C7 wrote does not fetch them. Widened here so the decision is asked about the
# right person rather than about the company alone.
OLD_SELECT = '''                        SELECT uuid, first_name, last_name, extension, call_forwarding
                        FROM users
                        WHERE company_uuid = :company_uuid
                            AND uuid <> :exclude_uuid'''

NEW_SELECT = '''                        SELECT uuid, first_name, last_name, extension, call_forwarding, settings, site_uuid
                        FROM users
                        WHERE company_uuid = :company_uuid
                            AND uuid <> :exclude_uuid'''

EDITS = [
    ("require the write guard and wire the lock answer to the field guard", OLD_REQUIRE, NEW_REQUIRE),
    ("read the colleague's own settings and office, so the lock is asked about them",
     OLD_SELECT, NEW_SELECT),
    ("record a locked routing rewrite beside the write, never instead of it", OLD_LOOP, NEW_LOOP),
]


def main():
    args = kit.build_parser(__doc__).parse_args()
    target = os.path.join(args.root, REL)
    if os.path.isfile(target) and not args.rollback and MARKER not in kit.read(target):
        text = kit.read(target)
        current = kit.md5_of(target)
        # ORDERING FIRST, md5 second: "you ran these in the wrong order" is a
        # different answer from "these are not my bytes", and a deploy script
        # must be able to tell them apart without reading English.
        where = ""
        if current == LIVE_MD5:
            where = "\nThese are the ORIGINAL live bytes (%s)." % LIVE_MD5
        elif current in POST_C7_ONLY_MD5:
            where = "\nThese are the post-C7 bytes (%s, %s)." % (current, POST_C7_ONLY_MD5[current])
        if C7_MARKER not in text:
            print("REFUSING: %s is not in this file, so c7-delete-keeps-routing\n"
                  "has not been applied. This patcher's anchor is cut from C7's OUTPUT -\n"
                  "C7 re-orders the whole delete block - so there is nothing here for it\n"
                  "to attach to yet.%s\n"
                  "ORDER: c7-delete-keeps-routing/patch_c7_delete_keeps_routing.py,\n"
                  "then patch_c6b_user_controller.py, then this one." % (C7_MARKER, where))
            return 3
        if C6B_FIELD_MARKER not in text:
            print("REFUSING: %s is not in this file, so patch_c6b_user_controller.py\n"
                  "has not been applied. This patcher reuses the field guard's deps\n"
                  "builder (c6bDeps) that it installs.%s\n"
                  "ORDER: c7-delete-keeps-routing FIRST (RC2 section 3 Step 5b), then\n"
                  "patch_c6b_user_controller.py, then this one." % (C6B_FIELD_MARKER, where))
            return 3
    return kit.run(args, marker=MARKER, rel_path=REL, known_md5=KNOWN_MD5,
                   edits=EDITS, backup_tag="c6b-routing", needs_guard=True,
                   guard_source=GUARD_SOURCE)


if __name__ == "__main__":
    raise SystemExit(main())
