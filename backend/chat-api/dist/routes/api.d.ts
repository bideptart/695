import { Routes } from "./interfaces/IRoutesInterface";
import { AuthController } from "@/controllers/AuthController";
import { LogController } from "@/controllers/LogController";
import { ChatController } from "@/controllers/ChatController";
import { MeetingController } from "@/controllers/MeetingController";
export declare class ApiRoute implements Routes {
    path: string;
    router: import("express-serve-static-core").Router;
    auth: AuthController;
    logs: LogController;
    chat: ChatController;
    meeting: MeetingController;
    constructor();
    private initializeRoutes;
}
