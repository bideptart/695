#!/usr/bin/env python3
"""C10 — the nightly voicemail purge asks each message's OWN mailbox.

WHAT IT CHANGES, AND WHY

`dist/services/RetentionSweepService.js` on 181 (read 21 September 2026,
md5 a5a6899d99ba40c902a0b7999b9c4db6) runs one rule per company:

    :193  sweepCompany      -> readCompanyPolicies(db)
    :198  retentionRuleFrom -> company_policies.data_retention[kind]
    :199  cutoffFor         -> one cutoff for every mailbox in the company
    :207  SELECT ... FROM call_history WHERE ... start_stamp < :cutoff
    :202  legalHoldFor      -> one hold for the whole company

§9.4: "a company-wide value with no office, department or person level beneath
it. Today a company cannot say 'the contact centre keeps messages for a year,
everyone else for thirty days.'"

This patch, for VOICEMAILS ONLY:
  1. installs `dist/services/voicemailRetentionRules.js` (a new file);
  2. reads the whole company's rules and holds ONCE per sweep — four queries,
     not four per message;
  3. selects on the SHORTEST retention anybody has set, because the company's
     own cutoff cannot see a level below it that keeps less;
  4. adds `vm_target_extension` to the SELECT, which is the only mailbox key
     this platform has;
  5. judges each row against its own mailbox, and RECORDS every skip with its
     reason, in the summary and in `retention_sweep_log`;
  6. honours a per-mailbox legal hold as well as the company one.

CALL RECORDINGS ARE UNTOUCHED. The `call_recordings` kind takes exactly the path
it takes today, including its own company-wide `legalHoldFor` check. One kind
changes; the other is byte-for-byte the same decision.

FAIL CLOSED, EVERYWHERE

Anything unreadable becomes a company-wide hold for voicemails. Since the audit
(D-13, D-3) "unreadable" is much wider than it was: ONLY ER_NO_SUCH_TABLE on a
RULE table is tolerated as "nothing set". An unknown column, a timeout, an
access-denied, or a missing HOLD table all hold instead, and the reason is
printed. The existing comment on `legalHoldFor` is the rule this follows —
"Deleting something under a hold is the one mistake this job must not make."

DRY RUN IS STILL THE DEFAULT, AND IS NOW USEFUL

`RETENTION_SWEEP_MODE` on 181 is `dry-run` (`.env:107`), so this job deletes
nothing today. The patched dry-run reports what WOULD be purged per mailbox and
what it would KEEP and why, which is the report somebody needs before that
setting is ever changed.

WHAT THIS DOES NOT DO

A contact centre's queue lives in MongoDB and is not read here, so a queue
mailbox resolves at the office or company level until that reader is added.
`ring_groups` (departments) and `users` (people) ARE read — at the columns that
exist. The first cut of this package selected `ring_groups.settings` and
`ring_groups.site_uuid`, and NEITHER column exists in any of the 83 tenant
schemas on 181 (AUDIT D-13). The department rung now reads
`forward_call_actions` and `site`, both confirmed present in all 83. This is
stated in the module header too, not only here.

THE HOLD TABLES DO NOT EXIST YET. `retention_policies` and
`voicemail_legal_holds` are absent from every schema on 181. Until
`migrations/2026-09-21-voicemail-holds.sql` is deployed, this patch HOLDS every
company's voicemails rather than purging them under a hold nobody can read. That
is deliberate and it is what the dry-run report will say.

SAFETY

  --check     THE DEFAULT. Reads, reports, writes nothing.
  --apply     writes the backup in the same operation as the change.
  --rollback  restores the newest backup and verifies its md5 first.

Idempotent. Refuses any file it was not written for.

NOTHING HERE HAS BEEN RUN ANYWHERE. Deploy is not approved, and this job must
never be run by hand.
"""

import argparse
import hashlib
import os
import shutil
import subprocess
import time

