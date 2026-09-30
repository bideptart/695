#!/usr/bin/env python3
"""Plan SMS allowance: "100 texts a month" becomes true.

Four files, one idea. The company row gains free_sms / free_mms (schema: see
company-free-sms.sql); CommonHelper.getPlanAiFreeMinutes fills them from the plan at
sign-up, plan change and renewal exactly as it fills the AI allowances; the send path
lets a message go while free texts remain; the delivery webhook takes one free text
before it takes money. The logic lives in a new helpers/SmsAllowanceHelper.js.

Idempotent, anchored, each file backed up. Usage: <dist dir> <path to SmsAllowanceHelper.js>"""
import re, sys, os, shutil, time
d, helper_src = sys.argv[1], sys.argv[2]
stamp = time.strftime("%Y%m%d-%H%M%S")
TAG = "plan-sms-allowance"


def load(rel):
    p = os.path.join(d, rel)
    return p, open(p).read()


def save(p, before, after):
    if before == after:
        print("no change", p); return
    shutil.copy2(p, p + f".bak-{TAG}-{stamp}")
    open(p, "w").write(after); print("patched", p)


# 0. the helper itself
hp = os.path.join(d, "helpers/SmsAllowanceHelper.js")
src = open(helper_src).read()
if os.path.exists(hp) and open(hp).read() == src:
    print("helper already in place")
else:
    if os.path.exists(hp):
        shutil.copy2(hp, hp + f".bak-{TAG}-{stamp}")
    open(hp, "w").write(src); print("wrote", hp)

# 1. CommonHelper: the allowance copy every sign-up / change / renewal path spreads in
p, s = load("helpers/CommonHelper.js")
if TAG not in s:
    old = "            ai_call_free_minutes: getAllowance(plan === null || plan === void 0 ? void 0 : plan.ai_call_free_minutes),\n"
    new = old + (
        f"            free_sms: getAllowance(plan === null || plan === void 0 ? void 0 : plan.free_sms), // {TAG}\n"
        "            free_mms: getAllowance(plan === null || plan === void 0 ? void 0 : plan.free_outbound_mms),\n")
    assert s.count(old) == 1, ("CommonHelper anchor", s.count(old))
    save(p, s, s.replace(old, new))
else:
    print("already patched", p)

# 2. Company model: declare the two columns (Sequelize drops attributes it does not know)
p, s = load("models/Company.js")
if TAG not in s:
    old = """    ai_call_free_minutes: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: true,
        defaultValue: 0,
    },
"""
    new = old + f"""    free_sms: {{ // {TAG}
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: true,
        defaultValue: null,
    }},
    free_mms: {{
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: true,
        defaultValue: null,
    }},
"""
    assert s.count(old) == 1, ("Company anchor", s.count(old))
    save(p, s, s.replace(old, new))
else:
    print("already patched", p)

# 3. SmsController: send path + delivery path
p, s = load("controllers/SmsController.js")
if TAG not in s:
    # 3a. require
    old = 'const CompanyUsageBillingHelper_1 = __importDefault(require("../helpers/CompanyUsageBillingHelper"));\n'
    new = old + f'const SmsAllowanceHelper_1 = require("../helpers/SmsAllowanceHelper"); // {TAG}\n'
    assert s.count(old) == 1, ("require anchor", s.count(old))
    s = s.replace(old, new)

    # 3b. the send path loads the company with an explicit attribute list - add the two columns
    pat = re.compile(r'(attributes:\s*\[\s*"uuid",\s*"credits",\s*"amount",\s*"allow_sms_countries",)')
    assert len(pat.findall(s)) == 1, ("getCompany attributes anchor", len(pat.findall(s)))
    s = pat.sub(r'\1\n                    "free_sms",\n                    "free_mms",', s, count=1)

    # 3c. send path: free texts let the message go even with an empty wallet
    old = """                const hasEnoughWallet = Number(getCompany.amount || 0) >= messageCost;
                if (!hasEnoughCredits && !hasEnoughWallet) {"""
    new = f"""                const hasEnoughWallet = Number(getCompany.amount || 0) >= messageCost;
                // {TAG}: free texts on the plan let the message go even with an empty wallet
                const hasAllowance = SmsAllowanceHelper_1.hasAllowance(getCompany, isMMS, isSmsCountryAllowed);
                if (!hasAllowance && !hasEnoughCredits && !hasEnoughWallet) {{"""
    assert s.count(old) == 1, ("send anchor", s.count(old))
    s = s.replace(old, new)

    # 3d. delivery path: take a free text first; charge only when none is left
    old = """                    if (companyUuid && undeductedCharge > 0) {
                        const company = yield Company_1.default.findOne({
                            where: { uuid: companyUuid },
                            attributes: ["allow_sms_countries"],
                        });
                        const destinationCountry = String((smsChargeDetail === null || smsChargeDetail === void 0 ? void 0 : smsChargeDetail.destinationCountry) || "").trim().toUpperCase();
                        const allowedSmsCountries = Array.isArray(company === null || company === void 0 ? void 0 : company.allow_sms_countries)
                            ? company.allow_sms_countries
                            : [];
                        const allowCredits = allowedSmsCountries.some((country) => String((country === null || country === void 0 ? void 0 : country.country_code_iso2) || "").trim().toUpperCase()
                            === destinationCountry);
                        yield CompanyUsageBillingHelper_1.default.reserve(companyUuid, undeductedCharge, String((smsChargeDetail === null || smsChargeDetail === void 0 ? void 0 : smsChargeDetail.messageMimeType) || "SMS").toUpperCase(), allowCredits);
                    }"""
    new = f"""                    const destinationCountry = String((smsChargeDetail === null || smsChargeDetail === void 0 ? void 0 : smsChargeDetail.destinationCountry) || "").trim().toUpperCase();
                    const messageMime = String((smsChargeDetail === null || smsChargeDetail === void 0 ? void 0 : smsChargeDetail.messageMimeType) || "SMS").toUpperCase();
                    // {TAG}: a delivered message takes one of the plan's free texts first; only when none is left does it cost money
                    const coveredByAllowance = (companyUuid && undeductedCharge > 0)
                        ? (yield SmsAllowanceHelper_1.consumeDelivered(companyUuid, messageMime, destinationCountry))
                        : false;
                    if (companyUuid && undeductedCharge > 0 && !coveredByAllowance) {{
                        const company = yield Company_1.default.findOne({{
                            where: {{ uuid: companyUuid }},
                            attributes: ["allow_sms_countries"],
                        }});
                        const allowedSmsCountries = Array.isArray(company === null || company === void 0 ? void 0 : company.allow_sms_countries)
                            ? company.allow_sms_countries
                            : [];
                        const allowCredits = allowedSmsCountries.some((country) => String((country === null || country === void 0 ? void 0 : country.country_code_iso2) || "").trim().toUpperCase()
                            === destinationCountry);
                        yield CompanyUsageBillingHelper_1.default.reserve(companyUuid, undeductedCharge, messageMime, allowCredits);
                    }}"""
    assert s.count(old) == 1, ("delivery anchor", s.count(old))
    s = s.replace(old, new)
    save(p, open(p).read(), s)
else:
    print("already patched", p)
