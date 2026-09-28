import { ApiErrors } from "@/constants/ApiErrors";
import { CallNotesWithDispositionController } from "@/controllers/CallNotesWithDispositionController";
import { CallScriptController } from "@/controllers/CallScriptController";
import { CallStatisticsController } from "@/controllers/CallStatisticsController";
import { CampaignController } from "@/controllers/CampaignController";
import { DispositionController } from "@/controllers/DispositionController";
import { DncController } from "@/controllers/DncController";
import { LeadController } from "@/controllers/LeadController";
import { Auth } from "@/middleware/Auth";
import { RequireAdmin } from "@/middleware/RequireAdmin";
import { upload } from "@/middleware/upload";
import Validator from "@/middleware/Validator";
import { addCallScriptValidation, callScriptByIdValidation, CallScriptPaginationSchema, callScriptUuidValidation } from "@/schemas/CallScript";
import { activeCampaignListValidation, campaignDetailByIdValidation, campaignGlobalSearchValidation, campaignListValidation, changeStateValidation, contactActivityNoteSave, deleteCampaignValidation, memberCampaignLeadListValidation, memberCampaignListValidation, paginationSchema, randomLeadValidation, retryCallLogListValidation, upsertCampaignValidation, validateAssignedLeadValidation } from "@/schemas/Campaign";
import { createDispositionValidation, DispositionPaginationSchema, dispositionUuidValidation } from "@/schemas/Disposition";
import { complianceReportValidation } from "@/schemas/Compliance";
import { addNumberToDncValidation, dncListValidation, removeDncValidation, syncFtcDncValidation, verifyDncValidation } from "@/schemas/Dnc";
import { deleteLeadValidation, leadGroupByIdValidation, leadGroupDeleteValidation, leadGroupGlobalSearchValidation, leadGroupListValidation, leadGroupUpsertValidation, leadListValidation, updateLeadValidation } from "@/schemas/Lead";
import { notesDispositionSaveValidation, notesListValidation } from "@/schemas/note";
import { RequestHandler, Router } from "express";
import { Routes } from "./interfaces/IRoutesInterface";
import { agentStatusValidation, createQueueValidation, memberStateValidation, publicQueueInfoValidation, queueUuIdValidation } from "@/schemas/queue";
import { QueueController } from "@/controllers/QueueController";


//asyncHandler error wrapper so you never write try/catch in controllers
export const asyncHandler =
    (fn: RequestHandler): RequestHandler =>
        (req, res, next) => {
            Promise.resolve(fn(req, res, next)).catch(next);
        };

export class ApiRoute implements Routes {
    public path = "/api/v1/campaign/";
    public router = Router();
    public campaign = new CampaignController();
    public statistics = new CallStatisticsController();
    public callScript = new CallScriptController();
    public disposition = new DispositionController();
    public lead = new LeadController();
    public dnc = new DncController();
    public notesDisposition = new CallNotesWithDispositionController();
    public queue = new QueueController();

    constructor() {
        this.initializeRoutes();
    }

