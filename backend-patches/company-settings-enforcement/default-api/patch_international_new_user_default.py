#!/usr/bin/env python3
"""Company > Policies > International calling: "default for new users" becomes real.

The card said "works in this app when you add somebody". Nothing in the website
read the key, and the server seeded a new person from the Phone-rules flags only
(applyCompanyRules), so every new person followed the company rule whatever the
admin chose here. Two LIVE dist files, anchored and idempotent:

  dist/lib/companySection.js        internationalNewUserDefaultFrom / internationalRuleForNewUser
  dist/services/CompanyPolicyService.js
                                    seedNewUserSettings writes users.settings.international_calling
                                    = { allowed, countries: [], updated_at } for a new person,
                                    unless the caller sent that key for the person explicitly.

The block is the one the switch reads on every outbound call (dialplan
get_calling_rules) and the one the person's own screen already shows.

    python3 patch_international_new_user_default.py            # dry run
    python3 patch_international_new_user_default.py --apply
    LIB=/copy/companySection.js CPS=/copy/CompanyPolicyService.js python3 ...
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _patchlib import run

LIB = os.environ.get("LIB", "/var/www/prod/default-api/dist/lib/companySection.js")
CPS = os.environ.get("CPS", "/var/www/prod/default-api/dist/services/CompanyPolicyService.js")

LIB_REPLACEMENTS = [
    (
        "export the two helpers",
        "exports.selfSetupAllowedFrom = exports.minPinLengthFrom = exports.isHelpKeyword = ",
        "exports.internationalRuleForNewUser = exports.internationalNewUserDefaultFrom = exports.selfSetupAllowedFrom = exports.minPinLengthFrom = exports.isHelpKeyword = ",
    ),
    (
        "international default helpers",
        "exports.minPinLengthFrom = minPinLengthFrom;\n",
        '''exports.minPinLengthFrom = minPinLengthFrom;
/* ---- Company > Policies > International calling for new people ----------- */
/** "blocked", "allowed", or null when the company has not chosen (the person
 *  then follows the company rule, as today). */
const internationalNewUserDefaultFrom = (policies) => {
    var _a;
    const raw = policies && typeof policies === "object" ? (_a = policies === null || policies === void 0 ? void 0 : policies.international_calling) === null || _a === void 0 ? void 0 : _a.new_user_default : null;
    return raw === "blocked" || raw === "allowed" ? raw : null;
};
exports.internationalNewUserDefaultFrom = internationalNewUserDefaultFrom;
/** The block written onto users.settings.international_calling for a new person
 *  (the shape the switch reads and the website writes), or undefined. */
const internationalRuleForNewUser = (policies, now = new Date()) => {
    const choice = internationalNewUserDefaultFrom(policies);
    if (!choice)
        return undefined;
    return { allowed: choice === "allowed", countries: [], updated_at: now.toISOString() };
};
exports.internationalRuleForNewUser = internationalRuleForNewUser;
''',
    ),
]

CPS_REPLACEMENTS = [
    (
        "require the helper",
        'const companyRuleFlags_1 = require("../helpers/companyRuleFlags");\n',
        'const companyRuleFlags_1 = require("../helpers/companyRuleFlags");\n'
        'const companySection_1 = require("../lib/companySection");\n',
    ),
    (
        "seedInternationalCalling helper",
        'const NONE = { source: "none", settings: null, greetings: null };\n',
        '''const NONE = { source: "none", settings: null, greetings: null };
const parseJson = (value) => {
    if (typeof value === "string") {
        try {
            return JSON.parse(value);
        }
        catch (_b) {
            return null;
        }
    }
    return value !== null && value !== void 0 ? value : null;
};
/* Company > Policies > "International calling: default for new users". Applied
   after the rule flags, and only when the caller sent nothing for this person's
   international_calling - an admin who chose on the add form is not overruled. */
const seedInternationalCalling = (result, companySettings, explicit) => {
    const sent = explicit && typeof explicit === "object" ? explicit.international_calling : undefined;
    if (sent !== undefined)
        return result;
    const settings = parseJson(companySettings);
    const policies = settings && typeof settings === "object" ? parseJson(settings.company_policies) : null;
    const block = (0, companySection_1.internationalRuleForNewUser)(policies);
    if (!block)
        return result;
    return Object.assign(Object.assign({}, result), { settings: Object.assign(Object.assign({}, (result.settings || {})), { international_calling: block }) });
};
exports.seedInternationalCalling = seedInternationalCalling;
''',
    ),
    (
        "seed the international default",
        "    return (0, companyRuleFlags_1.applyCompanyRules)(policy.settings, defaults, explicit);\n});\n",
        "    return seedInternationalCalling((0, companyRuleFlags_1.applyCompanyRules)(policy.settings, defaults, explicit), policy.settings, explicit);\n});\n",
    ),
]

if __name__ == "__main__":
    run(LIB, LIB_REPLACEMENTS, "intl-default", restart="(next file)")
    run(CPS, CPS_REPLACEMENTS, "intl-default")
