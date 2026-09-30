import { Routes } from "./interfaces/IRoutesInterface";
import { CRMController } from "@/controllers/CRMController";
import { SalesforceController } from "@/controllers/SalesforceController";
import { HubspotController } from "@/controllers/HubspotController";
import { ZohoController } from "@/controllers/ZohoController";
import { PipedriveController } from "@/controllers/PipedriveController";
import { MondayController } from "@/controllers/MondayController";
import { MSController } from "@/controllers/MSController";
import { ZenddeskController } from "@/controllers/ZenddeskController";
export declare class ApiRoute implements Routes {
    path: string;
    router: import("express-serve-static-core").Router;
    crm: CRMController;
    salesforce: SalesforceController;
    hubspotIntegration: HubspotController;
    zohoIntegration: ZohoController;
    pipedriveIntegration: PipedriveController;
    mondayIntegration: MondayController;
    msIntegration: MSController;
    zendeskIntegration: ZenddeskController;
    constructor();
    private initializeRoutes;
}
