import express from "express";
import { catchErrors } from "@/helpers/responseHelper";
import PlansController from "@/controllers/Admin/PlansController";
import { validate } from "@/middlewares/validator";
import { getRateValidation } from "@/validators/PlanValidator";
import adminAuth from "@/middlewares/AdminMiddleware";

const plansRoute = express.Router();
const Main = new PlansController()

plansRoute.post("/list", adminAuth, catchErrors(Main.list));
plansRoute.get("/info/:uuid", catchErrors(Main.info));
// plansRoute.post("/upsert/:uuid?", catchErrors(Main.upsert)); //in admin api phps
plansRoute.post("/create", catchErrors(Main.upsert));
plansRoute.put("/change-status/:uuid/:status", catchErrors(Main.changeStatus));
plansRoute.delete("/delete/:uuid", catchErrors(Main.remove));
plansRoute.post("/calculate-tax", catchErrors(Main.calculatePlanTax));
plansRoute.post("/customize-plan", catchErrors(Main.customizePlan));
plansRoute.post("/customize-plan-reply", catchErrors(Main.customizePlanReply));
plansRoute.get("/customize-plan-view", catchErrors(Main.customizePlanView));
plansRoute.post("/role-features", catchErrors(Main.addRoleBasedFeatures));
plansRoute.get("/role-features", catchErrors(Main.getRoleBasedFeatures));
plansRoute.post("/get-rate", validate(getRateValidation), catchErrors(Main.getCountryMinutesRate));

export default plansRoute;

