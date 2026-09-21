#!/usr/bin/env python3
"""C5 — make the settings lock cover the two columns a person's own screens write.

WHAT IT CHANGES, AND WHY

`dist/middlewares/CompanyPolicyLock.js` is already wired onto both the admin
path and the person's own path:

    authRoute.js:104   POST /api/update-user-setting  -> ... CompanyPolicyLock ...
    userRoute.js:52    POST /api/user/update/:uuid?   -> ... CompanyPolicyLock ...

but it understands exactly one of the four columns that endpoint accepts. The
two personal screens named in §10.4 write the other two — `/settings/phone`
sends `key: "call_forwarding"` and `/settings/greetings` sends
`key: "greetings"` — and both fall straight through the guard.

This patch:
  1. installs `dist/services/settingsResolver.js` (new file, nothing to break);
  2. teaches the middleware which column the body is writing;
  3. projects a non-settings column into the settings shape the existing
     comparison already understands, incoming and stored through the same
     projection;
  4. adds the greeting-slot comparison, which is not a POLICY_FIELDS rule and
     has to be asked separately;
  5. widens the stored-record query by two columns.

`lockedFieldViolations`, `CompanyPolicyService` and `SitePolicyService` are NOT
touched. The refusal keeps its existing status, message and `locked_fields`
shape, so no screen has to learn anything new.

SAFETY

  --check     THE DEFAULT. Reads, reports, writes nothing.
  --apply     writes the backup in the same operation as the change.
  --rollback  restores the newest backup and verifies its md5 first.

Idempotent: a second --apply finds the marker and does nothing. It refuses any
file it was not written for — the pre-patch md5 must be the one read off 181 on
21 September 2026, or the file must already carry the marker.

NOTHING HERE HAS BEEN RUN ANYWHERE. Deploy is not approved.
"""

import argparse
import hashlib
import os
import shutil
import subprocess
import sys
import time

MARKER = "C5_SETTINGS_RESOLVER"

DEFAULT_ROOT = "/var/www/prod/default-api"
MIDDLEWARE = "dist/middlewares/CompanyPolicyLock.js"
RESOLVER = "dist/services/settingsResolver.js"

# md5 of the middleware as deployed, read from 181 on 21 September 2026
# (mtime 2026-09-17 13:53:43 UTC, 6655 bytes). A different md5 means the file
# has moved on and these anchors were not written for it.
KNOWN_MD5 = "90de325bd57580f44f27b25389c52581"

HERE = os.path.dirname(os.path.abspath(__file__))
RESOLVER_SOURCE = os.path.join(HERE, "src", "services", "settingsResolver.js")


# --------------------------------------------------------------------------
# The edits, as (name, exact text to find, replacement). Exact text, never a
# regular expression: a loose pattern is how a patcher silently half-applies.
# --------------------------------------------------------------------------

OLD_REQUIRE = 'const SitePolicyService_1 = __importDefault(require("../services/SitePolicyService"));'
NEW_REQUIRE = OLD_REQUIRE + '\n/* ' + MARKER + ' */\nconst settingsResolver_1 = require("../services/settingsResolver");'

OLD_FROM_REQUEST = '''const settingsFromRequest = (req) => {
    var _a, _b, _c;
    return parseSettings((_b = (_a = req.body) === null || _a === void 0 ? void 0 : _a.settings) !== null && _b !== void 0 ? _b : (((_c = req.body) === null || _c === void 0 ? void 0 : _c.key) === "settings" ? req.body.value : null));
};'''

NEW_FROM_REQUEST = '''/* ''' + MARKER + ''': EVERY governed column the body is writing, not one.
   `POST /api/update-user-setting` sends {key, value} for one of four columns
   (AuthValidator.js:206-216); `POST /api/user/update/:uuid?` sends `settings`,
   `greetings`, `call_forwarding` and `caller_id` as PLAIN BODY FIELDS
   (UserController.js:1470). This middleware understood one shape and one
   column, so the second route fell straight through it and a body carrying two
   columns was judged on `settings` alone. That is §10.4's leak. */
const governedColumnsInRequest = (req) => settingsResolver_1.governedColumnsInRequest(req === null || req === void 0 ? void 0 : req.body);
/* One column, seen as a settings blob. A non-settings column is PROJECTED into
   that shape so `lockedFieldViolations` can compare it unchanged — the stored
   side goes through the same projection below, so like is compared with like. */
const settingsFromColumn = (entry) => settingsResolver_1.projectColumn(entry.column, entry.value);'''

OLD_INCOMING = '''        const incoming = settingsFromRequest(req);
        if (!incoming)
            return next();'''

NEW_INCOMING = '''        /* ''' + MARKER + ''' */
        const governedColumns = governedColumnsInRequest(req);
        const greetingsEntry = governedColumns.filter((entry) => entry.column === "greetings")[0];
        const incomingGreetings = greetingsEntry ? greetingsEntry.value : null;
        if (!governedColumns.length)
            return next();'''

