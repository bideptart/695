import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import AuthController from "../controllers/AuthController";
import ValidatorController from "@/controllers/ValidatorController";
import { signupIdentityValidationGuard } from "@/middlewares/SignupIdentityValidationGuard";
import { RateLimit } from "@/middlewares/RateLimit";
const validatorRoute = express.Router();

const { did, account } = new ValidatorController() as { did: Function, account: Function };

validatorRoute.post("/did", catchErrors(did));
validatorRoute.post("/account", RateLimit, signupIdentityValidationGuard, catchErrors(account));

export default validatorRoute;
