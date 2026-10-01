#!/usr/bin/env python3
"""Applies the fax purchase rules to a default-api dist/ tree.

    patch_dist.py <dist dir> --check     say what would change, write nothing
    patch_dist.py <dist dir>             write

Used twice by apply-fax-purchase-rules.sh: on a scratch copy, which the tests
then run against, and on the live tree - so what is tested is what is installed.

Every edit is an exact-text anchor that must occur exactly once. If default-api
has changed underneath, this stops and names the anchor rather than guessing.
A file that already carries the marker is left alone.
"""
import os
import shutil
import sys

MARKER = "MCM_FAX_PURCHASE_RULES_V1"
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


def fax_route(src):
    src = after(src, 'const fax = new FaxController_1.default();\n', '''/*MCM_FAX_PURCHASE_RULES_V1*/
/* These routes used to check that somebody was signed in and nothing else, so
   the portal's own screen was the only thing deciding who could buy a fax
   number or read a fax. The keys are the ones the portal gates on and the ones
   the saved role trees actually carry (`virtual_numbers.action.buy`, not
   `virtual_numbers.access.VIRTUAL_NUMBER.action.buy`, which no tree has).

   They follow PERMISSION_ENFORCE like every other guarded route. If a role is
   locked out that should not be, FAX_PERMISSION_MODE=report in the environment
   turns these (and only these) back into log lines until the role is fixed. */
const PermissionGuard_1 = require("../middlewares/PermissionGuard");
const faxGuardMode = String(process.env.FAX_PERMISSION_MODE || "").trim().toLowerCase() === "report" ? { mode: "report" } : {};
const canFax = (0, PermissionGuard_1.RequirePermission)("messages.action.send_fax", faxGuardMode);
const canBuyNumbers = (0, PermissionGuard_1.RequirePermission)("virtual_numbers.action.buy", faxGuardMode);
const canAssignNumbers = (0, PermissionGuard_1.RequirePermission)("virtual_numbers.action.assign_number", faxGuardMode);
''', 'faxRoute controller')
    routes = [
        ('faxRoute.post("/send", AuthMiddleware_1.default, ', 'canFax, '),
        ('faxRoute.post("/to-number-list", AuthMiddleware_1.default, ', 'canFax, '),
        ('faxRoute.post("/list", AuthMiddleware_1.default, ', 'canFax, '),
        ('faxRoute.post("/did/number/assigned", AuthMiddleware_1.default, ', 'canFax, '),
        ('faxRoute.post("/did/country/list", AuthMiddleware_1.default, ', 'canBuyNumbers, '),
        ('faxRoute.post("/available-did-numbers", AuthMiddleware_1.default, ', 'canBuyNumbers, '),
        ('faxRoute.post("/reserve-did-number", AuthMiddleware_1.default, ', 'canBuyNumbers, canAssignNumbers, '),
        ('faxRoute.post("/buy-did-numbers", AuthMiddleware_1.default, ', 'canBuyNumbers, canAssignNumbers, '),
    ]
    for anchor, guard in routes:
        src = after(src, anchor, guard, anchor.split('"')[1])
    return src


def fax_controller(src):
    src = after(src, 'const CompanyUsageBillingHelper_1 = __importDefault(require("../helpers/CompanyUsageBillingHelper"));\n',
                '/*MCM_FAX_PURCHASE_RULES_V1*/\nconst faxPurchaseRules = require("../helpers/faxPurchaseRules");\n', 'controller imports')

    src = after(src, '''            if (!company_uuid || !user_uuid || !didNumber) {
                throw this.createAppError("Invalid fax DID reservation request.", 422);
            }
''', '''            /* A reservation takes the number off the carrier's shelf, so it is
               held to the same rules as the purchase it leads to. */
            const reserveRule = faxPurchaseRules.checkUsLocalNumber(didNumber);
            if (!reserveRule.ok) {
                throw this.createAppError(reserveRule.message, 422);
            }
            yield this.assertFaxPurchaseAllowed(company_uuid);
''', 'reserve')

    src = before(src, '''                const result = yield TelnyxService_1.TelnyxService.availableDidNumbers(request.body, companyUuid);''',
                 '''                const searchRule = faxPurchaseRules.checkFaxOffer({ countryIso: request.body.country_code, numberType: request.body.number_type });
                if (!searchRule.ok) {
                    return this.sendError(res, searchRule.message, null, 422);
                }
''', 'available')

    src = after(src, '''            if (!companyUuid || !userUuid || !didNumber) {
                throw this.createAppError("Invalid fax DID purchase request.", 422);
            }
''', '''            const offerRule = faxPurchaseRules.checkFaxOffer({ countryIso: request.body.country_iso, didType: request.body.did_type || "L" });
            if (!offerRule.ok) {
                throw this.createAppError(offerRule.message, 422);
            }
            const numberRule = faxPurchaseRules.checkUsLocalNumber(didNumber);
            if (!numberRule.ok) {
                throw this.createAppError(numberRule.message, 422);
            }
            yield this.assertFaxPurchaseAllowed(companyUuid);
            /* Who the line is for. The number used to be provisioned to whoever
               paid, and the browser then moved it - which never happened if the
               tab was closed first. Named here, checked here, and carried on the
               payment so the webhook can provision it to the right person. */
            const assignToUserUuid = String(request.body.assign_to_user_uuid === null || request.body.assign_to_user_uuid === undefined ? "" : request.body.assign_to_user_uuid).trim();
            if (assignToUserUuid) {
                const assignee = yield User_1.default.findOne({
                    where: { uuid: assignToUserUuid },
                    attributes: ["uuid", "company_uuid"],
                });
                const assigneeRule = faxPurchaseRules.checkAssignee(assignee, companyUuid);
                if (!assigneeRule.ok) {
                    throw this.createAppError(assigneeRule.message, 422);
                }
            }
''', 'buy')

    src = after(src, '''                user_uuid: userUuid,
                company_uuid: companyUuid,
                did_ids: didNumber,
''', '''                did_assign_user_uuid: assignToUserUuid,
''', 'buy metadata')

    src = before(src, '''    createAppError(message, statusCode) {''', '''    /* Trial and expired plans cannot add numbers. The portal says so before the
       request is sent; this is the same rule for a request sent by hand. */
    assertFaxPurchaseAllowed(companyUuid) {
        return __awaiter(this, void 0, void 0, function* () {
            const company = yield Company_1.default.findOne({
                where: { uuid: companyUuid },
                attributes: ["uuid", "is_trial", "plan_status"],
            });
            const planRule = faxPurchaseRules.checkPlanState(company);
            if (!planRule.ok) {
                throw this.createAppError(planRule.message, 403);
            }
        });
    }
''', 'controller method')
    return src


