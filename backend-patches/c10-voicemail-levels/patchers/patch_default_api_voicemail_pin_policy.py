#!/usr/bin/env python3
"""C10 — the voicemail PIN rule gets an office level, and rules beyond length.

WHAT IT CHANGES, AND WHY

`dist/middlewares/VoicemailPinPolicy.js:57-58` on 181 (read 21 September 2026)
is the whole rule today:

    const minLength = policy.source === "none" ? 4 : (minPinLengthFrom(...) || 4);
    if (/^\\d+$/.test(pin) && pin.length >= minLength && pin.length <= 10)
        return next();

Digits, and a length window read from the COMPANY only. An office cannot state
a PIN rule at all (§9.3), and no company can say "not 1111" or "not 1234".

This patch:
  1. installs `dist/lib/voicemailPinRules.js` (a new file, nothing to break);
  2. reads the target person's row BEFORE the check, for its `site_uuid`;
  3. resolves the rule company -> office, nearest level winning;
  4. checks the PIN against the whole rule, not just its length;
  5. returns the refusal's own sentence, and says which level set the rule.

WHAT MOVES, AND WHY THAT IS SAFE

The `User.findOne` that already existed on the refusal path moves UP, so the
office rule can be found. Two consequences, both deliberate:

  * the unchanged-PIN bypass now runs first, which can only let MORE saves
    through, never fewer — a person re-saving the PIN they already have was
    never a violation and still is not;
  * one extra query runs on a settings save that carries a PIN. Not on any
    other request: the middleware still returns at line 55 when there is no PIN
    in the body.

An unreadable office rule falls back to the company's, which is exactly what
ran before this patch existed. Every other fail-open in this middleware is
untouched, including the outer catch.

WHAT THIS DOES NOT CLOSE

Where the PIN is ENTERED. `verify-voicemail-pin.lua` compares an MD5 and
nothing else, and the strength judgement on the switch is
`dialplan_service.py:1942`, which reads `company_voicemail_pin_min_length` —
the COMPANY minimum only. An office exception therefore does not yet reach the
switch's `configured-weak` decision. That is named in the package README as
work this package does NOT do.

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

# Nothing this script runs may leave a file under the target, so no
# interpreter it starts writes bytecode either. --check promises no write.
os.environ.setdefault("PYTHONDONTWRITEBYTECODE", "1")

MARKER = "MCM_C10_PIN_RULES"

DEFAULT_ROOT = "/var/www/prod/default-api"
MIDDLEWARE = "dist/middlewares/VoicemailPinPolicy.js"
RULES = "dist/lib/voicemailPinRules.js"

# md5 of the middleware as deployed, read from 181 on 21 September 2026
# (4049 bytes).
KNOWN_MD5 = "770c85807b8ffa8b64c5a41bccf8a172"

HERE = os.path.dirname(os.path.abspath(__file__))
RULES_SOURCE = os.path.join(HERE, "..", "src", "voicemailPinRules.js")


# --------------------------------------------------------------------------
# The edits, as (name, exact text to find, replacement). Exact text, never a
# regular expression: a loose pattern is how a patcher silently half-applies.
# --------------------------------------------------------------------------

OLD_REQUIRE = 'const companySection_1 = require("../lib/companySection");'
NEW_REQUIRE = (
    OLD_REQUIRE
    + '\n/* ' + MARKER + ' */\n'
    + 'const voicemailPinRules_1 = require("../lib/voicemailPinRules");\n'
    + 'const SitePolicyService_1 = __importDefault(require("../services/SitePolicyService"));'
)

OLD_CHECK = '''        const policy = yield CompanyPolicyService_1.default.readPolicy(auth);
        const minLength = policy.source === "none" ? 4 : ((0, companySection_1.minPinLengthFrom)((_b = policy.settings) === null || _b === void 0 ? void 0 : _b.company_policies) || 4);
        if (/^\\d+$/.test(pin) && pin.length >= minLength && pin.length <= 10)
            return next();
        const targetUuid = String(((_c = req.params) === null || _c === void 0 ? void 0 : _c.uuid) || auth.uuid || "").trim();
        const stored = yield User_1.default.findOne({
            where: { uuid: targetUuid, company_uuid: auth.company_uuid },
            attributes: ["uuid", "settings"],
        });
        if (stored && pinOf(parseSettings(stored.settings) || {}) === pin)
            return next();
        return res.status(422).json({
            success: false,
            message: `Voicemail PIN must contain only ${minLength} to 10 digits.`,
            field: "settings.voicemail_pin.value",
            min_pin_length: minLength,
        });'''

NEW_CHECK = '''        /* ''' + MARKER + ''': the stored row is read FIRST, because the office
           rule is keyed on this person's site_uuid and the old order could not
           see it. The unchanged-PIN bypass moves up with it, which can only let
           more saves through - re-saving the PIN you already have was never a
           violation. */
        const targetUuid = String(((_c = req.params) === null || _c === void 0 ? void 0 : _c.uuid) || auth.uuid || "").trim();
        const stored = yield User_1.default.findOne({
            where: { uuid: targetUuid, company_uuid: auth.company_uuid },
            attributes: ["uuid", "site_uuid", "settings"],
        });
        if (stored && pinOf(parseSettings(stored.settings) || {}) === pin)
            return next();
        const policy = yield CompanyPolicyService_1.default.readPolicy(auth);
        const companySettings = policy.source === "none" ? null : ((_b = policy.settings) !== null && _b !== void 0 ? _b : null);
        let officeSection = null;
        try {
            const siteUuid = stored && stored.site_uuid ? String(stored.site_uuid) : "";
            if (siteUuid) {
                const office = yield SitePolicyService_1.default.effective(auth.company_uuid, siteUuid);
                if (office && office.source !== "none" && office.settings) {
                    officeSection = office.settings.voicemail_pin || null;
                }
            }
        }
        catch (officeError) {
            /* An unreadable office rule is no office rule. Falling back to the
               company's is exactly what ran before this patch existed. */
            console.error("voicemailPinPolicy: office rule unreadable, using the company's.", (officeError === null || officeError === void 0 ? void 0 : officeError.message) || officeError);
        }
        const resolved = (0, voicemailPinRules_1.resolvePinPolicy)(companySettings, officeSection);
        const verdict = (0, voicemailPinRules_1.checkPin)(pin, resolved.policy);
        if (verdict.ok)
            return next();
        return res.status(422).json({
            success: false,
            /* The refusal's own sentence. "must contain only 6 to 10 digits" is
               wrong for every rule except a length one, and a person told that
               about "1111" goes and types "2222". */
            message: verdict.message,
            field: "settings.voicemail_pin.value",
            min_pin_length: resolved.policy.minLength,
            /* Which level set the rule, so a refusal can say who to ask. */
            pin_rule_source: resolved.source,
            pin_rule_code: verdict.code,
        });'''

EDITS = [
    ("require the PIN rules and the office policy", OLD_REQUIRE, NEW_REQUIRE),
    ("resolve the rule and check the whole of it", OLD_CHECK, NEW_CHECK),
]


def md5_of(path):
    with open(path, "rb") as handle:
        return hashlib.md5(handle.read()).hexdigest()


def read(path):
    with open(path, "r", encoding="utf-8") as handle:
        return handle.read()


def node_check(path):
    """`node --check` on the exact bytes. It decides by EXTENSION, so a caller
    checking a `.bak-*` backup must copy it to a `.js` first."""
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

    middleware = os.path.join(args.root, MIDDLEWARE)
    rules = os.path.join(args.root, RULES)

    if not os.path.isfile(middleware):
        raise SystemExit("REFUSING: %s does not exist." % middleware)

    if args.rollback:
        return rollback(middleware, rules)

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
    backup = "%s.bak-c10-pin-rules-%s" % (middleware, stamp)

    shutil.copy2(middleware, backup)
    print("\nbackup  %s  (md5 %s)" % (backup, md5_of(backup)))

    tmp = middleware[: -len(".js")] + ".c10-tmp.js"
    with open(tmp, "w", encoding="utf-8") as handle:
        handle.write(new_text)
    ok, message = node_check(tmp)
    if not ok:
        os.remove(tmp)
        raise SystemExit("REFUSING: the patched middleware does not parse.\n%s" % message)
    os.replace(tmp, middleware)

    os.makedirs(os.path.dirname(rules), exist_ok=True)
    shutil.copy2(RULES_SOURCE, rules)
    ok, message = node_check(rules)
    if not ok:
        shutil.copy2(backup, middleware)
        os.remove(rules)
        raise SystemExit("REFUSING: voicemailPinRules.js does not parse; the middleware was put back.\n%s"
                         % message)

    print("patched %s  (md5 %s)" % (middleware, md5_of(middleware)))
    print("wrote   %s  (md5 %s)" % (rules, md5_of(rules)))
    print("\nNOT RELOADED. The process is still running the old code until somebody\n"
          "restarts it, and that is a separate, approved step.")
    return 0


def rollback(middleware, rules):
    directory = os.path.dirname(middleware)
    prefix = os.path.basename(middleware) + ".bak-c10-pin-rules-"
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

    if MARKER not in read(middleware):
        print("note: the live file does not carry %s — it may already be rolled back." % MARKER)

    shutil.copy2(newest, middleware)
    if os.path.isfile(rules):
        os.remove(rules)
        print("removed   %s" % rules)
    print("restored  %s  (md5 %s)" % (middleware, md5_of(middleware)))
    """PHASE TWO: what is on disk now is what the backup held, and the
    marker this patch wrote is gone. A rollback that leaves the marker
    behind makes the next --apply a silent no-op."""
    restored_md5 = md5_of(middleware)
    if restored_md5 != backup_md5:
        print("REFUSING TO CLAIM SUCCESS: the restored file is %s, not the backup's %s."
              % (restored_md5, backup_md5))
        return 3
    if MARKER in read(middleware):
        print("REFUSING TO CLAIM SUCCESS: %s is still in the file." % MARKER)
        return 3
    print("\nNOT RELOADED. The process is still running the patched code until\n"
          "somebody restarts it.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
