import { Routes } from "./interfaces/IRoutesInterface";
import { SmsController } from "@/controllers/SmsController";
import { TendDlcBrandController } from "@/controllers/TenDlcBrandController";
export declare class ApiRoute implements Routes {
    path: string;
    router: import("express-serve-static-core").Router;
    sms: SmsController;
    brand: TendDlcBrandController;
    constructor();
    private initializeRoutes;
}
