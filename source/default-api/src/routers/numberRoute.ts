import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import auth from "../middlewares/AuthMiddleware";
import DidController from "@/controllers/DID/DidController";
import { AuditTrail, NUMBER_RELEASE_RULES } from "@/middlewares/AuditTrail";

const { list, release } = new DidController();

const numberRoute = express.Router();

/* Records successful admin changes on this router (audit row 9.10). */
numberRoute.use(AuditTrail(NUMBER_RELEASE_RULES));
numberRoute.post("/list", auth, catchErrors(list));
numberRoute.get("/release/:uuid", auth, catchErrors(release));


export default numberRoute;
