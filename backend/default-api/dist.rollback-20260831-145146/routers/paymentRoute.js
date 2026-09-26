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
const PaymentRoute = express_1.default.Router();
const Main = new PaymentController_1.default();
const paymentActionGuard = (0, SecurityActionGuard_1.createSecurityActionGuard)({
    ruleKey: "payment_action_velocity",
    message: "Too many payment actions.",
    contextBuilder: SecurityActionGuard_1.authenticatedUserScope,
});
const paymentAmountAlertGuard = (0, PaymentAmountAlertGuard_1.createPaymentAmountAlertGuard)({
    amountField: "amount",
});
const paymentAmountAlertGuardV2 = (0, PaymentAmountAlertGuard_1.createPaymentAmountAlertGuard)({
    maxDecimalPlaces: 2,
});
const renewalActionGuard = (0, SecurityActionGuard_1.createSecurityActionGuard)({
    ruleKey: "renewal_action_velocity",
    message: "Too many renewal requests.",
    contextBuilder: SecurityActionGuard_1.authenticatedUserScope,
});
PaymentRoute.post(`/plan-renew`, AuthMiddleware_1.default, renewalActionGuard, (0, validator_1.validate)(PlanValidator_1.planRenewValidation), (0, responseHelper_1.catchErrors)(Main.renewPlanPayment));
PaymentRoute.post("/charge", AuthMiddleware_1.default, paymentActionGuard, (0, responseHelper_1.catchErrors)(Main.charge));
PaymentRoute.post("/add-fund", AuthMiddleware_1.default, paymentActionGuard, paymentAmountAlertGuard, (0, responseHelper_1.catchErrors)(Main.addFund));
PaymentRoute.post("/add-fundV2", AuthMiddleware_1.default, paymentActionGuard, paymentAmountAlertGuardV2, (0, responseHelper_1.catchErrors)(Main.addFundV2));
PaymentRoute.get("/info/:uuid", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.info));
PaymentRoute.post("/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.list));
PaymentRoute.delete("/delete/:uuid", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.remove));
PaymentRoute.post(`/webhook/payment-status`, (0, responseHelper_1.catchErrors)(Main.paymentStatusWebhook));
PaymentRoute.post(`/initial-plan-payment`, (0, responseHelper_1.catchErrors)(Main.initialPlanPayment));
// Trial APIS
PaymentRoute.post("/upgrade-trial-plan", AuthMiddleware_1.default, renewalActionGuard, (0, responseHelper_1.catchErrors)(Main.upgradeTrialPlan));
exports.default = PaymentRoute;