def fax_validator(src):
    return before(src, '''    save: joi_1.default.boolean().default(false),
}).unknown(false);''', '''    /*MCM_FAX_PURCHASE_RULES_V1*/
    assign_to_user_uuid: joi_1.default.string().trim().uuid().allow("", null).optional().messages({
        "string.guid": "assign_to_user_uuid must be a valid UUID.",
    }),
''', 'buy validator')


def payment_controller(src):
    return edit(src, '''                        site_uuid: requestedData.site || null,
                        user_uuid: resolvedUser.uuid,
                        created_by: resolvedUser.uuid,
                        did_number: didNumber,''', '''                        site_uuid: requestedData.site || null,
                        /*MCM_FAX_PURCHASE_RULES_V1*/
                        /* The person the line was bought for, checked when the
                           payment was authorised; the buyer when nobody was named. */
                        user_uuid: require("../../helpers/faxPurchaseRules").ownerOfPurchasedNumber(metadata, resolvedUser.uuid),
                        created_by: resolvedUser.uuid,
                        did_number: didNumber,''', 'provisioning owner')


def sms_v1_route(src):
    src = before(src, 'smsV1Route.get(`/webhook/fax`, (_req, res) => {', '''/*MCM_FAX_PURCHASE_RULES_V1*/
/* The two older fax webhook addresses store whatever is posted to them. Nothing
   is configured to call them any more, but they answered anybody. They now sit
   behind the same signature check as /api/fax/webhook/*: logged while that is
   in observe mode, refused once it is set to enforce. */
const legacyFaxWebhookAuth = require("../middlewares/TelnyxWebhookAuth").default;
''', 'legacy webhook require')
    src = edit(src, 'smsV1Route.post(`/webhook/fax`, (0, responseHelper_1.catchErrors)(webhookFax));',
               'smsV1Route.post(`/webhook/fax`, legacyFaxWebhookAuth, (0, responseHelper_1.catchErrors)(webhookFax));', 'legacy webhook')
    src = edit(src, 'smsV1Route.post(`/webhook/fax-failover`, (0, responseHelper_1.catchErrors)(webhookFaxFailover));',
               'smsV1Route.post(`/webhook/fax-failover`, legacyFaxWebhookAuth, (0, responseHelper_1.catchErrors)(webhookFaxFailover));', 'legacy failover webhook')
    return src


FILES = [
    ("routers/faxRoute.js", fax_route),
    ("controllers/FaxController.js", fax_controller),
    ("validators/FaxValidator.js", fax_validator),
    ("controllers/Stripe/PaymentController.js", payment_controller),
    ("routers/smsV1Route.js", sms_v1_route),
]
HELPER = "helpers/faxPurchaseRules.js"


def main():
    if len(sys.argv) < 2:
        sys.stderr.write(__doc__)
        return 2
    dist = sys.argv[1]
    check_only = "--check" in sys.argv[2:]
    planned = []
    try:
        for rel, patch in FILES:
            path = os.path.join(dist, rel)
            src = open(path).read()
            if MARKER in src:
                print("   already patched: %s" % rel)
                continue
            planned.append((path, rel, patch(src)))
    except Stop as stop:
        sys.stderr.write("STOPPING: %s (%s). The file has changed; re-cut the patch.\n" % (stop, rel))
        return 3
    helper_src = open(os.path.join(HERE, "faxPurchaseRules.js")).read()
    helper_path = os.path.join(dist, HELPER)
    helper_same = os.path.exists(helper_path) and open(helper_path).read() == helper_src
    for _, rel, _ in planned:
        print("   %s: %s" % ("would patch" if check_only else "patched", rel))
    if not helper_same:
        print("   %s: %s" % ("would install" if check_only else "installed", HELPER))
    if check_only:
        return 0
    stamp = os.environ.get("PATCH_STAMP")
    for path, _, new_src in planned:
        if stamp:
            shutil.copy2(path, "%s.bak-faxrules-%s" % (path, stamp))
        with open(path, "w") as handle:
            handle.write(new_src)
    if not helper_same:
        with open(helper_path, "w") as handle:
            handle.write(helper_src)
    return 0


if __name__ == "__main__":
    sys.exit(main())
