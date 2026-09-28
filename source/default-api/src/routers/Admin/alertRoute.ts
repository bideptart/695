import AlertController from "@/controllers/Admin/AlertController";
import { catchErrors } from "@/helpers/responseHelper";
import adminAuth from "@/middlewares/AdminMiddleware";
import { validate } from "@/middlewares/validator";
import { alertRecipientsUpdate, alertRulesUpdate } from "@/validators/AlertValidator";
import express from "express";

const alertRoute = express.Router();
const Main = new AlertController();

alertRoute.get("/recipients", adminAuth, catchErrors(Main.recipients));
alertRoute.put("/recipients", adminAuth, validate(alertRecipientsUpdate), catchErrors(Main.saveRecipients));
alertRoute.get("/rules", adminAuth, catchErrors(Main.rules));
alertRoute.put("/rules", adminAuth, validate(alertRulesUpdate), catchErrors(Main.saveRules));
alertRoute.post("/list", adminAuth, catchErrors(Main.list));
alertRoute.get("/:uuid", adminAuth, catchErrors(Main.detail));
alertRoute.post("/:uuid/acknowledge", adminAuth, catchErrors(Main.acknowledge));
alertRoute.post("/:uuid/resolve", adminAuth, catchErrors(Main.resolve));
alertRoute.post("/:uuid/release-block", adminAuth, catchErrors(Main.releaseBlock));

export default alertRoute;
