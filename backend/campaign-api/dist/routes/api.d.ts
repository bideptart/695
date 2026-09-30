import { CallNotesWithDispositionController } from "@/controllers/CallNotesWithDispositionController";
import { CallScriptController } from "@/controllers/CallScriptController";
import { CallStatisticsController } from "@/controllers/CallStatisticsController";
import { CampaignController } from "@/controllers/CampaignController";
import { DispositionController } from "@/controllers/DispositionController";
import { SkillController } from "@/controllers/SkillController";
import { DncController } from "@/controllers/DncController";
import { LeadController } from "@/controllers/LeadController";
import { RequestHandler } from "express";
import { Routes } from "./interfaces/IRoutesInterface";
import { QueueController } from "@/controllers/QueueController";
import { AgentDayController } from "@/controllers/AgentDayController";
export declare const asyncHandler: (fn: RequestHandler) => RequestHandler;
export declare class ApiRoute implements Routes {
    path: string;
    router: import("express-serve-static-core").Router;
    campaign: CampaignController;
    statistics: CallStatisticsController;
    callScript: CallScriptController;
    disposition: DispositionController;
    skill: SkillController;
    lead: LeadController;
    dnc: DncController;
    notesDisposition: CallNotesWithDispositionController;
    queue: QueueController;
    agentDay: AgentDayController;
    constructor();
    private initializeRoutes;
}
