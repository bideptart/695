#!/usr/bin/env python3
"""C5 D-5 — number assignment reads the policy before it writes a governed value.

WHAT IT CHANGES, AND WHY

`dist/controllers/DID/DidController.js:258` on 181 (`assignPoolNumberToPerson`)
writes two homes of a governed value with no policy read at all:

    yield User_1.default.update(
        { caller_id: sanitizeNumber, call_forwarding: updated_call_forwarding },
        { where: { uuid: findUser.uuid } });

`caller_id` and `call_forwarding.outgoing_calls.default_caller_id` are both
declared homes of `display_number` in the C5 feature table, and `display_number`
is lockable. So a company can lock the number a person shows, and assigning them
a number changes it anyway, silently.

THIS DOES NOT REFUSE THE WRITE. Assigning a number is an admin action and the
admin is the one who set the lock; refusing it would break number management for
the people most likely to be using it. What it does is make the write STOP BEING
SILENT: when the lock is in force and the value would actually change, an audit
entry is recorded first, naming the person, the old value, the new value and the
lock. `AuditLogService.record` never throws (its own header says so), and a
policy read that fails is logged and the assignment goes ahead — the fail-open
this codebase already has everywhere else.

THE OTHER NINE. This is one of TEN writers of `users.caller_id` in the live
dist. The sweep is checked in at `live/user-record-writers.json` and the other
nine are declared `unaudited` in `src/lib/settings-features.ts` and pinned by
name in `tests/settings-features-test.cjs`. They are NOT fixed here.

SAFETY

  --check     THE DEFAULT. Reads, reports, writes nothing.
  --apply     writes the backup in the same operation as the change.
  --rollback  restores the newest backup and verifies its md5 first.

Idempotent: a second --apply finds the marker and does nothing. It refuses any
file it was not written for.

NOTHING HERE HAS BEEN RUN ANYWHERE. Deploy is not approved.
"""

import argparse
import hashlib
import os
import shutil
import subprocess
import sys
import time

MARKER = "C5_DID_CALLER_ID_POLICY"

DEFAULT_ROOT = "/var/www/prod/default-api"
TARGET = "dist/controllers/DID/DidController.js"

# md5 of DidController.js as deployed, read from 181 on 21 September 2026
# (2170 lines, 119358 bytes).
KNOWN_MD5 = "dc6853b4626485df58c47b2fa57bf53f"

HERE = os.path.dirname(os.path.abspath(__file__))


# --------------------------------------------------------------------------
# The edits, as (name, exact text to find, replacement).
# --------------------------------------------------------------------------

OLD_REQUIRE = 'const numberOwner_1 = require("../../lib/numberOwner");'
NEW_REQUIRE = OLD_REQUIRE + '''
/* ''' + MARKER + ''' */
const settingsResolver_1 = require("../../services/settingsResolver");
const CompanyPolicyService_1 = __importDefault(require("../../services/CompanyPolicyService"));
const AuditLogService_1 = __importDefault(require("../../services/AuditLogService"));'''

OLD_ASSIGN = '''const assignPoolNumberToPerson = (findDid, findUser, sanitizeNumber, forceCallerId) => __awaiter(void 0, void 0, void 0, function* () {
    yield DIDNumber_1.default.update({
        user_uuid: findUser.uuid,
        site_uuid: findUser?.site_uuid,
        forward_call_actions: defaultInboundRouting(personHandling(findUser)),
        type: "F",
    }, { where: { uuid: findDid.uuid } });
    if (findUser?.caller_id == null || findUser?.caller_id == "" || forceCallerId) {
        let updated_call_forwarding = findUser?.call_forwarding && typeof findUser.call_forwarding === "object"
            ? findUser.call_forwarding
            : {};
        updated_call_forwarding.outgoing_calls = { ...(updated_call_forwarding.outgoing_calls ?? {}), default_caller_id: sanitizeNumber };
        yield User_1.default.update({ caller_id: sanitizeNumber, call_forwarding: updated_call_forwarding }, { where: { uuid: findUser.uuid } });
    }
});'''

NEW_ASSIGN = '''/* ''' + MARKER + ''': `caller_id` and
   `call_forwarding.outgoing_calls.default_caller_id` are both homes of the
   governed `display_number` rule. This is an ADMIN action, so it is allowed to
   change them — but it must not do it silently while a lock is in force. Called
   before the write, never instead of it. Never throws. */
const noteLockedCallerIdChange = (auth, findUser, sanitizeNumber) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        if (!auth || !auth.company_uuid)
            return;
        const before = String(findUser?.caller_id ?? "");
        const after = String(sanitizeNumber ?? "");
        if (before === after)
            return;
        const policy = yield CompanyPolicyService_1.default.readPolicy(auth);
        if (!policy || policy.source === "none")
            return;
        if (settingsResolver_1.lockedFieldsIn(policy.settings).indexOf("display_number") === -1)
            return;
        yield AuditLogService_1.default.record({
            company_uuid: auth.company_uuid,
            actor_uuid: auth.uuid ?? null,
            actor_role: auth.role ?? null,
            acting_for_uuid: null,
            client_ip: null,
        }, {
            action: "number.assign.locked_caller_id",
            entity_type: "user",
            entity_uuid: findUser?.uuid ?? null,
            summary: "Assigning a number changed a Default Caller ID that the company has locked.",
            changes: { caller_id: { from: before || null, to: after || null } },
        });
    }
    catch (policyError) {
        console.error("didCallerIdPolicy: could not record a locked caller-id change; the assignment went ahead.", policyError?.message || policyError);
    }
});
const assignPoolNumberToPerson = (findDid, findUser, sanitizeNumber, forceCallerId, auth = null) => __awaiter(void 0, void 0, void 0, function* () {
    yield DIDNumber_1.default.update({
        user_uuid: findUser.uuid,
        site_uuid: findUser?.site_uuid,
        forward_call_actions: defaultInboundRouting(personHandling(findUser)),
        type: "F",
    }, { where: { uuid: findDid.uuid } });
    if (findUser?.caller_id == null || findUser?.caller_id == "" || forceCallerId) {
        let updated_call_forwarding = findUser?.call_forwarding && typeof findUser.call_forwarding === "object"
            ? findUser.call_forwarding
            : {};
        updated_call_forwarding.outgoing_calls = { ...(updated_call_forwarding.outgoing_calls ?? {}), default_caller_id: sanitizeNumber };
        /* ''' + MARKER + ''' */
        yield noteLockedCallerIdChange(auth, findUser, sanitizeNumber);
        yield User_1.default.update({ caller_id: sanitizeNumber, call_forwarding: updated_call_forwarding }, { where: { uuid: findUser.uuid } });
    }
});'''

