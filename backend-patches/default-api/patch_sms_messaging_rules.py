#!/usr/bin/env python3
"""Company > Messaging becomes real on the SMS gateway - the full set.

Patches the LIVE dist/controllers/SmsController.js on mcm-new so that:

  * "Allow SMS and MMS" off  ->  POST /api/v1/sms/send answers 403 for the
    whole company (Inbox, Send SMS window, Zapier, API keys), and an inbound
    text to any of the company's numbers is NOT delivered: the webhook answers
    the carrier 200, writes one [SMS_OFF] log line, keeps the raw payload in
    the `webhooks` table (getInboundSmsData already does that) and stores
    nothing in anybody's inbox. STOP/START are still recorded while off.
  * STOP / START  ->  recorded in Mongo `sms_optouts` (company-scoped); a send
    to an opted-out person answers 403; the standard confirmation line goes
    back through the ordinary send path (billed and logged like any text).
  * HELP / INFO  ->  the company's saved HELP text goes back the same way.
    No saved text = no reply (logged). One reply per sender per keyword per
    hour (`sms_keyword_replies`).
  * "Allow texting from unregistered US numbers" off (the default)  ->  a
    text FROM a US number is refused with 403 when the company's 10DLC brand
    is not verified (live `ten-dlc/brand-verified` lookup; a failed lookup
    lets the text through and logs [SMS_10DLC]). On = allowed, as the screen
    says.

This script SUPERSEDES the SMS half of
backend-patches/company-settings-enforcement/default-api/patch_sms_company_messaging.py:
it applies that script's two send-side edits unchanged (same anchors, same
text, imported from it) and replaces its HELP-only inbound edits with the
keyword-aware ones. Safe in either order: if the older script already ran,
its inbound edits are reverted first, then the new ones applied.

Needs, on the box, before the restart:
    dist/lib/companySection.js      (backend-patches/company-settings-enforcement/default-api/dist/lib/)
    dist/lib/smsMessagingRules.js   (backend-patches/default-api/dist/lib/)

Source of truth: /root/UCAAS/mcm-repos/default-api/src/controllers/SmsController.ts
and src/lib/smsMessagingRules.ts (tsc --noEmit clean 9 Sep 2026); the snippets
below are tsc's own output for those edits, with "@/lib/..." resolved.

    python3 patch_sms_messaging_rules.py            # dry run against the live file
    FILE=/path/copy.js python3 patch_sms_messaging_rules.py --apply   # a copy
    python3 patch_sms_messaging_rules.py --apply    # backup + write + says how to restart
"""
import hashlib, importlib.util, os, shutil, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
OLDER = os.path.join(HERE, "..", "company-settings-enforcement", "default-api", "patch_sms_company_messaging.py")
DEFAULT_FILE = "/var/www/prod/default-api/dist/controllers/SmsController.js"


def md5(p):
    return hashlib.md5(open(p, "rb").read()).hexdigest()


def load_older():
    spec = importlib.util.spec_from_file_location("older_sms_patch", OLDER)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return {label: (old, new) for label, old, new in mod.REPLACEMENTS}


older = load_older()
REQUIRE_SECTION_READER = older["require the section reader"]
REFUSE_WHEN_OFF = older["refuse sends when texting is off"]
OLDER_INBOUND = older["HELP auto-reply after the inbound webhook"]
OLDER_HELP_METHOD = older["helpAutoReply method"]

# ---- the live anchors ----------------------------------------------------------

LIVE_INBOUND = '''                const smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("webhook/sms/inbound-sms-didww", "POST", decodedData, // Data if it's a POST request
                decodedData.customData.getUser);
                return response.status(200).json({ decodedData: decodedData });
'''
LIVE_SEND_VOICEMAIL = "        this.sendVoicemail = (request, response) => __awaiter(this, void 0, void 0, function* () {\n"

# ---- the new text --------------------------------------------------------------

NEW_REQUIRE = (
    REQUIRE_SECTION_READER[1]
    + 'const smsMessagingRules_1 = require("../lib/smsMessagingRules");\n'
)

