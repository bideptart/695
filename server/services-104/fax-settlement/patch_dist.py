#!/usr/bin/env python3
"""Applies the fax settlement rules to a default-api dist/ tree.

    patch_dist.py <dist dir> --check     say what would change, write nothing
    patch_dist.py <dist dir>             write

Used twice by apply-fax-settlement.sh: on a scratch copy, which the tests then
run against, and on the live tree - so what is tested is what is installed.

Every edit is an exact-text anchor that must occur exactly once. If default-api
has changed underneath, this stops and names the anchor rather than guessing,
and writes nothing at all: every file is worked out before the first is written.
A file that already carries the marker is left alone.

It sits on top of the fax purchase rules (MCM_FAX_PURCHASE_RULES_V1/V2) but
shares no anchor with them, so the two can be applied in either order.
"""
import os
import shutil
import sys

MARKER = "MCM_FAX_SETTLEMENT_V1"
HERE = os.path.dirname(os.path.abspath(__file__))


class Stop(Exception):
    pass


def edit(src, anchor, replacement, label):
    if src.count(anchor) != 1:
        raise Stop("anchor '%s' found %d times, wanted exactly 1" % (label, src.count(anchor)))
    return src.replace(anchor, replacement)


def after(src, anchor, addition, label):
    return edit(src, anchor, anchor + addition, label)


def before(src, anchor, addition, label):
    return edit(src, anchor, addition + anchor, label)


# --- controllers/FaxController.js ---------------------------------------------

DUPLICATE_SEND = '''                /*MCM_FAX_SETTLEMENT_V1*/
                /* The SMS service had already sent this very fax - same
                   idempotency key - and did not send it again. The charge
                   taken a moment ago paid for nothing, so it goes straight
                   back, and the answer says so. If it cannot be given back
                   that is an error, not a success: one line names what is
                   still held, and the caller is not told "not charged". */
                if (faxSettlement.isDuplicateSend(faxApiResponse)) {
                    try {
                        yield this.rollbackFaxUsage(companyUuid, reservation);
                    }
                    catch (refundError) {
                        console.error(faxSettlement.duplicateRefundFailedLine({ companyUuid, reservation, error: refundError }));
                        throw refundError;
                    }
                    return response.status(200).json(Object.assign(Object.assign({}, faxApiResponse.data), { data: {
                            fax_details: faxSettlement.duplicateFaxDetails({ faxRate: fax.fax_rate, pageCount }),
                        } }));
                }
'''

EXTRA_CHARGE = '''            /*MCM_FAX_SETTLEMENT_V1*/
            /* The carrier sent more pages than were charged for when the fax
               was sent. The difference is taken the way a send takes its
               charge: from credits if the destination is one the plan covers
               and they stretch to it, otherwise from the wallet. If it cannot
               be taken - no balance, no rate - the fax has still gone: one
               line in the log, and the event is acknowledged all the same.
               Refusing it would only make the carrier send it again, and the
               SMS service settles a fax once. */
            const extraCharge = faxSettlement.extraChargeFrom(billingAction);
            if (extraCharge) {
                try {
                    if (direction !== "outbound") {
                        throw this.createAppError("An extra charge was asked for a fax this account did not send.", 422);
                    }
                    const settlementRate = yield this.getFaxRate(remoteNumber, faxUser.company_uuid);
                    yield this.reserveFaxUsage(faxUser.company_uuid, extraCharge.amount, settlementRate.allowCredits);
                }
                catch (settlementError) {
                    console.error(faxSettlement.shortfallLine({
                        companyUuid: faxUser.company_uuid,
                        faxId: payload.fax_id,
                        amount: extraCharge.amount,
                        billedPages: extraCharge.billedPages,
                        carrierPages: extraCharge.carrierPages,
                        error: settlementError,
                    }));
                }
            }
'''


