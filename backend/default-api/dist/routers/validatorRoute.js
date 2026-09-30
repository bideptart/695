"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const ValidatorController_1 = __importDefault(require("../controllers/ValidatorController"));
const SignupIdentityValidationGuard_1 = require("../middlewares/SignupIdentityValidationGuard");
const RateLimit_1 = require("../middlewares/RateLimit"); // signup-hardening
const validatorRoute = express_1.default.Router();
/* signup-lead-gate / signup-captcha-shared: the human check on partial bodies.
   It used to be defined here with no memo, so a token this route had just spent
   with Cloudflare was refused a moment later on /send-otp-signup and the pop-up
   could never get past its first box. It is now the shared guard, over the same
   memo authRoute uses. Which bodies are asked has not changed: partial only. */
const SignupCaptchaGuard_1 = require("../middlewares/SignupCaptchaGuard");
const partialBodyCaptchaGuard = SignupCaptchaGuard_1.partialBodyCaptchaGuard;
const { did, account } = new ValidatorController_1.default();
validatorRoute.post("/did", (0, responseHelper_1.catchErrors)(did));
validatorRoute.post("/account", RateLimit_1.RateLimit, partialBodyCaptchaGuard /* signup-lead-gate */, SignupIdentityValidationGuard_1.signupIdentityValidationGuardOptional /* signup-lead-gate */, require("../middlewares/SignupPlanGuard").signupPlanGuardOptional /* signup-phone-check-104-131 */, (0, responseHelper_1.catchErrors)(account));
exports.default = validatorRoute;
