"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const PlanController_1 = __importDefault(require("../controllers/PlanController"));
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const validator_1 = require("../middlewares/validator");
const PlanValidator_1 = require("../validators/PlanValidator");
/*MCM_NUMBERS_ROUND3_V1*/
/* ASKING for the company's plan to change, or to stop, at its next billing
   date - and withdrawing that - asked only that somebody was signed in: any
   member could schedule the whole company's cancellation with a hand-made
   request. They ask now for the permission the role editor shows for it,
   `billing.action.change_plan` (the key the Billing screen already hides its
   Change plan button by), following PERMISSION_ENFORCE. The account owner
   passes, as everywhere. If an administrator who should be able to is
   refused, PLAN_CHANGE_PERMISSION_MODE=report in .env (and a restart) turns
   these two - and only these - back into log lines until the role is put
   right. */
const PermissionGuard_1 = require("../middlewares/PermissionGuard");
const planChangeGuardMode = String(process.env.PLAN_CHANGE_PERMISSION_MODE || "").trim().toLowerCase() === "report" ? { mode: "report" } : {};
const canChangePlan = (0, PermissionGuard_1.RequirePermission)("billing.action.change_plan", planChangeGuardMode);
/*MCM_NUMBERS_ROUND3_V1*/
/* The tax quote is asked for by people who have no account yet (the sign-up's
   price), so it has no sign-in - and it answered ANY company's billing address
   and plan price to anybody who put that company's id in the body. A request
   that names no company goes through as it is; one that names a company must
   come with a session or the sign-up's token, and the company must be the
   caller's own (helpers/exposureStore: ownCompanyWhenNamed). The contact form
   on the pricing page is for people who are not signed in by design; it is
   held to the strict per-address limit that guards the other open forms. */
const exposureStore = require("../helpers/exposureStore");
const RateLimit_1 = require("../middlewares/RateLimit");
const planRoute = express_1.default.Router();
const Main = new PlanController_1.default();
planRoute.get("/info/:plan_uuid", (0, responseHelper_1.catchErrors)(Main.info));
planRoute.get("/list", (0, responseHelper_1.catchErrors)(Main.list));
planRoute.post("/change/request", AuthMiddleware_1.default, canChangePlan, (0, responseHelper_1.catchErrors)(Main.changePlanRequest));
planRoute.get("/cancel/request/:uuid", AuthMiddleware_1.default, canChangePlan, (0, responseHelper_1.catchErrors)(Main.cancelPlanRequest));
planRoute.post("/calculate-tax", exposureStore.ownCompanyWhenNamed, (0, responseHelper_1.catchErrors)(Main.calculatePlanTax));
planRoute.post("/customize-plan", RateLimit_1.RateLimit, (0, responseHelper_1.catchErrors)(Main.customizePlan));
planRoute.post("/get-bucket-size", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.getCompanyBucketSize));
planRoute.post("/buy-extra-storage", AuthMiddleware_1.default, (0, validator_1.validate)(PlanValidator_1.buyExtraStorageValidation), (0, responseHelper_1.catchErrors)(Main.buyExtraStorage));
planRoute.post("/get-prorated-cost", AuthMiddleware_1.default, (0, validator_1.validate)(PlanValidator_1.getProratedCostValidation), (0, responseHelper_1.catchErrors)(Main.getProratedCost));
planRoute.post("/get-rate", AuthMiddleware_1.default, (0, validator_1.validate)(PlanValidator_1.getRateValidation), (0, responseHelper_1.catchErrors)(Main.getCountryMinutesRate));
planRoute.post("/get-sms-rate", AuthMiddleware_1.default, (0, validator_1.validate)(PlanValidator_1.getSmsRateValidation), (0, responseHelper_1.catchErrors)(Main.getSmsRate));
exports.default = planRoute;
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