NEW_SEND_GATES = REFUSE_WHEN_OFF[1].replace(
    "                const planRateCards = yield Plan_1.default.findOne({\n",
    '''                /* Somebody who texted STOP to this company gets nothing more, from
                   any of its numbers, until they text START. The one exception is
                   the STOP confirmation itself, which the inbound webhook sends
                   through here with a flag no outside request can carry. */
                if (!request.optoutConfirmation && (yield (0, smsMessagingRules_1.isOptedOut)(getCompany.uuid, sms === null || sms === void 0 ? void 0 : sms.to))) {
                    return response.status(403).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: "This person has texted STOP to your company, so no more texts can be sent to them. They can text START to opt back in.",
                        },
                    }));
                }
                /* Company > Messaging > "Allow texting from unregistered US numbers".
                   Off (the default) means a text from a US number leaves only when
                   the company's 10DLC brand is verified. Verified is checked live
                   against the registry record the SMS service holds; a lookup that
                   fails is logged and lets the text through, because refusing every
                   US text over a lookup outage is the worse failure. Campaign-level
                   registration is not checked here: no campaign is registered on
                   the estate yet, so that test would stop all US texting today. */
                if (!(0, smsMessagingRules_1.unregisteredUsAllowedFrom)(messagingRule) && (0, smsMessagingRules_1.regionOf)(sms === null || sms === void 0 ? void 0 : sms.from) === "US") {
                    let verified = null;
                    try {
                        const brandResponse = yield SmsApiService_1.SmsApiService.callSmsApi("ten-dlc/brand-verified", "POST", {}, req);
                        const brandResult = ((brandResponse === null || brandResponse === void 0 ? void 0 : brandResponse.data) || {}).data;
                        const brandVerified = brandResult === null || brandResult === void 0 ? void 0 : brandResult.result;
                        verified = typeof (brandVerified === null || brandVerified === void 0 ? void 0 : brandVerified.verified) === "boolean" ? brandVerified.verified : null;
                    }
                    catch (error) {
                        console.error("[SMS_10DLC] brand lookup failed, allowing the send:", (error === null || error === void 0 ? void 0 : error.message) || error);
                    }
                    if (verified === false) {
                        return response.status(403).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: "This number is not registered for US business texting (10DLC), so the text was not sent. An administrator can register your brand under 10DLC Compliance, or allow texting from unregistered US numbers under Company > Messaging.",
                            },
                        }));
                    }
                }
                const planRateCards = yield Plan_1.default.findOne({
''',
    1,
)
assert NEW_SEND_GATES != REFUSE_WHEN_OFF[1], "send-gate insertion point not found in the older replacement"

V1_INBOUND = '''                /* STOP / START are recorded before anything else, whatever the
                   company's texting switch says: an opt-out is the customer's
                   decision, not the company's. */
                const owner = ((decodedData === null || decodedData === void 0 ? void 0 : decodedData.customData) || {}).getUser;
                const companyUuid = String((owner === null || owner === void 0 ? void 0 : owner.company_uuid) || "");
                const keyword = (0, smsMessagingRules_1.classifyKeyword)(decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_TEXT);
                if (companyUuid && (keyword === "stop" || keyword === "start")) {
                    yield (0, smsMessagingRules_1.recordKeyword)(companyUuid, decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_DST_ADDR, decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_SRC_ADDR, keyword, decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_TEXT);
                }
                /* Company > Messaging > "Allow SMS and MMS" off: the text is not
                   delivered to anybody's inbox and nothing is sent back. The raw
                   payload is already kept in the webhooks table by
                   getInboundSmsData, and this log line says what happened to it.
                   Unset or unreadable means deliver, as it always did. */
                const dbName = companyUuid ? yield (0, companySection_1.dbNameForCompany)(companyUuid) : "";
                const messaging = dbName ? yield (0, companySection_1.readCompanySection)(dbName, companyUuid, "company_messaging", String((owner === null || owner === void 0 ? void 0 : owner.uuid) || "")) : null;
                if (!(0, companySection_1.smsAllowedFrom)(messaging)) {
                    console.warn(`[SMS_OFF] inbound dropped: texting is off for company=${companyUuid} from=${decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_SRC_ADDR} to=${decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_DST_ADDR} keyword=${keyword || "none"}`);
                    return response.status(200).json({ decodedData: decodedData, dropped: true, reason: "texting_off" });
                }
                const smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("webhook/sms/inbound-sms-didww", "POST", decodedData, // Data if it's a POST request
                decodedData.customData.getUser);
                /* STOP / START / HELP: answer with the standard line, or with the
                   HELP reply the company wrote down under Company > Messaging.
                   After the carrier has been answered, and never in its way - a
                   failure here is logged and that is all. */
                if (keyword) {
                    this.keywordAutoReply(decodedData, keyword, messaging).catch((error) => {
                        console.error("[SMS_KEYWORD] auto-reply failed:", (error === null || error === void 0 ? void 0 : error.message) || error);
                    });
                }
                return response.status(200).json({ decodedData: decodedData });
'''

