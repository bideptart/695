"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const FaxController_1 = __importDefault(require("../controllers/FaxController"));
const responseHelper_1 = require("../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const validator_1 = require("../middlewares/validator");
const FaxValidator_1 = require("../validators/FaxValidator");
const faxRoute = express_1.default.Router();
const fax = new FaxController_1.default();
/*MCM_FAX_PURCHASE_RULES_V1*/
/*MCM_FAX_PURCHASE_RULES_V2*/
/* BUYING a fax number needs the permissions the portal gates on. The keys are
   the ones the saved role trees actually carry (`virtual_numbers.action.buy`,
   not `virtual_numbers.access.VIRTUAL_NUMBER.action.buy`, which no tree has).
   They follow PERMISSION_ENFORCE like every other guarded route; if a role is
   locked out that should not be, FAX_PERMISSION_MODE=report turns these (and
   only these) back into log lines until the role is fixed.

   USING a fax line - send, the two lists, "my fax lines" - carries no role key.
   The line is the licence: it is bought for one person, and FaxController and
   the SMS service both refuse a line that is not assigned to the caller. A role
   tick-box on top of that meant a line could be bought for somebody who was
   then refused the use of it. */
const PermissionGuard_1 = require("../middlewares/PermissionGuard");
const faxGuardMode = String(process.env.FAX_PERMISSION_MODE || "").trim().toLowerCase() === "report" ? { mode: "report" } : {};
const canBuyNumbers = (0, PermissionGuard_1.RequirePermission)("virtual_numbers.action.buy", faxGuardMode);
const canAssignNumbers = (0, PermissionGuard_1.RequirePermission)("virtual_numbers.action.assign_number", faxGuardMode);
/** Fax Routes **/
faxRoute.post("/send", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(fax.sendFax));
faxRoute.post("/to-number-list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(fax.faxToNumberList));
faxRoute.post("/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(fax.faxList));
faxRoute.post("/reserve-did-number", AuthMiddleware_1.default, canBuyNumbers, canAssignNumbers, (0, validator_1.validate)(FaxValidator_1.reserveFaxDidNumberValidation), (0, responseHelper_1.catchErrors)(fax.reserveFaxDidNumber));
faxRoute.post("/did/number/assigned", AuthMiddleware_1.default, (0, validator_1.validate)(FaxValidator_1.listDidSchema), (0, responseHelper_1.catchErrors)(fax.faxAssignedNumberList));
/** DID Number FAX Routes **/
faxRoute.post("/did/country/list", AuthMiddleware_1.default, canBuyNumbers, (0, validator_1.validate)(FaxValidator_1.paginationCountryListSchema), (0, responseHelper_1.catchErrors)(fax.faxDidCountryList));
faxRoute.post("/available-did-numbers", AuthMiddleware_1.default, canBuyNumbers, (0, validator_1.validate)(FaxValidator_1.availableDidNumbersValidation), (0, responseHelper_1.catchErrors)(fax.forFaxAvailableDidNumbers));
/*MCM_FAX_LICENCE_V1*/
/* Fax is a licence now (docs/FAX-LICENCE-MODEL.md). The old purchase answers
   409 to anybody who could have used it, whatever they send - so its validator
   is gone and its handler is the retired one. Adding a line, and giving one
   to somebody else, keep the two buying permissions; reading the licence and
   one's own usage needs only a session, and the controller decides how much
   of either the caller sees. */
faxRoute.post("/buy-did-numbers", AuthMiddleware_1.default, canBuyNumbers, canAssignNumbers, (0, responseHelper_1.catchErrors)(fax.buyFaxDidNumberRetired));
faxRoute.post("/licence", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(fax.faxLicence));
faxRoute.post("/assign-line", AuthMiddleware_1.default, canBuyNumbers, canAssignNumbers, (0, responseHelper_1.catchErrors)(fax.assignFaxLine));
faxRoute.post("/usage", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(fax.faxUsage));
/*MCM_NUMBERS_ROUND3_V1*/
/* A company's fax history. A session is all the route asks for, as for usage:
   the controller decides whose lines the caller is shown. */
faxRoute.post("/ledger", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(fax.faxLedger));
faxRoute.post("/reassign-line", AuthMiddleware_1.default, canBuyNumbers, canAssignNumbers, (0, responseHelper_1.catchErrors)(fax.reassignFaxLine));
/*MCM_TELNYX_WEBHOOK_SIGNATURE_V1*/
const TelnyxWebhookAuth_1 = require("../middlewares/TelnyxWebhookAuth");
/* Telnyx has no session, so these cannot sit behind `auth` - they sit behind a
   signature check instead. Until this existed they checked nothing: anything
   that could reach the URL could write a fax event into a tenant's history,
   forge a delivery receipt, or fail a delivered fax, which refunds it.

   Installed in OBSERVE mode: it logs the verdict and lets the request through.
   Not finished until TELNYX_WEBHOOK_MODE is set to enforce. */
/*MCM_NUMBERS_ROUND3_V1*/
/* What the carrier is answered is decided in one place
   (helpers/numbersRound3: carrierWebhook): `{ success: true }` and nothing
   else - not the event back, not whose line it was, and the same for a number
   that is ours as for one that is not - or a bare 503 when the event should be
   sent again. The router's usual error wrapper would have answered an error
   with its sentence. */
faxRoute.post("/webhook/inbound", TelnyxWebhookAuth_1.default, require("../helpers/numbersRound3").carrierWebhook(fax.handleInboundFaxWebhook, "inbound"));
faxRoute.post("/webhook/failover", TelnyxWebhookAuth_1.default, require("../helpers/numbersRound3").carrierWebhook(fax.handleFaxFailoverWebhook, "failover"));
exports.default = faxRoute;
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
