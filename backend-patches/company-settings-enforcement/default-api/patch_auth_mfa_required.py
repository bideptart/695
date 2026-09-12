#!/usr/bin/env python3
"""Company > Security > "Require multi-factor authentication" becomes real.

/send-otp already lets a device that passed the emailed code in the last 30
days skip it ("remember this device"). This patch of the LIVE
dist/controllers/AuthController.js (hand-patched file, never rebuilt whole)
refuses that skip when the person's company has `company_security.mfa.required`
switched on, unless the person is on the company's exception list. A rule that
cannot be read is treated as "required" - one extra email is the safe failure.
Source of truth: src/controllers/AuthController.ts + src/lib/companySection.ts.

Needs dist/lib/companySection.js in place first.

    python3 patch_auth_mfa_required.py            # dry run
    python3 patch_auth_mfa_required.py --apply    # backup + write
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _patchlib import run

REPLACEMENTS = [
    (
        "require the section reader",
        'const Company_1 = __importDefault(require("../models/Company"));\n',
        'const Company_1 = __importDefault(require("../models/Company"));\n'
        'const companySection_1 = require("../lib/companySection");\n',
    ),
    (
        "mfaTrustedDeviceAllowed helper",
        "function samlBuildClient(sso, companyUuid) {\n",
        '''/* Whether this person may skip the emailed code on a trusted device, under
   the company's MFA rule (Company > Security). Looked up by email because
   /send-otp runs before there is a session. Unreadable rule = ask for the code. */
function mfaTrustedDeviceAllowed(email) {
    return __awaiter(this, void 0, void 0, function* () {
        try {
            const person = yield User_1.default.findOne({ where: { email }, attributes: ["uuid", "company_uuid"] });
            if (!person) return true;
            const dbName = yield (0, companySection_1.dbNameForCompany)(String(person.company_uuid || ""));
            if (!dbName) return false;
            const security = yield (0, companySection_1.readCompanySection)(dbName, String(person.company_uuid), "company_security", String(person.uuid));
            return (0, companySection_1.trustedDeviceSkipAllowed)(security, String(person.uuid));
        }
        catch (error) {
            console.error("[MFA_REQUIRED] rule could not be read, asking for the code:", (error === null || error === void 0 ? void 0 : error.message) || error);
            return false;
        }
    });
}
exports.mfaTrustedDeviceAllowed = mfaTrustedDeviceAllowed;
function samlBuildClient(sso, companyUuid) {
''',
    ),
    (
        "refuse the skip when MFA is required",
        "                const rememberDevice = ((_a = req === null || req === void 0 ? void 0 : req.body) === null || _a === void 0 ? void 0 : _a.remember_device) === true;\n",
        '''                let rememberDevice = ((_a = req === null || req === void 0 ? void 0 : req.body) === null || _a === void 0 ? void 0 : _a.remember_device) === true;
                /* Company > Security > "Require MFA": the 30-day device trust is
                   refused for everyone but the exception list. */
                if (rememberDevice) {
                    rememberDevice = yield mfaTrustedDeviceAllowed(normalizedEmail);
                    if (!rememberDevice) {
                        console.warn(`[MFA_REQUIRED] trusted-device skip refused email=${normalizedEmail} device=${normalizedDeviceId}`);
                    }
                }
''',
    ),
]

if __name__ == "__main__":
    run("/var/www/prod/default-api/dist/controllers/AuthController.js", REPLACEMENTS, "mfa-required")
