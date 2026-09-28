import express from "express";
import { catchErrors } from "@/helpers/responseHelper";
import auth from "@/middlewares/AuthMiddleware";
import TenantCoachingController from "@/controllers/Tenant/TenantCoachingController";

const tenantCoachingRoute = express.Router();
const { coachingList, coachingMine, coachingGet, coachingSave, coachingDelete, screenSave, screenList } = new TenantCoachingController();

/* Coaching teams and agent screen recordings: a signed-in person of the company;
   tenant-api decides the rest (10 Sep 2026). */
tenantCoachingRoute.post("/coaching-team/list", auth, catchErrors(coachingList));
tenantCoachingRoute.get("/coaching-team/mine", auth, catchErrors(coachingMine));
tenantCoachingRoute.get("/coaching-team/:uuid", auth, catchErrors(coachingGet));
tenantCoachingRoute.post("/coaching-team/save", auth, catchErrors(coachingSave));
tenantCoachingRoute.delete("/coaching-team/:uuid", auth, catchErrors(coachingDelete));
tenantCoachingRoute.post("/screen-recording/save", auth, catchErrors(screenSave));
tenantCoachingRoute.post("/screen-recording/list", auth, catchErrors(screenList));

export default tenantCoachingRoute;