    private initializeRoutes() {
        this.router.get(`/`, this.callScript.serverVersion);
        /* campaign routes */
        this.router.post(`${this.path}list`, Validator(campaignListValidation, 'body'), Auth, asyncHandler(this.campaign.campaignList));
        this.router.post(`${this.path}upsert`, Validator(upsertCampaignValidation, 'body'), Auth, asyncHandler(this.campaign.campaignUpsert));
        this.router.delete(`${this.path}delete`, Validator(deleteCampaignValidation, 'body'), Auth, asyncHandler(this.campaign.deleteCampaign));
        this.router.post(`${this.path}detail`, Validator(campaignDetailByIdValidation, 'body'), Auth, asyncHandler(this.campaign.campaignDetailById));
        this.router.post(`${this.path}analytics`, Validator(campaignDetailByIdValidation, 'body'), Auth, asyncHandler(this.campaign.campaignRuntimeAnalytics));
        this.router.post(`${this.path}live/snapshot`, Auth, asyncHandler(this.campaign.campaignLiveSnapshot));
        this.router.post(`${this.path}global-search`, Validator(campaignGlobalSearchValidation, 'body'), Auth, asyncHandler(this.campaign.campaignGlobalSearch));
        this.router.post(`${this.path}change-state`, Validator(changeStateValidation, 'body'), Auth, asyncHandler(this.campaign.changeCampaignState));
        this.router.post(`${this.path}random-leads`, Validator(randomLeadValidation, 'body'), Auth, asyncHandler(this.campaign.campaignRandomLead));
        this.router.post(`${this.path}member-based`, Validator(memberCampaignListValidation, 'body'), Auth, asyncHandler(this.campaign.memberCampaign));
        this.router.post(`${this.path}member-leads`, Validator(memberCampaignLeadListValidation, 'body'), Auth, asyncHandler(this.campaign.memberCampaignLeadList));
        this.router.post(`${this.path}active/list`, Validator(activeCampaignListValidation, 'body'), Auth, RequireAdmin, asyncHandler(this.campaign.companyActiveCampaignList));
        this.router.post(`${this.path}statistics`, Validator(paginationSchema, 'body'), Auth, asyncHandler(this.statistics.callStatisticsList));
        this.router.post(`${this.path}dropdown/list`, Validator(paginationSchema, 'body'), Auth, asyncHandler(this.statistics.callStatisticsCampaignList));
        this.router.post(`${this.path}member/call/report`, Validator(paginationSchema, 'body'), Auth, asyncHandler(this.statistics.memberCallsReport));
        this.router.post(`${this.path}compliance/report`, Validator(complianceReportValidation, 'body'), Auth, asyncHandler(this.statistics.complianceReport));
        
        /* Campaign Templates routes */
        this.router.post(`${this.path}template/list`, Validator(campaignListValidation, 'body'), Auth, asyncHandler(this.campaign.campaignTemplateList));
        this.router.post(`${this.path}template/upsert`, Validator(upsertCampaignValidation, 'body'), Auth, asyncHandler(this.campaign.campaignTemplateUpsert));
        this.router.delete(`${this.path}template/delete`, Validator(deleteCampaignValidation, 'body'), Auth, asyncHandler(this.campaign.deleteCampaignTemplate));
        this.router.post(`${this.path}template/detail`, Validator(campaignDetailByIdValidation, 'body'), Auth, asyncHandler(this.campaign.campaignDetailByIdTemplate));
        
        /* lead routes */
        this.router.post(`${this.path}lead/list`, Validator(leadListValidation, 'body'), Auth, asyncHandler(this.lead.leadList));
        this.router.post(`${this.path}lead/upload`, upload.single('file'), Auth, asyncHandler(this.lead.addLeadCsvXlsx));
        this.router.post(`${this.path}lead/update`, Validator(updateLeadValidation, 'body'), Auth, asyncHandler(this.lead.updateLead));
        this.router.delete(`${this.path}lead/delete`, Validator(deleteLeadValidation, 'body'), Auth, asyncHandler(this.lead.deleteLead));
        this.router.post(`${this.path}lead/group/upsert`, Validator(leadGroupUpsertValidation, 'body'), Auth, asyncHandler(this.lead.leadGroupUpsert));
        this.router.post(`${this.path}lead/group/list`, Validator(leadGroupListValidation, 'body'), Auth, asyncHandler(this.lead.leadGroupList));
        this.router.post(`${this.path}lead/group/global-search`, Validator(leadGroupGlobalSearchValidation, 'body'), Auth, asyncHandler(this.lead.leadGroupGlobalSearch));
        this.router.post(`${this.path}lead/group/detail`, Validator(leadGroupByIdValidation, 'body'), Auth, asyncHandler(this.lead.leadGroupById));
        this.router.delete(`${this.path}lead/group/delete`, Validator(leadGroupDeleteValidation, 'body'), Auth, asyncHandler(this.lead.deleteGroup));
        this.router.post(`${this.path}lead/validate-assignment`, Validator(validateAssignedLeadValidation, 'body'), Auth, asyncHandler(this.campaign.validateAssignedLead));

        /* Call Script routes */
        this.router.post(`${this.path}call-script/upsert`, Validator(addCallScriptValidation, 'body'), Auth, asyncHandler(this.callScript.upsert));
        this.router.post(`${this.path}call-script/list`, Auth, Validator(CallScriptPaginationSchema, 'body'), Auth, asyncHandler(this.callScript.list));
        this.router.post(`${this.path}call-script/detail`, Auth, Validator(callScriptByIdValidation, 'body'), Auth, asyncHandler(this.callScript.callScriptById));
        this.router.delete(`${this.path}call-script/delete`, Validator(callScriptUuidValidation, 'body'), Auth, asyncHandler(this.callScript.delete));

        /* Disposition routes */
        this.router.post(`${this.path}disposition/upsert`, Validator(createDispositionValidation, 'body'), Auth, asyncHandler(this.disposition.upsert));
        this.router.post(`${this.path}disposition/list`, Auth, Validator(DispositionPaginationSchema, 'body'), Auth, asyncHandler(this.disposition.list));
        this.router.delete(`${this.path}disposition/delete`, Validator(dispositionUuidValidation, 'body'), Auth, asyncHandler(this.disposition.delete));

        /* campaign contact routes */
        this.router.post(`${this.path}calls/contact-activity`, asyncHandler(this.campaign.contactActivityCallSave));
        this.router.post(`${this.path}calls/wallet-update-webhook`, asyncHandler(this.campaign.walletUpdateWebhook));
        this.router.post(`${this.path}contact/activity-note/save`, Auth, Validator(contactActivityNoteSave, 'body'), asyncHandler(this.campaign.contactActivityNoteSave));

        /* DNC routes */
        this.router.post(`${this.path}dnc/verify`, Validator(verifyDncValidation, 'body'), asyncHandler(this.dnc.verifyDnc));
        this.router.post(`${this.path}dnc/sync-ftc`, Validator(syncFtcDncValidation, 'body'), asyncHandler(this.dnc.syncFtcDnc));
        this.router.post(`${this.path}dnc/add`, Validator(addNumberToDncValidation, 'body'), Auth, asyncHandler(this.dnc.addNumberToDnc));
        this.router.post(`${this.path}dnc/list`, Validator(dncListValidation, 'body'), Auth, asyncHandler(this.dnc.dncList));
        this.router.delete(`${this.path}dnc/remove`, Validator(removeDncValidation, 'body'), Auth, asyncHandler(this.dnc.removeDnc));
        this.router.post(`${this.path}dnc/upload`, upload.single('file'), Auth, asyncHandler(this.dnc.addDncCsvXlsx));

        /* Notes and Disposition routes */

        this.router.post(`${this.path}notes-disposition/save`, Validator(notesDispositionSaveValidation, 'body'), Auth, asyncHandler(this.notesDisposition.callNoteDispositionSave));
        this.router.post(`${this.path}notes/list`, Auth, Validator(notesListValidation, 'body'), asyncHandler(this.notesDisposition.callNoteList));
        /* Campaign retry call log routes */
        this.router.post(`${this.path}retry-call-log`, Validator(retryCallLogListValidation, 'body'), Auth, asyncHandler(this.statistics.retryCallLogList));

        /**Queue Routes**/
        this.router.post(`${this.path}queue/upsert`, Validator(createQueueValidation, "body"), Auth, this.queue.upsert);
        this.router.post(`${this.path}queue/list`, Auth, this.queue.list);
        this.router.post(`${this.path}queue/info`, Validator(queueUuIdValidation, "body"), Auth, this.queue.info);
        this.router.post(`${this.path}queue/public-info`, Validator(publicQueueInfoValidation, "body"), this.queue.publicInfo);
        this.router.delete(`${this.path}queue/delete`, Validator(queueUuIdValidation, "body"), Auth, this.queue.delete);
        this.router.post(`${this.path}queue/role-based-queue`, Auth, this.queue.getRoleBasedQueue);
        this.router.post(`${this.path}queue/queue-involvement`, Auth, this.queue.getQueueInvolvement);
        this.router.post(`${this.path}queue/agent/status`, Validator(agentStatusValidation, "body"), Auth, this.queue.setAgentQueueStatus);
        /* A person's seat in every queue: suspend / restore / remove. Called by default-api. */
        this.router.post(`${this.path}queue/member/state`, Validator(memberStateValidation, "body"), Auth, RequireAdmin, this.queue.memberState);
        /**Queue Template Routes**/
        this.router.post(`${this.path}template/queue/upsert`, Validator(createQueueValidation, "body"), Auth, this.queue.templateUpsert);
        this.router.post(`${this.path}template/queue/list`, Auth, this.queue.templateList);
        this.router.delete(`${this.path}template/queue/delete`, Validator(queueUuIdValidation, "body"), Auth, this.queue.templateDelete);
        this.router.post(`${this.path}template/queue/info`, Validator(queueUuIdValidation, "body"), Auth, this.queue.templateInfo);


        this.router.post(`${this.path}test/live-call-list`, asyncHandler(this.campaign.liveCallList));
        this.router.post(`${this.path}test/active-campaign-list`, asyncHandler(this.campaign.activeCampaignListTest));
        this.router.post(`${this.path}test/campaign-ai-agent-data`, asyncHandler(this.campaign.campaignAiAgentDataTest));
        this.router.post(`${this.path}test/campaign-call-flow-funnel`, asyncHandler(this.campaign.campaignCallFlowFunnelTest));

        this.router.use(`/*`, (req, res) => {
            res.status(ApiErrors.NotFound.status).send(ApiErrors.NotFound);
        });
    }
}
