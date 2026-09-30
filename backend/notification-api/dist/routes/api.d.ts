import { Routes } from "./interfaces/IRoutesInterface";
import { NotificationController } from "@/controllers/NotificationController";
export declare class ApiRoute implements Routes {
    path: string;
    router: import("express-serve-static-core").Router;
    notification: NotificationController;
    constructor();
    private initializeRoutes;
}
