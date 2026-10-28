"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const PaymentController_1 = __importDefault(require("../controllers/Stripe/PaymentController"));
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const validator_1 = require("../middlewares/validator");
const PlanValidator_1 = require("../validators/PlanValidator");
const PaymentAmountAlertGuard_1 = require("../middlewares/PaymentAmountAlertGuard");
const SecurityActionGuard_1 = require("../middlewares/SecurityActionGuard");
const RateLimit_1 = require("../middlewares/RateLimit");
/*MCM_NUMBERS_ROUND3_V1*/
/* Two routes took the company to act on from the BODY: anybody signed in
   could pay to change another company's plan and seat count, or to end
   another company's trial, and had their card attached to that company's
   payment account. The company is the caller's own; another is refused
   (helpers/exposureStore: ownCompanyOnly). Changing the plan by paying for it
   also asks for the permission that asking for a plan change does
   (routers/planRoute), in the same mode. */
const exposureStore = require("../helpers/exposureStore");
const PermissionGuard_1 = require("../middlewares/PermissionGuard");
const planChangeGuardMode = String(process.env.PLAN_CHANGE_PERMISSION_MODE || "").trim().toLowerCase() === "report" ? { mode: "report" } : {};
const canChangePlan = (0, PermissionGuard_1.RequirePermission)("billing.action.change_plan", planChangeGuardMode);
const PaymentRoute = express_1.default.Router();
const Main = new PaymentController_1.default();
const paymentActionGuard = (0, SecurityActionGuard_1.createSecurityActionGuard)({
    ruleKey: "payment_action_velocity",
    message: "Too many payment actions.",
    contextBuilder: SecurityActionGuard_1.authenticatedUserScope,
});
const paymentAmountAlertGuardV2 = (0, PaymentAmountAlertGuard_1.createPaymentAmountAlertGuard)({
    maxDecimalPlaces: 2,
});
const renewalActionGuard = (0, SecurityActionGuard_1.createSecurityActionGuard)({
    ruleKey: "renewal_action_velocity",
    message: "Too many renewal requests.",
    contextBuilder: SecurityActionGuard_1.authenticatedUserScope,
});
PaymentRoute.post(`/plan-renew`, AuthMiddleware_1.default, require("../helpers/licensing/billingGuard").refuseIfLicensing /*MCM_LICENSING_V1*/, renewalActionGuard, (0, validator_1.validate)(PlanValidator_1.planRenewValidation), (0, responseHelper_1.catchErrors)(Main.renewPlanPayment));
PaymentRoute.post("/charge", AuthMiddleware_1.default, require("../helpers/licensing/billingGuard").refuseIfLicensing /*MCM_LICENSING_V1*/, exposureStore.ownCompanyOnly, canChangePlan, paymentActionGuard, (0, responseHelper_1.catchErrors)(Main.charge));
PaymentRoute.post("/add-fundV2", AuthMiddleware_1.default, paymentActionGuard, paymentAmountAlertGuardV2, (0, responseHelper_1.catchErrors)(Main.addFundV2));
/*MCM_STRIPE_MODES_V2*/
/* The event's own mode (livemode) chooses the keys: its signing secret, and
   every Stripe call made while it is handled. */
PaymentRoute.post(`/webhook/payment-status`, require("../middlewares/stripeWebhookMode").default, (0, responseHelper_1.catchErrors)(Main.paymentStatusWebhook));
PaymentRoute.post(`/initial-plan-payment`, RateLimit_1.RateLimit, (0, responseHelper_1.catchErrors)(Main.initialPlanPayment));
// Trial APIS
PaymentRoute.post("/upgrade-trial-plan", AuthMiddleware_1.default, require("../helpers/licensing/billingGuard").refuseIfLicensing /*MCM_LICENSING_V1*/, exposureStore.ownCompanyOnly, renewalActionGuard, (0, responseHelper_1.catchErrors)(Main.upgradeTrialPlan));
exports.default = PaymentRoute;
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
/*MCM_STRIPE_MODES_CUT 10525fd4a43f*/