# Nothing this script runs may leave a file under the target, so no
# interpreter it starts writes bytecode either. --check promises no write.
os.environ.setdefault("PYTHONDONTWRITEBYTECODE", "1")

MARKER = "MCM_C10_RETENTION_PER_MAILBOX"

DEFAULT_ROOT = "/var/www/prod/default-api"
SERVICE = "dist/services/RetentionSweepService.js"
RULES = "dist/services/voicemailRetentionRules.js"

KNOWN_MD5 = "a5a6899d99ba40c902a0b7999b9c4db6"

HERE = os.path.dirname(os.path.abspath(__file__))
RULES_SOURCE = os.path.join(HERE, "..", "src", "voicemailRetentionRules.js")


OLD_REQUIRE = 'const MediaApiService_1 = require("../services/MediaApiService");'
NEW_REQUIRE = (
    OLD_REQUIRE
    + '\n/* ' + MARKER + ' */\n'
    + 'const voicemailRetentionRules_1 = require("../services/voicemailRetentionRules");'
)

OLD_POLICIES = '''    const policies = yield (0, exports.readCompanyPolicies)(db);
    const apply = summary.mode === "apply";'''

NEW_POLICIES = '''    const policies = yield (0, exports.readCompanyPolicies)(db);
    /* ''' + MARKER + ''': one read of the whole company's rules and holds, so a
       200-row batch costs four queries rather than eight hundred. Anything that
       cannot be read becomes a hold - the same fail-closed legalHoldFor has. */
    let c10Snapshot;
    try {
        c10Snapshot = yield voicemailRetentionRules_1.loadCompanyRules(company, db, database_1.sequelize, policies, sequelize_1.QueryTypes);
        /* AUDIT D-3. The company hold is read through a VOICEMAIL-ONLY reader
           that answers held / clear / unknown. `legalHoldFor` returns false when
           retention_policies is missing, and that table exists in no schema on
           181, so "no hold" there means "nobody could look". Call recordings
           still take `legalHoldFor` exactly as they do today. */
        const c10Hold = yield voicemailRetentionRules_1.companyHoldState(company, database_1.sequelize, sequelize_1.QueryTypes);
        if (c10Hold.state === "unknown") {
            c10Snapshot.unreadable.push(c10Hold.reason);
        }
        if (c10Hold.state === "held") {
            c10Snapshot.companyHold = { scope: "company", mailbox: null, reason: "company legal hold" };
        }
        else if (c10Snapshot.unreadable.length) {
            console.error(`retentionSweep: [${company.db_name}] could not read ${c10Snapshot.unreadable.join("; ")}; holding voicemails.`);
            c10Snapshot.companyHold = { scope: "company", mailbox: null, reason: `not purging, nothing read this in full: ${c10Snapshot.unreadable.join("; ")}` };
        }
    }
    catch (error) {
        console.error(`retentionSweep: [${company.db_name}] per-mailbox rules failed, holding voicemails:`, (error === null || error === void 0 ? void 0 : error.message) || error);
        c10Snapshot = voicemailRetentionRules_1.heldSnapshot("rules unreadable");
    }
    const apply = summary.mode === "apply";'''

OLD_SELECT = '''        const rule = (0, exports.retentionRuleFrom)(policies, kind);
        const cutoff = (0, exports.cutoffFor)(rule, now);
        if (!cutoff)
            continue;
        if (yield (0, exports.legalHoldFor)(company.uuid, kind)) {
            summary.held += 1;
            summary.details.push(`[${company.db_name}] ${kind}: legal hold, nothing removed`);
            continue;
        }
        const rows = (yield db.query("SELECT id, xml_cdr_uuid, recording_file, transcript_file, start_stamp FROM call_history " +
            "WHERE recording_file IS NOT NULL AND recording_file <> '' AND is_voicemail = :vm " +
            "AND start_stamp IS NOT NULL AND start_stamp < :cutoff ORDER BY id ASC LIMIT :limit", {
            replacements: { vm: kind === "voicemails" ? 1 : 0, cutoff, limit: batchSize() },
            type: sequelize_1.QueryTypes.SELECT,
        }));
        summary.scanned += rows.length;
        if (!rows.length)
            continue;
        if (!apply) {
            summary.details.push(`[${company.db_name}] ${kind} (${describeRule(rule)}): would remove ${rows.length} file(s) older than ${cutoff.toISOString()} - e.g. ${rows
                .slice(0, 3)
                .map((r) => r.recording_file)
                .join(", ")}`);
            continue;
        }'''

