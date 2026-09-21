#!/usr/bin/env python3
"""C10 follow-on — the nightly purge reads a contact centre's OWN retention.

WHERE THIS SITS IN THE CHAIN. READ THIS FIRST.

This patcher runs AFTER `c10-voicemail-levels/patchers/
patch_default_api_retention_sweep.py` and pins that package's POST-patch md5.
It is not a replacement for C10 and it will not run without it.

    original on 181 (21 Sep 2026)   a5a6899d99ba40c902a0b7999b9c4db6
    after C10's retention patcher   f23492674a7a32f2294b4db78d8e8cc1   <- pinned

Reading the ORIGINAL md5 is not "wrong file", it is "C10 has not been applied
yet", and the refusal says so with the command to run. Reading anything else is
refused outright. There is no override flag, because a blanket override is how
a package gets applied on top of bytes nobody has looked at.

It also requires `dist/services/voicemailRetentionRules.js` to be present and to
be a rules module C10 installs (see C10_RULES_MD5S below), because every
decision below delegates to it.

WHAT IT CHANGES, AND WHY

C10's own module header says:

    "Groups: the tenant's own ring_groups. A contact centre's queue lives in
     MongoDB and is not read here; its mailbox therefore resolves at the office
     or company level until that reader is added."

So today a company CAN say "the contact centre keeps messages for a year" and
the sweep cannot see it. This adds the reader:

  1. installs `dist/services/queueMailboxRetention.js` (a new file);
  2. reads the `queues` collection ONCE per company, beside C10's four queries -
     `models/QueueModel.js` on 181, mongoose model "queues", carrying
     company_uuid, extension, site_uuid and a settings object of the same shape
     `ring_groups.settings` has;
  3. folds a queue in as the level below the office, so there is ONE precedence
     order and not a second one: company, office, department OR CONTACT CENTRE,
     person, with a company or office lock stopping everything below it;
  4. includes queue rules in the SELECTION cutoff, because a contact centre that
     keeps LESS than the company would never reach the batch otherwise;
  5. reports the deciding level as `contact_centre` rather than `group`, since
     those are different things to whoever reads the report.

CALL RECORDINGS ARE UNTOUCHED, exactly as under C10.

FAIL SAFE - NEVER PURGE ON UNCERTAINTY

MongoDB is a second database and can be down while MySQL is up. When it cannot
be read:

  - a mailbox that IS a known person or ring group resolves normally. Mongo has
    nothing to say about it, so holding it would be superstition.
  - ANY OTHER mailbox might be a contact centre and nobody can say whose it is.
    It is treated as carrying the LONGER of the office and company retention and
    it is NOT PURGED THIS RUN, with the reason logged per mailbox.

A message deleted because a database was briefly down cannot be brought back,
and the run that skipped it happens again in twenty-four hours.

DRY RUN IS STILL THE DEFAULT AND STAYS ACCURATE

`RETENTION_SWEEP_MODE` on 181 is `dry-run` (.env:107, read 21 Sep 2026). The
report says what WOULD be purged per mailbox with the level that decided, and
what would be KEPT and why - including every fail-safe skip.

SAFETY: --check default, backup in the same operation as --apply, two-phase
--rollback, idempotent, foreign file refused.

NOTHING HERE HAS BEEN RUN ON ANY HOST. Deploy is not approved, and this job must
never be run by hand.
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _patchkit as kit  # noqa: E402

MARKER = "MCM_C6_QUEUE_RETENTION"
REL = "dist/services/RetentionSweepService.js"
RULES_REL = "dist/services/voicemailRetentionRules.js"
QUEUE_REL = "dist/services/queueMailboxRetention.js"

# One entry per POSITION IN THE CHAIN. C10's audit fixes (build/c10-audit-fixes
# -20260921) changed what its retention patcher writes, so the single pin below
# was a photograph of a file that had already moved. Both are NAMED; neither
# replaces the other. Re-cut on deploy day: scripts/recut-pins-for-deploy-day.md.
KNOWN_MD5 = {
    "f23492674a7a32f2294b4db78d8e8cc1":
        "after C10's retention patcher, as measured before its audit fixes",
    "f0ab7a38c5f7c4330a054e0b45ddf961":
        "after C10's retention patcher as it ships in RC2, over 181's 21 Sep bytes",
}
ORIGINAL_MD5 = "a5a6899d99ba40c902a0b7999b9c4db6"  # 181, before C10
# The rules module C10 INSTALLS. Same story: C10's audit fixes rewrote it.
C10_RULES_MD5S = {
    "442e9d254a46e93aef2866670e42dc49":
        "C10's rules module before its audit fixes",
    "7987759224da77813ec04901128988f5":
        "C10's rules module as it ships in RC2",
}

HERE = os.path.dirname(os.path.abspath(__file__))
QUEUE_SOURCE = os.path.join(HERE, "..", "src", "queueMailboxRetention.js")

# ---- 1. require the reader, beside C10's own require -----------------------
OLD_REQUIRE = 'const voicemailRetentionRules_1 = require("../services/voicemailRetentionRules");'
NEW_REQUIRE = OLD_REQUIRE + '''
/* ''' + MARKER + ''': the contact-centre reader. Everything it decides
   delegates to the C10 module above, which is passed to it rather than
   required, so the two can never drift into two precedence orders. */
const queueMailboxRetention_1 = require("../services/queueMailboxRetention");
const QueueModel_1 = require("../models/QueueModel");'''

# ---- 2. read the queues once, right after C10's own snapshot ---------------
OLD_LOAD = '''        c10Snapshot = yield voicemailRetentionRules_1.loadCompanyRules(company, db, database_1.sequelize, policies, sequelize_1.QueryTypes);'''

NEW_LOAD = '''        c10Snapshot = yield voicemailRetentionRules_1.loadCompanyRules(company, db, database_1.sequelize, policies, sequelize_1.QueryTypes);
        /* ''' + MARKER + ''': one more read, beside C10's four. A company with
           no contact centres gets an empty map, which is not a failure. A read
           that FAILS sets queuesUnreadable, and every mailbox that might be a
           contact centre is then kept and skipped rather than guessed at. */
        const c6QueueLoad = yield queueMailboxRetention_1.loadQueueRules(company, (QueueModel_1.default || QueueModel_1), voicemailRetentionRules_1);
        c10Snapshot = queueMailboxRetention_1.mergeQueues(c10Snapshot, c6QueueLoad);
        if (c6QueueLoad.unreadable) {
            console.error(`retentionSweep: [${company.db_name}] contact-centre rules unreadable (${c6QueueLoad.unreadable}); those mailboxes are kept and skipped this run.`);
        }'''

# ---- 3. the selection cutoff has to see a contact centre that keeps LESS ---
OLD_CUTOFF = '''            ? voicemailRetentionRules_1.selectionCutoff(c10Snapshot, now)'''

NEW_CUTOFF = '''            ? queueMailboxRetention_1.selectionCutoff(c10Snapshot, voicemailRetentionRules_1, now) /* ''' + MARKER + ''' */'''

# ---- 4. judge each row with the contact centre consulted ------------------
OLD_VERDICT = '''                verdicts.set(row.id, voicemailRetentionRules_1.shouldPurge(row, voicemailRetentionRules_1.levelsForMailbox(c10Snapshot, row.vm_target_extension), voicemailRetentionRules_1.holdForMailbox(c10Snapshot, row.vm_target_extension), now));'''

NEW_VERDICT = '''                /* ''' + MARKER + ''': delegates to C10 for everything C10 can
                   already answer, and takes over only for a mailbox that is
                   neither a person nor a ring group. */
                verdicts.set(row.id, queueMailboxRetention_1.shouldPurge(row, c10Snapshot, voicemailRetentionRules_1, now));'''

EDITS = [
    ("require the contact-centre reader", OLD_REQUIRE, NEW_REQUIRE),
    ("read the queues once per company", OLD_LOAD, NEW_LOAD),
    ("select on a contact centre that keeps less", OLD_CUTOFF, NEW_CUTOFF),
    ("judge each message with its contact centre", OLD_VERDICT, NEW_VERDICT),
]


def main():
    args = kit.build_parser(__doc__).parse_args()
    target = os.path.join(args.root, REL)
    rules = os.path.join(args.root, RULES_REL)

    if os.path.isfile(target) and kit.md5_of(target) == ORIGINAL_MD5:
        print(
            "REFUSING: this is the ORIGINAL sweep, md5 %s.\n"
            "This package is a follow-on to c10-voicemail-levels, not a\n"
            "replacement for it. Apply\n"
            "  c10-voicemail-levels/patchers/patch_default_api_retention_sweep.py --apply\n"
            "first; the file then reads %s and this patcher will run."
            % (ORIGINAL_MD5, KNOWN_MD5)
        )
        return 3

    if not args.rollback:
        if not os.path.isfile(rules):
            print(
                "REFUSING: %s is not installed.\n"
                "Every decision here delegates to it. Apply C10 first." % rules
            )
            return 3
        rules_md5 = kit.md5_of(rules)
        allowed_rules = kit.md5_set(C10_RULES_MD5S)
        if rules_md5 not in allowed_rules:
            print("REFUSING: %s has md5 %s, which is not a rules module C10 installs." % (rules, rules_md5))
            for known, why in allowed_rules.items():
                print("  %s  %s" % (known, why))
            print(
                "This patcher delegates to that exact file; a different one means\n"
                "the precedence order it assumes is no longer the one in force."
            )
            return 3

    return kit.run(
        args,
        marker=MARKER,
        rel_path=REL,
        known_md5=KNOWN_MD5,
        edits=EDITS,
        backup_tag="c6-queue-retention",
        needs_guard=False,
        guard_source=None,
        extra_files=[(QUEUE_SOURCE, QUEUE_REL)],
    )


if __name__ == "__main__":
    raise SystemExit(main())
