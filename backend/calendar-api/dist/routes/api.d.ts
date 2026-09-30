import { Routes } from "./interfaces/IRoutesInterface";
import { CalendarController } from "@/controllers/CalendarController";
import { EventTaskController } from "@/controllers/EventTaskController";
export declare class ApiRoute implements Routes {
    path: string;
    router: import("express-serve-static-core").Router;
    calendar: CalendarController;
    eventTask: EventTaskController;
    constructor();
    private initializeRoutes;
}
