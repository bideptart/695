#!/usr/bin/env python3
"""My Account > Security & Privacy: the "Two-step sign-in" card tells the truth
(15 Sep 2026).

WHAT IS WRONG (LIVE dist on 104.194.8.181, /var/www/prod/default-api/dist)

  services/trustedDeviceLogic.js  describeTwoStep(trustDays, email) hard-codes
                                  enforced: true and says "Every sign-in needs
                                  your password and a code emailed to <email>,
                                  unless the device is trusted. Trust lasts 30
                                  days."
  controllers/TrustedDeviceController.js  list() calls it without looking at
                                  any rule.

  Since 13 Sep 2026 (patch_auth_mfa_optin_default.py) the emailed code is
  OPT-IN per company: controllers/AuthController.js issues the token on the
  password alone unless the company's company_security section has
  mfa.required: true, with mfa.exempt_user_uuids excusing named people. So
  for most companies (unified's tenant db has mfa.required: false; 34 of 37
  tenant dbs have no rule at all) the green "Active" pill is a lie.

  ALSO untrue in the "on" state: while a company requires the code, sendOtp
  sets rememberDevice = false, so the 30-day device trust is refused for
  everyone (the exception list gets no code at all). No state today lets a
  trusted device skip the code, so the new wording never claims it does.

WHAT THIS PATCH CHANGES (three files, anchored, all-or-nothing)

  controllers/AuthController.js
    + mfaTwoStepForUser(user)  exported. `enforced` is EXACTLY what /send-otp
      decides for this email: !(mfaSkipAllowedForEmail(email)) - same helper,
      same 30 s rule cache, unreadable rule = enforced. `required` is the
      caller's own company rule read through the same mfaLoadCompanySecurity,
      so the card can tell "off" from "on, but you are on the exception list".
      Never throws: any failure reports {enforced: true}, like sign-in.
    + skip_reason on the two /send-otp answers that carry otp_required: false
      ("mfa_off" on the [MFA_OPTIN] answer, "trusted_device" on the "Device
      already verified" one) so the sign-in page can word its toast honestly.

  services/trustedDeviceLogic.js
    describeTwoStep(trustDays, email, status) - one reason sentence per case:
      on            Every sign-in needs your password and a code emailed to
                    <email>. Your company requires the code at every sign-in,
                    so a trusted device does not skip it.
      on, unreadable  ... Your company's rule could not be read just now, so
                    the code is asked for.
      on, exempt    Your company requires a code at sign-in, but you are on
                    its exception list, so you sign in with your password only.
      off           Sign-in needs only your password. An administrator can
                    turn on Require MFA under Company > Security.
    No status given = enforced (fails towards asking, same as sign-in). The
    response keeps its shape ({enforced, method, trust_days, reason}) and
    gains `exempt`.

  controllers/TrustedDeviceController.js
    list() resolves the status from req.auth (uuid, email, company_uuid - the
    session row, never the body) and hands it to describeTwoStep. revoke()
    and revokeAll() word their success message by the same status, so a
    company with the code off is no longer told a device "will be asked for
    a code next time".

    python3 patch_trusted_devices_two_step.py --check [DIST_DIR]   # dry run
    python3 patch_trusted_devices_two_step.py --apply [DIST_DIR]   # backup + write
    DIST_DIR defaults to /var/www/prod/default-api/dist.

Idempotent: refuses to apply twice (marker), asserts every anchor exactly
once, node --check's every file before any of them is replaced, timestamped
.bak-twostep-* backups. Then: pm2 reload default-api (cluster: zero downtime).

REQUIRES patch_auth_mfa_required_signin.py and patch_auth_mfa_optin_default.py
to be in already (it reuses their helpers and anchors on the opt-in answer).

VERIFY after reload, signed in on a company with Require MFA off:
    POST /api/security/devices/list  ->  two_step.enforced false, the "off"
    reason; the card shows the grey Off pill. On a company with it on:
    enforced true and the "on" reason.

TO REVERSE: restore the three .bak-twostep-<stamp> files and reload.
"""
import os
import shutil
import subprocess
import sys
import time

DEFAULT_DIST = "/var/www/prod/default-api/dist"
MARKER = "/*MCM_TWO_STEP_STATUS_V1*/"

# ---------------------------------------------------------------- AuthController
REQUIRED_HELPERS = ("function mfaSkipAllowedForEmail(email) {", "function mfaLoadCompanySecurity(dbName) {")

