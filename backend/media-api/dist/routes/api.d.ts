import { Routes } from "./interfaces/IRoutesInterface";
import { MediaController } from "@/controllers/MediaController";
export declare class ApiRoute implements Routes {
    path: string;
    router: import("express-serve-static-core").Router;
    media: MediaController;
    constructor();
    private initializeRoutes;
}