# Both call sites sit inside a controller method whose request parameter is
# named `req` (assignNumbers(req, res) at 935-ish and assignDid(req, res)),
# checked on 181 rather than assumed.
OLD_CALL_BULK = 'yield assignPoolNumberToPerson(spareDid, spareUser, spareSanitized, false);'
NEW_CALL_BULK = 'yield assignPoolNumberToPerson(spareDid, spareUser, spareSanitized, false, req.auth); /* ' + MARKER + ' */'

OLD_CALL_SINGLE = 'yield assignPoolNumberToPerson(findDid, findUser, sanitizeNumber, type === "re-assign");'
NEW_CALL_SINGLE = 'yield assignPoolNumberToPerson(findDid, findUser, sanitizeNumber, type === "re-assign", req.auth); /* ' + MARKER + ' */'

EDITS = [
    ("require the resolver, the policy service and the audit log", OLD_REQUIRE, NEW_REQUIRE),
    ("read the policy before writing the caller id", OLD_ASSIGN, NEW_ASSIGN),
    ("pass the caller through, bulk assignment", OLD_CALL_BULK, NEW_CALL_BULK),
    ("pass the caller through, single assignment", OLD_CALL_SINGLE, NEW_CALL_SINGLE),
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
                "(md5 %s). Re-read the file and re-cut the anchors." % (name, KNOWN_MD5)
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
    parser.add_argument("--apply", action="store_true", help="write the change (default is --check)")
    parser.add_argument("--rollback", action="store_true", help="restore the newest backup")
    args = parser.parse_args()

    target = os.path.join(args.root, TARGET)
    if not os.path.isfile(target):
        raise SystemExit("REFUSING: %s does not exist." % target)

    if args.rollback:
        return rollback(target)

    current = read(target)
    current_md5 = md5_of(target)
    already = MARKER in current

    print("file    %s" % target)
    print("md5     %s" % current_md5)
    print("marker  %s" % ("present — already patched" if already else "absent"))

    if already:
        print("\nNothing to do. A second run is a no-op, which is the point.")
        return 0

    if current_md5 != KNOWN_MD5:
        raise SystemExit(
            "REFUSING: this file's md5 is %s, not the %s this patcher was written\n"
            "for. Read the live bytes again and re-cut the anchors."
            % (current_md5, KNOWN_MD5)
        )

    new_text = patched_text(current)

    print("\n%d edits resolve cleanly." % len(EDITS))
    for name, _, _ in EDITS:
        print("  - %s" % name)

    if not args.apply:
        print("\n--check only. Nothing was written. Re-run with --apply to change the file.")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-c5-did-caller-id-%s" % (target, stamp)
    shutil.copy2(target, backup)
    print("\nbackup  %s  (md5 %s)" % (backup, md5_of(backup)))

    # `.js`, not a made-up extension: `node --check` decides by EXTENSION.
    tmp = target[: -len(".js")] + ".c5-tmp.js"
    with open(tmp, "w", encoding="utf-8") as handle:
        handle.write(new_text)
    ok, message = node_check(tmp)
    if not ok:
        os.remove(tmp)
        raise SystemExit("REFUSING: the patched controller does not parse.\n%s" % message)
    os.replace(tmp, target)

    print("patched %s  (md5 %s)" % (target, md5_of(target)))
    print("\nThis patcher needs dist/services/settingsResolver.js, which\n"
          "patch_c5_settings_resolver.py installs. Apply that one first.")
    print("NOT RELOADED. The process is still running the old code until somebody\n"
          "restarts it, and that is a separate, approved step.")
    return 0


def rollback(target):
    directory = os.path.dirname(target)
    prefix = os.path.basename(target) + ".bak-c5-did-caller-id-"
    backups = sorted(name for name in os.listdir(directory) if name.startswith(prefix))
    if not backups:
        raise SystemExit("REFUSING: no backup of this patch exists in %s." % directory)

    newest = os.path.join(directory, backups[-1])
    print("restoring %s" % newest)

    probe = newest + ".probe.js"
    shutil.copy2(newest, probe)
    ok, message = node_check(probe)
    backup_md5 = md5_of(probe)
    os.remove(probe)
    if not ok:
        raise SystemExit("REFUSING: the backup does not parse.\n%s" % message)

    shutil.copy2(newest, target)
    restored_md5 = md5_of(target)
    if restored_md5 != backup_md5:
        raise SystemExit("REFUSING: restored md5 %s does not match the backup's %s."
                         % (restored_md5, backup_md5))
    print("restored md5 %s — matches the backup" % restored_md5)
    print("\nNOT RELOADED.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
