import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import PaymentController from "../controllers/Stripe/PaymentController";
import auth from "../middlewares/AuthMiddleware";
import { validate } from "@/middlewares/validator";
import { planRenewValidation} from "@/validators/PlanValidator";
import { createPaymentAmountAlertGuard } from "@/middlewares/PaymentAmountAlertGuard";
import {
    authenticatedUserScope,
    createSecurityActionGuard,
} from "@/middlewares/SecurityActionGuard";
import { RateLimit } from "@/middlewares/RateLimit";
const PaymentRoute = express.Router();

const Main = new PaymentController();

const paymentActionGuard = createSecurityActionGuard({
    ruleKey: "payment_action_velocity",
    message: "Too many payment actions.",
    contextBuilder: authenticatedUserScope,
});
const paymentAmountAlertGuardV2 = createPaymentAmountAlertGuard({
    maxDecimalPlaces: 2,
});
const renewalActionGuard = createSecurityActionGuard({
    ruleKey: "renewal_action_velocity",
    message: "Too many renewal requests.",
    contextBuilder: authenticatedUserScope,
});

PaymentRoute.post(`/plan-renew`, auth, renewalActionGuard, validate(planRenewValidation), catchErrors(Main.renewPlanPayment));
PaymentRoute.post("/charge", auth, paymentActionGuard, catchErrors(Main.charge));
PaymentRoute.post("/add-fundV2", auth, paymentActionGuard, paymentAmountAlertGuardV2, catchErrors(Main.addFundV2));
PaymentRoute.post(`/webhook/payment-status`, catchErrors(Main.paymentStatusWebhook));
PaymentRoute.post(`/initial-plan-payment`, RateLimit, catchErrors(Main.initialPlanPayment));


// Trial APIS

PaymentRoute.post("/upgrade-trial-plan", auth, renewalActionGuard, catchErrors(Main.upgradeTrialPlan));

export default PaymentRoute;