def fax_controller(src):
    src = after(src, 'const CompanyUsageBillingHelper_1 = __importDefault(require("../helpers/CompanyUsageBillingHelper"));\n',
                '/*MCM_FAX_SETTLEMENT_V1*/\nconst faxSettlement = require("../helpers/faxSettlement");\n', 'controller imports')

    src = after(src, '''                catch (error) {
                    yield this.rollbackFaxUsage(companyUuid, reservation);
                    throw error;
                }
''', DUPLICATE_SEND, 'send: after the SMS service call')

    src = after(src, '''            if ((billingAction === null || billingAction === void 0 ? void 0 : billingAction.action) === "refund") {
                yield this.rollbackFaxUsage(faxUser.company_uuid, {
                    creditsDeducted: Number(billingAction.credits_deducted || 0),
                    walletDeducted: Number(billingAction.wallet_deducted || 0),
                });
            }
''', EXTRA_CHARGE, 'webhook: after the refund')
    return src


# --- middlewares/Logger.js ----------------------------------------------------

def request_logger(src):
    src = after(src, 'const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));\n',
                '''/*MCM_FAX_SETTLEMENT_V1*/
/* What this file may hold is decided in helpers/requestLogRedaction: field
   names the list below does not know (otp, card numbers), values that are
   secret whatever they are called (Stripe's client secret arrives in a field
   named payment_intent), and the address line. It changes the text written to
   the log file and nothing else - not the request, not the response. */
const requestLogRedaction = require("../helpers/requestLogRedaction");
''', 'logger imports')
    src = edit(src, 'result[key] = isSensitive ? "*****" : maskSensitiveLogData(item);',
               'result[key] = (isSensitive || requestLogRedaction.isSecretKey(key)) ? "*****" : maskSensitiveLogData(item);',
               'logger: masking by name')
    src = edit(src, 'const requestBodyForLog = maskSensitiveLogData(req.body);',
               'const requestBodyForLog = maskSensitiveLogData(requestLogRedaction.bodyForLog(req.body));',
               'logger: the request body')
    src = edit(src, 'fs_1.default.appendFile(logFilePath, log, (error) => {',
               'fs_1.default.appendFile(logFilePath, requestLogRedaction.redactLogText(log), (error) => {',
               'logger: writing the entry')
    return src


# --- controllers/CronController.js --------------------------------------------

RELEASE_METHOD = '''    /*MCM_FAX_SETTLEMENT_V1*/
    /* The last step for a fax number that was let go. It is held at Telnyx,
       not at the voice carrier, so that is where it is given back. Anything
       that stops that - no carrier id on the row, no Telnyx key, Telnyx
       saying no - is thrown. The caller logs it and keeps the row, so the
       number is tried again the next night and is never forgotten while it
       is still being paid for. */
    releaseFaxNumberForPurge(dbName, didNumber, did, faxRelease) {
        return __awaiter(this, void 0, void 0, function* () {
            if (faxRelease.refuse) {
                throw new Error(faxRelease.refuse);
            }
            const refused = (error) => new Error(faxSettlement.releaseRefusedLine({ didNumber, carrierId: faxRelease.carrierId, error }));
            let carrierKey = "";
            try {
                const telnyxDetails = yield CommonHelper_1.default.getTelnyxDetails(did.company_uuid);
                carrierKey = String((telnyxDetails && telnyxDetails.telnyx_api_key) || "").trim();
            }
            catch (detailsError) {
                throw refused(detailsError);
            }
            if (!carrierKey) {
                /* releaseFaxDidNumber returns quietly when there is no key.
                   Here that would delete the row and leave the number, and
                   its bill, at the carrier. */
                throw refused(new Error("no Telnyx key is stored for this company, so Telnyx was not asked"));
            }
            yield this.releaseDidForwardingForPurge(dbName, didNumber);
            try {
                yield TelnyxService_1.TelnyxService.releaseFaxDidNumber(faxRelease.carrierId, did.company_uuid);
            }
            catch (carrierError) {
                throw refused(carrierError);
            }
        });
    }
'''