AUTH_HELPER = MARKER + r'''
/* ── My Account > Security: the two-step answer WITH its reason (15 Sep 2026)
   The "Two-step sign-in" card must never disagree with sign-in, so `enforced`
   is exactly what /send-otp decides for this email: every account under the
   address, the same helper, the same 30 s rule cache, unreadable = enforced.
   `required` is the caller's own company rule read through the same loader,
   so the card can tell "off" from "on, but you are on the exception list".
   Never throws: any failure reports the code as required, like sign-in. */
function mfaTwoStepForUser(user) {
    return __awaiter(this, void 0, void 0, function* () {
        try {
            const email = String((user && user.email) || "").trim().toLowerCase();
            const enforced = email
                ? !(yield mfaSkipAllowedForEmail(email))
                : !(yield mfaSecondFactorSkipAllowed(user, "security-page"));
            let required = false;
            let unreadable = false;
            const company = yield Company_1.default.findOne({ where: { uuid: String((user && user.company_uuid) || "") }, attributes: ["uuid", "db_name"], raw: true });
            const dbName = company && company.db_name;
            if (dbName) {
                const { security, failed } = yield mfaLoadCompanySecurity(dbName);
                unreadable = !!failed;
                const mfa = security && typeof security === "object" ? security.mfa : null;
                required = unreadable || !!(mfa && mfa.required === true);
            }
            return { enforced, required, exempt: required && !enforced, unreadable };
        }
        catch (err) {
            console.error(`[MFA_REQUIRED] security-page check failed, reporting the second factor as kept: ${(err && err.message) || err}`);
            return { enforced: true, required: true, exempt: false, unreadable: true };
        }
    });
}
exports.mfaTwoStepForUser = mfaTwoStepForUser;
'''

AUTH = [
    (
        "function samlBuildClient(sso, companyUuid) {\n",
        AUTH_HELPER + "function samlBuildClient(sso, companyUuid) {\n",
    ),
    (
        '''                    return res.status(200).json({
                        success: true,
                        message: "Two-factor authentication is off for this company",
                        otp_required: false,
                        data: { otp_required: false },
                    });
''',
        '''                    return res.status(200).json({
                        success: true,
                        message: "Two-factor authentication is off for this company",
                        otp_required: false,
                        skip_reason: "mfa_off",
                        data: { otp_required: false, skip_reason: "mfa_off" },
                    });
''',
    ),
    (
        '''                    return res.status(200).json({
                        success: true,
                        message: "Device already verified",
                        otp_required: false,
                        data: { otp_required: false },
                    });
''',
        '''                    return res.status(200).json({
                        success: true,
                        message: "Device already verified",
                        otp_required: false,
                        skip_reason: "trusted_device",
                        data: { otp_required: false, skip_reason: "trusted_device" },
                    });
''',
    ),
]

# ------------------------------------------------------------ trustedDeviceLogic
LOGIC_OLD = '''const describeTwoStep = (trustDays, email) => {
    const where = email ? ` to ${email}` : "";
    return {
        enforced: true,
        method: "email_code",
        trust_days: trustDays,
        reason: `Every sign-in needs your password and a code emailed${where}, unless the device is trusted. Trust lasts ${trustDays} days.`,
    };
};
'''

LOGIC_NEW = MARKER + '''
/* The card's one-line reason. `status` is what the sign-in helpers decided
   (AuthController.mfaTwoStepForUser); none given = enforced, the direction
   sign-in fails in. Since 13 Sep 2026 the emailed code is opt-in per company,
   and while a company requires it the 30-day device trust is refused
   (AuthController.sendOtp: rememberDevice = false), so no sentence here says
   a trusted device skips the code - none does today. */
const describeTwoStep = (trustDays, email, status) => {
    const where = email ? ` to ${email}` : "";
    const enforced = !status || status.enforced !== false;
    const exempt = !enforced && !!(status && status.exempt);
    const unreadable = enforced && !!(status && status.unreadable);
    const reason = enforced
        ? unreadable
            ? `Every sign-in needs your password and a code emailed${where}. Your company's rule could not be read just now, so the code is asked for.`
            : `Every sign-in needs your password and a code emailed${where}. Your company requires the code at every sign-in, so a trusted device does not skip it.`
        : exempt
            ? "Your company requires a code at sign-in, but you are on its exception list, so you sign in with your password only."
            : "Sign-in needs only your password. An administrator can turn on Require MFA under Company > Security.";
    return {
        enforced,
        exempt,
        method: "email_code",
        trust_days: trustDays,
        reason,
    };
};
'''

LOGIC = [(LOGIC_OLD, LOGIC_NEW)]

