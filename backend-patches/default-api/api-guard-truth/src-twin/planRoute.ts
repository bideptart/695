import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import PlanController from "../controllers/PlanController";
import auth from "@/middlewares/AuthMiddleware";
import { validate } from "@/middlewares/validator";
import { buyExtraStorageValidation, getProratedCostValidation, getRateValidation, getSmsRateValidation } from "@/validators/PlanValidator";
import { PublicPlanFields } from "@/middlewares/PublicPlanFields";

const planRoute = express.Router();

const Main = new PlanController();

// Deliberately public and read-only: the logged-out pricing and sign-up pages depend on it. Narrowed, not gated.
planRoute.get("/info/:plan_uuid", PublicPlanFields(), catchErrors(Main.info));
planRoute.get("/list", PublicPlanFields(), catchErrors(Main.list));
planRoute.post("/change/request", auth, catchErrors(Main.changePlanRequest));
planRoute.get("/cancel/request/:uuid", auth, catchErrors(Main.cancelPlanRequest));

planRoute.post("/calculate-tax", catchErrors(Main.calculatePlanTax));
planRoute.post("/customize-plan", catchErrors(Main.customizePlan));
planRoute.post("/get-bucket-size", auth, catchErrors(Main.getCompanyBucketSize));
planRoute.post("/buy-extra-storage", auth, validate(buyExtraStorageValidation), catchErrors(Main.buyExtraStorage));
planRoute.post("/get-prorated-cost", auth, validate(getProratedCostValidation), catchErrors(Main.getProratedCost));
planRoute.post("/get-rate", auth, validate(getRateValidation), catchErrors(Main.getCountryMinutesRate));
planRoute.post("/get-sms-rate", auth, validate(getSmsRateValidation), catchErrors(Main.getSmsRate));


export default planRoute;