def cron_controller(src):
    src = after(src, 'const DidwwControllerOwn_1 = __importDefault(require("./DID/DidwwControllerOwn"));\n',
                '''/*MCM_FAX_SETTLEMENT_V1*/
const TelnyxService_1 = require("../services/TelnyxService");
const faxSettlement = require("../helpers/faxSettlement");
''', 'cron imports')

    src = edit(src, '''                    yield this.releaseDidForwardingForPurge(company.db_name, didNumber);
                    yield this.releaseDidNumberWithRetry(didw, didNumber, authLikePayload);
''', '''                    /*MCM_FAX_SETTLEMENT_V1*/
                    /* A fax number goes back to Telnyx. It used to be sent to
                       the voice carrier with every other number, which does
                       not hold it. FAX_NUMBER_RELEASE_MODE=report in .env
                       keeps fax numbers (and only those) and logs instead. */
                    const faxRelease = faxSettlement.carrierReleaseFor(didSnapshot, process.env.FAX_NUMBER_RELEASE_MODE);
                    if (faxRelease.carrier === "telnyx") {
                        yield this.releaseFaxNumberForPurge(company.db_name, didNumber, didSnapshot, faxRelease);
                    }
                    else {
                        yield this.releaseDidForwardingForPurge(company.db_name, didNumber);
                        yield this.releaseDidNumberWithRetry(didw, didNumber, authLikePayload);
                    }
''', 'cron: the carrier release')

    src = before(src, '    releaseDidForwardingForPurge(dbName, didNumber) {\n', RELEASE_METHOD, 'cron method')
    return src


FILES = [
    ("controllers/FaxController.js", fax_controller),
    ("middlewares/Logger.js", request_logger),
    ("controllers/CronController.js", cron_controller),
]
# (file in this folder, where it is installed)
HELPERS = [
    ("faxSettlement.js", "helpers/faxSettlement.js"),
    ("requestLogRedaction.js", "helpers/requestLogRedaction.js"),
]


def main():
    if len(sys.argv) < 2:
        sys.stderr.write(__doc__)
        return 2
    dist = sys.argv[1]
    extra = [arg for arg in sys.argv[2:] if arg != "--check"]
    if extra:
        sys.stderr.write("STOPPING: unknown argument '%s'. Nothing was changed.\n" % extra[0])
        return 2
    check_only = "--check" in sys.argv[2:]
    planned = []
    rel = ""
    try:
        for rel, patch in FILES:
            path = os.path.join(dist, rel)
            if not os.path.isfile(path):
                raise Stop("the file is not there")
            src = open(path).read()
            if MARKER in src:
                print("   already patched: %s" % rel)
                continue
            planned.append((path, rel, patch(src)))
    except Stop as stop:
        sys.stderr.write("STOPPING: %s (%s). The file has changed; re-cut the patch. Nothing was written.\n" % (stop, rel))
        return 3
    helpers = []
    for name, rel in HELPERS:
        helper_src = open(os.path.join(HERE, name)).read()
        helper_path = os.path.join(dist, rel)
        if not (os.path.exists(helper_path) and open(helper_path).read() == helper_src):
            helpers.append((helper_path, rel, helper_src))
    for _, rel, _ in planned:
        print("   %s: %s" % ("would patch" if check_only else "patched", rel))
    for _, rel, _ in helpers:
        print("   %s: %s" % ("would install" if check_only else "installed", rel))
    if check_only:
        return 0
    stamp = os.environ.get("PATCH_STAMP")
    # The helpers first: a patched file that is loaded before its helper exists
    # cannot start.
    for path, _, new_src in helpers:
        if stamp and os.path.exists(path):
            shutil.copy2(path, "%s.bak-faxsettle-%s" % (path, stamp))
        with open(path, "w") as handle:
            handle.write(new_src)
    for path, _, new_src in planned:
        if stamp:
            shutil.copy2(path, "%s.bak-faxsettle-%s" % (path, stamp))
        with open(path, "w") as handle:
            handle.write(new_src)
    return 0


if __name__ == "__main__":
    sys.exit(main())
