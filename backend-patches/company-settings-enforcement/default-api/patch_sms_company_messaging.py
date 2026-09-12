#!/usr/bin/env python3
"""Company > Messaging becomes real on the SMS gateway (LIVE dist/controllers/SmsController.js).

  * "Allow SMS and MMS" off -> POST /api/v1/sms/send answers 403 for everyone in
    the company, whatever screen or API key sent it. Unset means allowed.
  * HELP message -> when someone texts HELP (or INFO) to one of the company's
    numbers, the inbound DIDWW webhook sends back the reply the admin wrote,
    as an ordinary outbound text from that number's owner (same rate card,
    credit, country and opt-out checks as the Inbox). No reply text saved, or
    texting switched off, means no reply.

Source of truth: src/controllers/SmsController.ts + src/lib/companySection.ts.
Needs dist/lib/companySection.js in place first.

    python3 patch_sms_company_messaging.py            # dry run
    python3 patch_sms_company_messaging.py --apply    # backup + write
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _patchlib import run

REPLACEMENTS = [
    (
        "require the section reader",
        'const DidController_1 = __importDefault(require("./DID/DidController"));\n',
        'const DidController_1 = __importDefault(require("./DID/DidController"));\n'
        'const companySection_1 = require("../lib/companySection");\n',
    ),
    (
        "refuse sends when texting is off",
        "                const planRateCards = yield Plan_1.default.findOne({\n",
        '''                /* Company > Messaging > "Allow SMS and MMS". Off means nobody here
                   texts anyone outside the company. Unset or unreadable means yes. */
                const messagingRule = yield (0, companySection_1.readCompanySection)(String(getCompany.db_name || ""), getCompany.uuid, "company_messaging", req === null || req === void 0 ? void 0 : req.uuid);
                if (!(0, companySection_1.smsAllowedFrom)(messagingRule)) {
                    return response.status(403).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: "Texting is switched off for your company. An administrator can turn it on under Company > Messaging.",
                        },
                    }));
                }
                const planRateCards = yield Plan_1.default.findOne({
''',
    ),
    (
        "HELP auto-reply after the inbound webhook",
        '''                const smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("webhook/sms/inbound-sms-didww", "POST", decodedData, // Data if it's a POST request
                decodedData.customData.getUser);
                return response.status(200).json({ decodedData: decodedData });
''',
        '''                const smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("webhook/sms/inbound-sms-didww", "POST", decodedData, // Data if it's a POST request
                decodedData.customData.getUser);
                /* HELP: answer with the reply the company wrote down under
                   Company > Messaging. After the carrier has been answered. */
                this.helpAutoReply(decodedData).catch((error) => {
                    console.error("[SMS_HELP] auto-reply failed:", (error === null || error === void 0 ? void 0 : error.message) || error);
                });
                return response.status(200).json({ decodedData: decodedData });
''',
    ),
    (
        "helpAutoReply method",
        "        this.sendVoicemail = (request, response) => __awaiter(this, void 0, void 0, function* () {\n",
        '''        /* The HELP auto-reply is an ordinary outbound text from the number that
           was texted, sent as its owner: same rate card, credit check, country
           rule and opt-out list as a text typed in the Inbox. */
        this.helpAutoReply = (decodedData) => __awaiter(this, void 0, void 0, function* () {
            var _h, _j, _k, _l;
            if (!(0, companySection_1.isHelpKeyword)(decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_TEXT))
                return;
            const owner = (_h = decodedData === null || decodedData === void 0 ? void 0 : decodedData.customData) === null || _h === void 0 ? void 0 : _h.getUser;
            const companyUuid = String((owner === null || owner === void 0 ? void 0 : owner.company_uuid) || "");
            if (!(owner === null || owner === void 0 ? void 0 : owner.uuid) || !companyUuid)
                return;
            const dbName = yield (0, companySection_1.dbNameForCompany)(companyUuid);
            if (!dbName)
                return;
            const messaging = yield (0, companySection_1.readCompanySection)(dbName, companyUuid, "company_messaging", String(owner.uuid));
            if (!(0, companySection_1.smsAllowedFrom)(messaging))
                return;
            const text = (0, companySection_1.helpReplyFrom)(messaging);
            if (!text)
                return;
            const from = String((decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_DST_ADDR) || "").trim();
            const to = String((decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_SRC_ADDR) || "").trim();
            if (!from || !to)
                return;
            const fakeRequest = {
                auth: Object.assign(Object.assign({}, ((owner === null || owner === void 0 ? void 0 : owner.dataValues) || owner)), { company_uuid: companyUuid, db_name: dbName }),
                body: { from, to, text, direction: "Outbound" },
                headers: {},
            };
            let status = 200;
            let body = null;
            const fakeResponse = {
                status(code) { status = code; return this; },
                send(payload) { body = payload; return this; },
                json(payload) { body = payload; return this; },
            };
            yield this.sendSms(fakeRequest, fakeResponse);
            const failed = status >= 400 || (body === null || body === void 0 ? void 0 : body.success) === false;
            console.warn(`[SMS_HELP] ${failed ? "reply refused" : "replied"} from=${from} to=${to} status=${status}${failed ? " reason=" + JSON.stringify(((_k = (_j = body === null || body === void 0 ? void 0 : body.error) === null || _j === void 0 ? void 0 : _j.message) !== null && _k !== void 0 ? _k : (_l = body === null || body === void 0 ? void 0 : body.message) !== null && _l !== void 0 ? _l : "")) : ""}`);
        });
        this.sendVoicemail = (request, response) => __awaiter(this, void 0, void 0, function* () {
''',
    ),
]

if __name__ == "__main__":
    run("/var/www/prod/default-api/dist/controllers/SmsController.js", REPLACEMENTS, "company-messaging")
