import { Routes } from "../interfaces/RoutesInterface";
import { ReportController } from "../controllers/ReportController";
import { IvrFilesController } from "../controllers/IvrFilesController";
import { IvrController } from "../controllers/IvrController";
import { ContactController } from "../controllers/ContactController";
import { CallHandlingController } from "../controllers/CallHandlingController";
import { DepartmentController } from "../controllers/DepartmentController";
import { UserTemplateController } from "../controllers/UserTemplateController";
import { ForwardingActionController } from "../controllers/ForwardingActionController";
import CallController from "../controllers/Call/CallController";
import { UserController } from "../controllers/UserController";
import { AiController } from "../controllers/AiController";
export declare class ApiRoute implements Routes {
    path: string;
    router: import("express-serve-static-core").Router;
    ivrFiles: IvrFilesController;
    ai: AiController;
    ivr: IvrController;
    report: ReportController;
    contact: ContactController;
    call_handle: CallHandlingController;
    department: DepartmentController;
    user: UserController;
    user_template: UserTemplateController;
    forwarding_action: ForwardingActionController;
    call_history: CallController;
    constructor();
    private initializeRoutes;
}