# v2 (9 Sep 18:40): also hand the SMS service the company database name. The
# owner record has the domain but not db_name, so the forward was answered 422
# "Tenant ID missing in user" - a break that predates this patch.
NEW_INBOUND = V1_INBOUND.replace(
    """                const smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("webhook/sms/inbound-sms-didww", "POST", decodedData, // Data if it's a POST request
""",
    """                /* The SMS service opens the company's own database to store the
                   text (X-db-name header, built from user.db_name). The owner
                   record from getInboundSmsData carries the domain but not the
                   database name, so every inbound was answered 422 "Tenant ID
                   missing in user" before this line. */
                if (owner && !owner.db_name && dbName)
                    owner.db_name = dbName;
                const smsApiResponse = yield SmsApiService_1.SmsApiService.callSmsApi("webhook/sms/inbound-sms-didww", "POST", decodedData, // Data if it's a POST request
""",
    1,
)
assert NEW_INBOUND != V1_INBOUND, "v2 insertion point not found"

NEW_KEYWORD_METHOD = '''        /* A keyword auto-reply is an ordinary outbound text from the number that
           was texted, sent as its owner: same rate card, same credit check, same
           country rule and same 10DLC rule as a text typed in the Inbox, so it is
           billed and logged like any message. One reply per sender per keyword
           per hour. HELP uses the company's saved text and stays silent when
           there is none; STOP and START use the standard confirmation lines. */
        this.keywordAutoReply = (decodedData, keyword, messaging) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const owner = (_a = decodedData === null || decodedData === void 0 ? void 0 : decodedData.customData) === null || _a === void 0 ? void 0 : _a.getUser;
            const companyUuid = String((owner === null || owner === void 0 ? void 0 : owner.company_uuid) || "");
            if (!(owner === null || owner === void 0 ? void 0 : owner.uuid) || !companyUuid)
                return;
            const from = String((decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_DST_ADDR) || "").trim();
            const to = String((decodedData === null || decodedData === void 0 ? void 0 : decodedData.SMS_SRC_ADDR) || "").trim();
            if (!from || !to)
                return;
            const text = keyword === "stop" ? smsMessagingRules_1.STOP_REPLY : keyword === "start" ? smsMessagingRules_1.START_REPLY : (0, companySection_1.helpReplyFrom)(messaging);
            if (!text) {
                console.warn(`[SMS_KEYWORD] help from ${to} to ${from}: no HELP reply saved under Company > Messaging, nothing sent`);
                return;
            }
            if (!(yield (0, smsMessagingRules_1.replyAllowedOnce)(companyUuid, from, to, keyword))) {
                console.warn(`[SMS_KEYWORD] ${keyword} from ${to} to ${from}: already answered within the hour, nothing sent`);
                return;
            }
            const dbName = yield (0, companySection_1.dbNameForCompany)(companyUuid);
            if (!dbName)
                return;
            const fakeRequest = {
                auth: Object.assign(Object.assign({}, ((owner === null || owner === void 0 ? void 0 : owner.dataValues) || owner)), { company_uuid: companyUuid, db_name: dbName }),
                body: { from, to, text, direction: "Outbound" },
                headers: {},
                optoutConfirmation: keyword === "stop",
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
            console.warn(`[SMS_KEYWORD] ${keyword} ${failed ? "reply refused" : "replied"} from=${from} to=${to} status=${status}${failed ? " reason=" + JSON.stringify(((_b = body === null || body === void 0 ? void 0 : body.error) === null || _b === void 0 ? void 0 : _b.message) || (body === null || body === void 0 ? void 0 : body.message) || "") : ""}`);
        });
''' + LIVE_SEND_VOICEMAIL

