import express from "express";
import { catchErrors } from "../../helpers/responseHelper";
import auth from "@/middlewares/AuthMiddleware";
import TenantForwardingActionController from "@/controllers/Tenant/TenantForwardingActionController";
import { validate } from "@/middlewares/validator";
import { validateForwardingActionType } from "@/validators/TenantValidator";
const tenantForwardingActionRoute = express.Router();

const { list } = new TenantForwardingActionController();
tenantForwardingActionRoute.post("/forwarding-action/type", auth, validate(validateForwardingActionType), catchErrors(list));


export default tenantForwardingActionRoute;
