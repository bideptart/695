import { Router } from "express";
import Validator from "@/middleware/Validator";
import { Routes } from "./interfaces/IRoutesInterface";
import { emailValidation, normalPushNotification, notificationSend, pushNotification } from "@/schema/Notification";
import { NotificationController } from "@/controllers/NotificationController";
import { ApiErrors } from "@/constants/ApiErrors";

export class ApiRoute implements Routes {
    public path = "/api/v1";
    public router = Router();
    public notification = new NotificationController();

    constructor() {
        this.initializeRoutes();
    }

    private initializeRoutes() {
        this.router.get(`/`, this.notification.serverVersion);
        this.router.post(`${this.path}/send-email`, Validator(emailValidation, 'body'), this.notification.sendEmail);

        this.router.post(`${this.path}/notification/push`, Validator(pushNotification, 'body'), this.notification.pushNotification);  // VoIP & call
        this.router.post(`${this.path}/push-notification`, Validator(normalPushNotification, 'body'), this.notification.normalPushNotification);

        this.router.post(`${this.path}/notification/send`, Validator(notificationSend, 'body'), this.notification.notificationSend); // Global notification

        this.router.use(`/*`, (req, res) => {
            res.status(ApiErrors.NotFound.status).send(ApiErrors.NotFound);
        });
    }
}
