import AdminNotificationController from "@/controllers/Admin/AdminNotificationController";
import { catchErrors } from "@/helpers/responseHelper";
import { validate } from "@/middlewares/validator";
import {
    adminNotificationCreateValidation,
    adminNotificationListValidation,
    adminNotificationUpdateValidation,
} from "@/validators/AdminNotificationValidator";
import express from "express";

const notificationsRoute = express.Router();
const main = new AdminNotificationController();

notificationsRoute.post("/create", validate(adminNotificationCreateValidation), catchErrors(main.create));
notificationsRoute.post("/update", validate(adminNotificationUpdateValidation), catchErrors(main.update));
notificationsRoute.post("/list", validate(adminNotificationListValidation), catchErrors(main.list));

export default notificationsRoute;