# (label, old, new). Each old must occur exactly once unless new is already there.
STEPS = [
    ("require the section reader + the rules", REQUIRE_SECTION_READER[0], NEW_REQUIRE),
    ("send: texting off / STOP list / unregistered US", REFUSE_WHEN_OFF[0], NEW_SEND_GATES),
    ("inbound: record STOP, drop when off, keyword replies", LIVE_INBOUND, NEW_INBOUND),
    ("keywordAutoReply method", LIVE_SEND_VOICEMAIL, NEW_KEYWORD_METHOD),
]

# The older script's inbound edits, reverted first when present so the anchors above match.
REVERTS = [
    ("older require line", REQUIRE_SECTION_READER[1], REQUIRE_SECTION_READER[0]),
    ("older texting-off send gate", REFUSE_WHEN_OFF[1], REFUSE_WHEN_OFF[0]),
    ("older HELP-only inbound edit", OLDER_INBOUND[1], OLDER_INBOUND[0]),
    ("v1 of this patch's inbound edit", V1_INBOUND, LIVE_INBOUND),
    ("older helpAutoReply method", OLDER_HELP_METHOD[1], OLDER_HELP_METHOD[0]),
]


def main():
    path = os.environ.get("FILE", DEFAULT_FILE)
    apply_it = "--apply" in sys.argv
    src = open(path, encoding="utf-8").read()
    out = src
    print("file :", path)
    print("md5  :", md5(path))
    # A revert must not undo text that one of my already-applied steps carries
    # (my require line and send gates contain the older script's verbatim).
    present_steps = [new for _l, _o, new in STEPS if new in out]
    for label, old, new in REVERTS:
        if any(old in step for step in present_steps):
            continue
        if old in out:
            out = out.replace(old, new, 1)
            print("  [undo] %-50s reverted" % label)
    ok = True
    for label, old, new in STEPS:
        if new in out:
            print("  [skip] %-50s already applied" % label)
            continue
        n = out.count(old)
        if n != 1:
            print("  [FAIL] %-50s anchor found %d times, expected 1" % (label, n))
            ok = False
            continue
        out = out.replace(old, new)
        print("  [ ok ] %-50s" % label)
    if not ok:
        sys.exit("ANCHORS DID NOT MATCH - nothing written.")
    # The older require line must not be doubled by the older script running afterwards.
    assert out.count('require("../lib/companySection")') == 1, "companySection required more than once"
    assert out.count('require("../lib/smsMessagingRules")') == 1, "smsMessagingRules required more than once"
    print("size change: %+d bytes" % (len(out) - len(src)))
    if out == src:
        print("nothing to do")
        return
    dist = os.path.dirname(os.path.dirname(path))
    for lib in ("lib/companySection.js", "lib/smsMessagingRules.js"):
        print("  needs %-28s %s" % (lib, "present" if os.path.exists(os.path.join(dist, lib)) else "MISSING - copy it before restarting"))
    if not apply_it:
        print("DRY RUN. Nothing written. Re-run with --apply.")
        return
    bak = "%s.bak-sms-messaging-rules-%s" % (path, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(path, bak)
    open(path, "w", encoding="utf-8").write(out)
    print("backup:", bak)
    print("md5 now:", md5(path))
    print("Now: node -e 'require(\"%s\")' to load-check, then pm2 restart default-api" % path)


if __name__ == "__main__":
    main()
