import { ContactController } from "@/controllers/ContactController";
import { Routes } from "./interfaces/IRoutesInterface";
export declare class ApiRoute implements Routes {
    path: string;
    router: import("express-serve-static-core").Router;
    contact: ContactController;
    private contactUpload;
    constructor();
    private initializeRoutes;
}