NEW_SELECT = '''        const rule = (0, exports.retentionRuleFrom)(policies, kind);
        /* ''' + MARKER + ''': voicemails are resolved per mailbox. Call
           recordings take exactly the company-wide path they take today. */
        const perMailbox = kind === "voicemails";
        if (perMailbox && c10Snapshot.companyHold) {
            summary.held += 1;
            summary.details.push(`[${company.db_name}] ${kind}: ${c10Snapshot.companyHold.reason}, nothing removed`);
            continue;
        }
        /* The company's own cutoff cannot see a level below it that keeps LESS,
           so those messages would never reach the batch. Selecting on the
           shortest retention anybody set is the smallest change that cannot
           miss one; each row is then judged against its own mailbox. */
        const cutoff = perMailbox
            ? voicemailRetentionRules_1.selectionCutoff(c10Snapshot, now)
            : (0, exports.cutoffFor)(rule, now);
        if (!cutoff)
            continue;
        if (!perMailbox && (yield (0, exports.legalHoldFor)(company.uuid, kind))) {
            summary.held += 1;
            summary.details.push(`[${company.db_name}] ${kind}: legal hold, nothing removed`);
            continue;
        }
        const rows = (yield db.query("SELECT id, xml_cdr_uuid, recording_file, transcript_file, start_stamp" +
            (perMailbox ? ", vm_target_extension" : "") +
            " FROM call_history " +
            "WHERE recording_file IS NOT NULL AND recording_file <> '' AND is_voicemail = :vm " +
            "AND start_stamp IS NOT NULL AND start_stamp < :cutoff ORDER BY id ASC LIMIT :limit", {
            replacements: { vm: kind === "voicemails" ? 1 : 0, cutoff, limit: batchSize() },
            type: sequelize_1.QueryTypes.SELECT,
        }));
        summary.scanned += rows.length;
        if (!rows.length)
            continue;
        /* Each row against ITS OWN mailbox. A skip is never silent: the reason
           goes in the summary, and below into retention_sweep_log. */
        const verdicts = new Map();
        if (perMailbox) {
            rows.forEach((row) => {
                verdicts.set(row.id, voicemailRetentionRules_1.shouldPurge(row, voicemailRetentionRules_1.levelsForMailbox(c10Snapshot, row.vm_target_extension), voicemailRetentionRules_1.holdForMailbox(c10Snapshot, row.vm_target_extension), now));
            });
        }
        const due = perMailbox ? rows.filter((row) => verdicts.get(row.id).purge) : rows;
        const keptRows = perMailbox ? rows.filter((row) => !verdicts.get(row.id).purge) : [];
        if (keptRows.length) {
            summary.held += keptRows.length;
            summary.details.push(`[${company.db_name}] ${kind}: ${keptRows.length} kept - ` + keptRows
                .slice(0, 3)
                .map((row) => `${row.recording_file} (${verdicts.get(row.id).reason})`)
                .join("; "));
        }
        if (!apply) {
            summary.details.push(`[${company.db_name}] ${kind} (${perMailbox ? "per mailbox" : describeRule(rule)}): would remove ${due.length} file(s) of ${rows.length} scanned` + (due.length ? ` - e.g. ${due
                .slice(0, 3)
                .map((r) => `${r.recording_file} (${perMailbox ? verdicts.get(r.id).source + ":" + voicemailRetentionRules_1.describeRule(verdicts.get(r.id).rule) : describeRule(rule)})`)
                .join(", ")}` : ""));
            continue;
        }
        if (!due.length)
            continue;'''

