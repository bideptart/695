import express from "express";
import { catchErrors } from "../../helpers/responseHelper";
import { SmsController } from "@/controllers/SmsController";

const smsV1Route = express.Router();

const Main = new SmsController();

//admin/sms/list
/** SMS Routes **/
smsV1Route.post("/list", catchErrors(Main.smsLogs));
export default smsV1Route;
