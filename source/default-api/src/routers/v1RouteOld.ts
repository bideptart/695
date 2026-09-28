import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import auth from "../middlewares/AuthMiddleware";
import V1Controller from "@/controllers/V1/V1Controller";

const { sendMessage, smsList, chatList, incomingSms } = new V1Controller();

const v1RouteOld = express.Router();

v1RouteOld.post("/send-sms", auth, catchErrors(sendMessage));
v1RouteOld.post("/sms-list", auth, catchErrors(smsList));
v1RouteOld.post("/individual-chat", auth, catchErrors(chatList));
v1RouteOld.post("/webhook/incoming-sms", catchErrors(incomingSms));


export default v1RouteOld;
