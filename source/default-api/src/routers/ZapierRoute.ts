import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import auth from "../middlewares/AuthMiddleware";
import ZapierController from "@/controllers/Zapier/ZapierController";
const ZapierRoute = express.Router();

const Main = new ZapierController();

ZapierRoute.get("/user/authorization", catchErrors(Main.checkUserAuthorization));
ZapierRoute.get("/trigger/did/number", catchErrors(Main.getUserDidNumbers));
ZapierRoute.get("/trigger/sms/send", catchErrors(Main.sendSms));
ZapierRoute.get("/trigger/contact/create", catchErrors(Main.createContact));
ZapierRoute.get("/trigger/contact/validate", catchErrors(Main.validateContact));

export default ZapierRoute;
