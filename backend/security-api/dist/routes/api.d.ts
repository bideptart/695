import { Routes } from "./interfaces/IRoutesInterface";
import { AlertController } from "@/controllers/AlertController";
import { OtpCountryController } from "@/controllers/OtpCountryController";
import { OtpDestinationController } from "@/controllers/OtpDestinationController";
export declare class ApiRoute implements Routes {
    path: string;
    router: import("express-serve-static-core").Router;
    alert: AlertController;
    otpCountry: OtpCountryController;
    otpDestination: OtpDestinationController;
    constructor();
    private initializeRoutes;
}
