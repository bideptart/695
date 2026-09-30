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
/** Fax Routes **/
faxRoute.post("/send", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(fax.sendFax));
faxRoute.post("/to-number-list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(fax.faxToNumberList));
faxRoute.post("/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(fax.faxList));
faxRoute.post("/reserve-did-number", AuthMiddleware_1.default, (0, validator_1.validate)(FaxValidator_1.reserveFaxDidNumberValidation), (0, responseHelper_1.catchErrors)(fax.reserveFaxDidNumber));
faxRoute.post("/did/number/assigned", AuthMiddleware_1.default, (0, validator_1.validate)(FaxValidator_1.listDidSchema), (0, responseHelper_1.catchErrors)(fax.faxAssignedNumberList));
/** DID Number FAX Routes **/
faxRoute.post("/did/country/list", AuthMiddleware_1.default, (0, validator_1.validate)(FaxValidator_1.paginationCountryListSchema), (0, responseHelper_1.catchErrors)(fax.faxDidCountryList));
faxRoute.post("/available-did-numbers", AuthMiddleware_1.default, (0, validator_1.validate)(FaxValidator_1.availableDidNumbersValidation), (0, responseHelper_1.catchErrors)(fax.forFaxAvailableDidNumbers));
faxRoute.post("/buy-did-numbers", AuthMiddleware_1.default, (0, validator_1.validate)(FaxValidator_1.buyFaxDidNumberValidation), (0, responseHelper_1.catchErrors)(fax.buyFaxDidNumber));
/*MCM_TELNYX_WEBHOOK_SIGNATURE_V1*/
const TelnyxWebhookAuth_1 = require("../middlewares/TelnyxWebhookAuth");
/* Telnyx has no session, so these cannot sit behind `auth` - they sit behind a
   signature check instead. Until this existed they checked nothing: anything
   that could reach the URL could write a fax event into a tenant's history,
   forge a delivery receipt, or fail a delivered fax, which refunds it.

   Installed in OBSERVE mode: it logs the verdict and lets the request through.
   Not finished until TELNYX_WEBHOOK_MODE is set to enforce. */
faxRoute.post("/webhook/inbound", TelnyxWebhookAuth_1.default, (0, responseHelper_1.catchErrors)(fax.handleInboundFaxWebhook));
faxRoute.post("/webhook/failover", TelnyxWebhookAuth_1.default, (0, responseHelper_1.catchErrors)(fax.handleFaxFailoverWebhook));
exports.default = faxRoute;