OLD_LOOP = '''        let removed = 0;
        for (const row of rows) {'''

NEW_LOOP = '''        let removed = 0;
        for (const row of due) { /* ''' + MARKER + ''' */'''

OLD_RULE_COLUMN = '''                    rule: describeRule(rule),'''

NEW_RULE_COLUMN = '''                    /* ''' + MARKER + ''': the rule that actually applied to THIS
                       message's mailbox, and the level that set it. */
                    rule: perMailbox
                        ? `${verdicts.get(row.id).source}:${voicemailRetentionRules_1.describeRule(verdicts.get(row.id).rule)}`.slice(0, 40)
                        : describeRule(rule),'''

OLD_TAIL = '''        summary.details.push(`[${company.db_name}] ${kind} (${describeRule(rule)}): removed ${removed} of ${rows.length} older than ${cutoff.toISOString()}`);'''

NEW_TAIL = '''        summary.details.push(`[${company.db_name}] ${kind} (${perMailbox ? "per mailbox" : describeRule(rule)}): removed ${removed} of ${due.length} due, ${rows.length} scanned`); /* ''' + MARKER + ''' */'''

EDITS = [
    ("require the per-mailbox rules", OLD_REQUIRE, NEW_REQUIRE),
    ("read the company's rules once", OLD_POLICIES, NEW_POLICIES),
    ("select on the shortest rule and judge per mailbox", OLD_SELECT, NEW_SELECT),
    ("remove only what is due", OLD_LOOP, NEW_LOOP),
    ("log the rule that actually applied", OLD_RULE_COLUMN, NEW_RULE_COLUMN),
    ("count what was due, not what was scanned", OLD_TAIL, NEW_TAIL),
]


def md5_of(path):
    with open(path, "rb") as handle:
        return hashlib.md5(handle.read()).hexdigest()


def read(path):
    with open(path, "r", encoding="utf-8") as handle:
        return handle.read()


def node_check(path):
    result = subprocess.run(["node", "--check", path], capture_output=True, text=True)
    return result.returncode == 0, (result.stderr or result.stdout).strip()