OLD_ATTRIBUTES = 'attributes: ["uuid", "site_uuid", "settings"],'
NEW_ATTRIBUTES = 'attributes: ["uuid", "site_uuid", "settings", "call_forwarding", "greetings", "caller_id"], /* ' + MARKER + ' */'

OLD_STORED = '''        const storedSettings = parseSettings(stored.settings) || {};
        const policyComparableIncoming = withStoredPrivatePin(incoming, storedSettings);
        const [companyViolations, officeViolations] = yield Promise.all([
            CompanyPolicyService_1.default.lockedViolations(auth, storedSettings, policyComparableIncoming),
            SitePolicyService_1.default.lockedViolations(auth.company_uuid, stored.site_uuid, storedSettings, policyComparableIncoming),
        ]);'''

NEW_STORED = '''        /* ''' + MARKER + ''': EVERY governed column in the body is judged, each
           against the stored side of the SAME column through the SAME
           projection, so like is compared with like. For "settings" this is
           exactly the comparison that was always here. Judging one column and
           waving the rest through is the defect this replaces. */
        const companyViolations = [];
        const officeViolations = [];
        const storedColumn = (name) => (name === "settings"
            ? parseSettings(stored.settings)
            : settingsResolver_1.projectColumn(name, stored.get(name))) || {};
        for (const entry of governedColumns) {
            const incoming = settingsFromColumn(entry);
            if (!incoming)
                continue;
            const storedSettings = storedColumn(entry.column);
            const policyComparableIncoming = withStoredPrivatePin(incoming, storedSettings);
            const [companyForColumn, officeForColumn] = yield Promise.all([
                CompanyPolicyService_1.default.lockedViolations(auth, storedSettings, policyComparableIncoming),
                SitePolicyService_1.default.lockedViolations(auth.company_uuid, stored.site_uuid, storedSettings, policyComparableIncoming),
            ]);
            (companyForColumn || []).forEach((field) => companyViolations.push(field));
            (officeForColumn || []).forEach((field) => officeViolations.push(field));
        }
        /* The homes no material reader reads, and the greeting slots. Both need
           the company's own record rather than a violation list, so the policy
           is read once and both are asked of it.
           `display_number` is the reason the leaf half exists: one My Phone save
           writes `call_forwarding.outgoing_calls.default_caller_id` AND
           `users.caller_id` (AuthController.js:4080-4095), and
           `materialDisplayNumber` reads neither, so a locked Default Caller ID
           was changed by the person on both columns.
           A read that cannot answer contributes nothing, which is the fail-open
           this middleware already has everywhere else. */
        let greetingViolations = [];
        let leafViolations = [];
        const needsPolicy = governedColumns.some((entry) => entry.column !== "settings");
        if (needsPolicy) {
            try {
                const policy = yield CompanyPolicyService_1.default.readPolicy(auth);
                if (incomingGreetings) {
                    greetingViolations = settingsResolver_1.greetingSlotViolations(policy && policy.greetings, stored.get("greetings"), incomingGreetings);
                }
                const lockedFields = settingsResolver_1.lockedFieldsIn(policy && policy.settings);
                governedColumns.forEach((entry) => {
                    settingsResolver_1.leafViolations(lockedFields, entry.column, stored.get(entry.column), entry.value).forEach((field) => leafViolations.push(field));
                });
            }
            catch (policyError) {
                console.error("companyPolicyLock: policy read failed, allowing the slots and leaves.", (policyError === null || policyError === void 0 ? void 0 : policyError.message) || policyError);
            }
        }'''

OLD_ENFORCED = '''        const enforced = Array.from(new Set([
            ...(companyMode === "enforce" ? companyViolations : []),
            ...(officeMode === "enforce" ? officeViolations : []),
        ])).filter((field) => field !== "role");'''

NEW_ENFORCED = '''        const enforced = Array.from(new Set([
            ...(companyMode === "enforce" ? companyViolations : []),
            ...(officeMode === "enforce" ? officeViolations : []),
            /* ''' + MARKER + ''': a greeting slot and a leaf home are both company
               rules, so they follow the company mode. */
            ...(companyMode === "enforce" ? greetingViolations : []),
            ...(companyMode === "enforce" ? leafViolations : []),
        ])).filter((field) => field !== "role");'''

OLD_REPORTED = '''        const reported = Array.from(new Set([
            ...(companyMode === "enforce" ? [] : companyViolations),
            ...(officeMode === "enforce" ? [] : officeViolations),
        ]))'''

NEW_REPORTED = '''        const reported = Array.from(new Set([
            ...(companyMode === "enforce" ? [] : companyViolations),
            ...(officeMode === "enforce" ? [] : officeViolations),
            ...(companyMode === "enforce" ? [] : greetingViolations), /* ''' + MARKER + ''' */
            ...(companyMode === "enforce" ? [] : leafViolations),
        ]))'''

EDITS = [
    ("require the resolver", OLD_REQUIRE, NEW_REQUIRE),
    ("read every governed column being written", OLD_FROM_REQUEST, NEW_FROM_REQUEST),
    ("collect the columns from the body", OLD_INCOMING, NEW_INCOMING),
    ("load the three extra columns", OLD_ATTRIBUTES, NEW_ATTRIBUTES),
    ("judge every column, then the slots and the leaves", OLD_STORED, NEW_STORED),
    ("enforce slots and leaves", OLD_ENFORCED, NEW_ENFORCED),
    ("report slots and leaves", OLD_REPORTED, NEW_REPORTED),
]


