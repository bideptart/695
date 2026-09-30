import { Routes } from "./interfaces/IRoutesInterface";
import { MeetingController } from "@/controllers/MeetingController";
export declare class ApiRoute implements Routes {
    path: string;
    router: import("express-serve-static-core").Router;
    room: MeetingController;
    constructor();
    private initializeRoutes;
}