def patched_text(original):
    out = original
    for name, old, new in EDITS:
        if old not in out:
            raise SystemExit(
                "REFUSING: anchor not found for '%s'.\n"
                "This patcher was written for the bytes deployed on 181 on 21 Sep 2026\n"
                "(md5 %s). The file has moved on; re-read it and re-cut the anchors."
                % (name, KNOWN_MD5)
            )
        if out.count(old) != 1:
            raise SystemExit("REFUSING: anchor for '%s' appears %d times, expected once."
                             % (name, out.count(old)))
        out = out.replace(old, new, 1)
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--root", default=DEFAULT_ROOT, help="default-api install root")
    parser.add_argument("--apply", action="store_true",
                        help="write the change (default is --check)")
    parser.add_argument("--rollback", action="store_true", help="restore the newest backup")
    args = parser.parse_args()

    service = os.path.join(args.root, SERVICE)
    rules = os.path.join(args.root, RULES)

    if not os.path.isfile(service):
        raise SystemExit("REFUSING: %s does not exist." % service)

    if args.rollback:
        return rollback(service, rules)

    current = read(service)
    current_md5 = md5_of(service)
    already = MARKER in current

    print("file    %s" % service)
    print("md5     %s" % current_md5)
    print("marker  %s" % ("present — already patched" if already else "absent"))

    if already:
        print("\nNothing to do. A second run is a no-op, which is the point.")
        return 0

    if current_md5 != KNOWN_MD5:
        """Exit 3, not 1: "this is not the file I was written for" is a
        different answer from "I broke", and a deploy script has to be able to
        tell them apart without reading English."""
        print(
            "REFUSING: this file's md5 is %s, not the %s this patcher was written\n"
            "for. Read the live bytes again and re-cut the anchors rather than\n"
            "forcing a patch onto a file nobody has looked at."
            % (current_md5, KNOWN_MD5)
        )
        return 3

    if not os.path.isfile(RULES_SOURCE):
        raise SystemExit("REFUSING: %s is missing from this package." % RULES_SOURCE)

    new_text = patched_text(current)

    print("\n%d edits resolve cleanly." % len(EDITS))
    for name, _, _ in EDITS:
        print("  - %s" % name)
    print("new file %s" % rules)

    if not args.apply:
        print("\n--check only. Nothing was written. Re-run with --apply to change the file.")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-c10-retention-%s" % (service, stamp)

    shutil.copy2(service, backup)
    print("\nbackup  %s  (md5 %s)" % (backup, md5_of(backup)))

    tmp = service[: -len(".js")] + ".c10-tmp.js"
    with open(tmp, "w", encoding="utf-8") as handle:
        handle.write(new_text)
    ok, message = node_check(tmp)
    if not ok:
        os.remove(tmp)
        raise SystemExit("REFUSING: the patched sweep does not parse.\n%s" % message)
    os.replace(tmp, service)

    os.makedirs(os.path.dirname(rules), exist_ok=True)
    shutil.copy2(RULES_SOURCE, rules)
    ok, message = node_check(rules)
    if not ok:
        shutil.copy2(backup, service)
        os.remove(rules)
        raise SystemExit("REFUSING: voicemailRetentionRules.js does not parse; the sweep was put back.\n%s"
                         % message)

    print("patched %s  (md5 %s)" % (service, md5_of(service)))
    print("wrote   %s  (md5 %s)" % (rules, md5_of(rules)))
    print("\nNOT RELOADED, AND STILL IN DRY RUN. RETENTION_SWEEP_MODE on 181 is\n"
          "`dry-run`; leave it that way and read the report before anyone changes it.")
    return 0


def rollback(service, rules):
    directory = os.path.dirname(service)
    prefix = os.path.basename(service) + ".bak-c10-retention-"
    backups = sorted(name for name in os.listdir(directory) if name.startswith(prefix))
    if not backups:
        raise SystemExit("REFUSING: no backup of this patch exists in %s." % directory)

    newest = os.path.join(directory, backups[-1])
    print("restoring %s" % newest)
    print("md5       %s" % md5_of(newest))

    """PHASE ONE: the backup is the file this patcher replaced, or nothing is
    restored. Checked before a single byte moves."""
    backup_md5 = md5_of(newest)
    if backup_md5 != KNOWN_MD5:
        print(
            "REFUSING: that backup's md5 is not %s, so it is not the file this\n"
            "patcher replaced. Restoring it would install bytes nobody checked."
            % KNOWN_MD5
        )
        return 3

    if MARKER not in read(service):
        print("note: the live file does not carry %s — it may already be rolled back." % MARKER)

    shutil.copy2(newest, service)
    if os.path.isfile(rules):
        os.remove(rules)
        print("removed   %s" % rules)
    print("restored  %s  (md5 %s)" % (service, md5_of(service)))
    """PHASE TWO: what is on disk now is what the backup held, and the
    marker this patch wrote is gone. A rollback that leaves the marker
    behind makes the next --apply a silent no-op."""
    restored_md5 = md5_of(service)
    if restored_md5 != backup_md5:
        print("REFUSING TO CLAIM SUCCESS: the restored file is %s, not the backup's %s."
              % (restored_md5, backup_md5))
        return 3
    if MARKER in read(service):
        print("REFUSING TO CLAIM SUCCESS: %s is still in the file." % MARKER)
        return 3
    print("\nNOT RELOADED. The process is still running the patched code until\n"
          "somebody restarts it.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