# ------------------------------------------------------ TrustedDeviceController
CTRL = [
    (
        'const TrustedDeviceService_1 = require("../services/TrustedDeviceService");\n',
        'const TrustedDeviceService_1 = require("../services/TrustedDeviceService");\n'
        + MARKER + ' const AuthController_1 = require("./AuthController");\n',
    ),
    (
        '''            const { uuid, email, current_device_uuid } = req.auth;
            const devices = yield (0, TrustedDeviceService_1.listTrustedDevices)({
''',
        '''            const { uuid, email, current_device_uuid } = req.auth;
            /* The same answer sign-in gives this person, with its reason. */
            const twoStep = yield (0, AuthController_1.mfaTwoStepForUser)(req.auth);
            const devices = yield (0, TrustedDeviceService_1.listTrustedDevices)({
''',
    ),
    (
        "                two_step: (0, trustedDeviceLogic_1.describeTwoStep)((0, TrustedDeviceService_1.trustDays)(), email),\n",
        "                two_step: (0, trustedDeviceLogic_1.describeTwoStep)((0, TrustedDeviceService_1.trustDays)(), email, twoStep),\n",
    ),
    (
        '''            const message = result.trust_removed || result.sessions_ended
                ? "That device will be asked for a code next time."
                : "Nothing to revoke for that device.";
''',
        '''            /* "Asked for a code next time" is only true while the company
               requires the code; otherwise say what actually happened. */
            const twoStep = yield (0, AuthController_1.mfaTwoStepForUser)(req.auth);
            const message = result.trust_removed || result.sessions_ended
                ? twoStep.enforced
                    ? "That device will be asked for a code next time."
                    : result.sessions_ended
                        ? "That device is signed out and its trust removed."
                        : "That device's trust is removed."
                : "Nothing to revoke for that device.";
''',
    ),
    (
        '''            return (0, responseHelper_1.sendSuccess)(res, "Every other device is signed out and will be asked for a code next time.", result);
''',
        '''            const twoStep = yield (0, AuthController_1.mfaTwoStepForUser)(req.auth);
            return (0, responseHelper_1.sendSuccess)(res, twoStep.enforced
                ? "Every other device is signed out and will be asked for a code next time."
                : "Every other device is signed out.", result);
''',
    ),
]

FILES = [
    ("controllers/AuthController.js", AUTH),
    ("services/trustedDeviceLogic.js", LOGIC),
    ("controllers/TrustedDeviceController.js", CTRL),
]


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    apply_it = "--apply" in sys.argv
    dist = args[0] if args else os.environ.get("DIST_DIR", DEFAULT_DIST)
    texts, states = {}, set()
    for rel, edits in FILES:
        path = os.path.join(dist, rel)
        if not os.path.isfile(path):
            print("no such file:", path)
            return 2
        text = open(path, encoding="utf-8").read()
        if rel.endswith("AuthController.js"):
            for helper in REQUIRED_HELPERS:
                if helper not in text:
                    print("MISSING PREREQUISITE in %s: %s" % (rel, helper))
                    print("Apply patch_auth_mfa_required_signin.py and patch_auth_mfa_optin_default.py first.")
                    return 3
        if MARKER in text:
            for _o, n in edits:
                if n not in text:
                    print("DRIFT in", rel, "- marker present but the patched text is not; hand-edited since?")
                    return 3
            states.add("applied")
        else:
            for o, _n in edits:
                c = text.count(o)
                if c != 1:
                    print("ANCHOR in %s found %d times (need 1): %r" % (rel, c, o[:70]))
                    return 3
            states.add("fresh")
        texts[rel] = text
    if states == {"applied"}:
        print("already applied:", dist)
        return 0
    if len(states) > 1:
        print("MIXED state - some files patched, some not. Refusing; restore from .bak-twostep-* first.")
        return 3
    print("every anchor found once in all three files:", dist)
    if not apply_it:
        print("DRY RUN. Nothing written. Re-run with --apply.")
        return 0
    stamp = time.strftime("%Y%m%d-%H%M%S")
    staged = []
    for rel, edits in FILES:
        text = texts[rel]
        for o, n in edits:
            text = text.replace(o, n, 1)
        tmp = os.path.join(dist, rel) + ".twostep.tmp.js"
        open(tmp, "w", encoding="utf-8").write(text)
        if subprocess.call(["node", "--check", tmp]) != 0:
            for t in staged:
                os.remove(t)
            os.remove(tmp)
            print("node --check failed on", rel, "- nothing replaced")
            return 4
        staged.append(tmp)
    for rel, _e in FILES:
        path = os.path.join(dist, rel)
        shutil.copy2(path, "%s.bak-twostep-%s" % (path, stamp))
        os.replace(path + ".twostep.tmp.js", path)
        print("applied:", path)
    print("backups: *.bak-twostep-%s" % stamp)
    print("Now: pm2 reload default-api")
    return 0


if __name__ == "__main__":
    sys.exit(main())
