"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const ValidatorController_1 = __importDefault(require("../controllers/ValidatorController"));
const SignupIdentityValidationGuard_1 = require("../middlewares/SignupIdentityValidationGuard");
const validatorRoute = express_1.default.Router();
const { did, account } = new ValidatorController_1.default();
validatorRoute.post("/did", (0, responseHelper_1.catchErrors)(did));
validatorRoute.post("/account", SignupIdentityValidationGuard_1.signupIdentityValidationGuard, (0, responseHelper_1.catchErrors)(account));
exports.default = validatorRoute;