def md5_of(path):
    with open(path, "rb") as handle:
        return hashlib.md5(handle.read()).hexdigest()


def read(path):
    with open(path, "r", encoding="utf-8") as handle:
        return handle.read()


def node_check(path):
    """`node --check` on the exact bytes. A backup keeps its own extension, so a
    caller checking one must copy it to a .js first; that is why this takes a
    path and never guesses."""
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
    parser.add_argument("--apply", action="store_true", help="write the change (default is --check)")
    parser.add_argument("--rollback", action="store_true", help="restore the newest backup")
    args = parser.parse_args()

    middleware = os.path.join(args.root, MIDDLEWARE)
    resolver = os.path.join(args.root, RESOLVER)

    if not os.path.isfile(middleware):
        raise SystemExit("REFUSING: %s does not exist." % middleware)

    if args.rollback:
        return rollback(middleware, resolver)

    current = read(middleware)
    current_md5 = md5_of(middleware)
    already = MARKER in current

    print("file    %s" % middleware)
    print("md5     %s" % current_md5)
    print("marker  %s" % ("present — already patched" if already else "absent"))

    if already:
        print("\nNothing to do. A second run is a no-op, which is the point.")
        return 0

    if current_md5 != KNOWN_MD5:
        raise SystemExit(
            "REFUSING: this file's md5 is %s, not the %s this patcher was written\n"
            "for. Read the live bytes again and re-cut the anchors rather than\n"
            "forcing a patch onto a file nobody has looked at."
            % (current_md5, KNOWN_MD5)
        )

    new_text = patched_text(current)
    if not os.path.isfile(RESOLVER_SOURCE):
        raise SystemExit("REFUSING: %s is missing from this package." % RESOLVER_SOURCE)

    print("\n%d edits resolve cleanly." % len(EDITS))
    for name, _, _ in EDITS:
        print("  - %s" % name)
    print("new file %s" % resolver)

    if not args.apply:
        print("\n--check only. Nothing was written. Re-run with --apply to change the file.")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-c5-settings-resolver-%s" % (middleware, stamp)

    # The backup is written in the same operation as the change, before it.
    shutil.copy2(middleware, backup)
    print("\nbackup  %s  (md5 %s)" % (backup, md5_of(backup)))

    # `.js`, not `.c5-tmp`. `node --check` decides by EXTENSION and refuses
    # anything it does not recognise, so a temp name that is not `.js` fails the
    # check for a reason that has nothing to do with the code in it. Same trap
    # as a `.js.bak-*` backup, and it caught this patcher on its first run.
    tmp = middleware[: -len(".js")] + ".c5-tmp.js"
    with open(tmp, "w", encoding="utf-8") as handle:
        handle.write(new_text)
    ok, message = node_check(tmp)
    if not ok:
        os.remove(tmp)
        raise SystemExit("REFUSING: the patched middleware does not parse.\n%s" % message)
    os.replace(tmp, middleware)

    shutil.copy2(RESOLVER_SOURCE, resolver)
    ok, message = node_check(resolver)
    if not ok:
        shutil.copy2(backup, middleware)
        os.remove(resolver)
        raise SystemExit("REFUSING: the resolver does not parse; the middleware was put back.\n%s" % message)

    print("patched %s  (md5 %s)" % (middleware, md5_of(middleware)))
    print("wrote   %s  (md5 %s)" % (resolver, md5_of(resolver)))
    print("\nNOT RELOADED. The process is still running the old code until somebody\n"
          "restarts it, and that is a separate, approved step.")
    return 0


def rollback(middleware, resolver):
    directory = os.path.dirname(middleware)
    prefix = os.path.basename(middleware) + ".bak-c5-settings-resolver-"
    backups = sorted(name for name in os.listdir(directory) if name.startswith(prefix))
    if not backups:
        raise SystemExit("REFUSING: no backup of this patch exists in %s." % directory)

    newest = os.path.join(directory, backups[-1])
    print("restoring %s" % newest)

    # A .bak-* file fails `node --check` on its extension, so it is checked as a
    # copy with a .js name. A backup that does not parse is not a backup.
    probe = newest + ".probe.js"
    shutil.copy2(newest, probe)
    ok, message = node_check(probe)
    backup_md5 = md5_of(probe)
    os.remove(probe)
    if not ok:
        raise SystemExit("REFUSING: the backup does not parse.\n%s" % message)

    shutil.copy2(newest, middleware)
    restored_md5 = md5_of(middleware)
    if restored_md5 != backup_md5:
        raise SystemExit("REFUSING: restored md5 %s does not match the backup's %s."
                         % (restored_md5, backup_md5))
    print("restored md5 %s — matches the backup" % restored_md5)

    if os.path.isfile(resolver):
        os.remove(resolver)
        print("removed %s" % resolver)
    print("\nNOT RELOADED.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
