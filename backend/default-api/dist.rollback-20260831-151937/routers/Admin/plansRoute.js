"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../../helpers/responseHelper");
const PlansController_1 = __importDefault(require("../../controllers/Admin/PlansController"));
const validator_1 = require("../../middlewares/validator");
const PlanValidator_1 = require("../../validators/PlanValidator");
const AdminMiddleware_1 = __importDefault(require("../../middlewares/AdminMiddleware"));
const plansRoute = express_1.default.Router();
const Main = new PlansController_1.default();
plansRoute.post("/list", AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.list));
plansRoute.get("/info/:uuid", (0, responseHelper_1.catchErrors)(Main.info));
// plansRoute.post("/upsert/:uuid?", catchErrors(Main.upsert)); //in admin api phps
plansRoute.post("/create", (0, responseHelper_1.catchErrors)(Main.upsert));
plansRoute.put("/change-status/:uuid/:status", (0, responseHelper_1.catchErrors)(Main.changeStatus));
plansRoute.delete("/delete/:uuid", (0, responseHelper_1.catchErrors)(Main.remove));
plansRoute.post("/calculate-tax", (0, responseHelper_1.catchErrors)(Main.calculatePlanTax));
plansRoute.post("/customize-plan", (0, responseHelper_1.catchErrors)(Main.customizePlan));
plansRoute.post("/customize-plan-reply", (0, responseHelper_1.catchErrors)(Main.customizePlanReply));
plansRoute.get("/customize-plan-view", (0, responseHelper_1.catchErrors)(Main.customizePlanView));
plansRoute.post("/role-features", (0, responseHelper_1.catchErrors)(Main.addRoleBasedFeatures));
plansRoute.get("/role-features", (0, responseHelper_1.catchErrors)(Main.getRoleBasedFeatures));
plansRoute.post("/get-rate", (0, validator_1.validate)(PlanValidator_1.getRateValidation), (0, responseHelper_1.catchErrors)(Main.getCountryMinutesRate));
exports.default = plansRoute;
