{
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.ApiRoute = exports.asyncHandler = void 0;
const ApiErrors_1 = __webpack_require__(/*! @/constants/ApiErrors */ "./src/constants/ApiErrors.ts");
const CallNotesWithDispositionController_1 = __webpack_require__(/*! @/controllers/CallNotesWithDispositionController */ "./src/controllers/CallNotesWithDispositionController.ts");
const CallScriptController_1 = __webpack_require__(/*! @/controllers/CallScriptController */ "./src/controllers/CallScriptController.ts");
const CallStatisticsController_1 = __webpack_require__(/*! @/controllers/CallStatisticsController */ "./src/controllers/CallStatisticsController.ts");
const CampaignController_1 = __webpack_require__(/*! @/controllers/CampaignController */ "./src/controllers/CampaignController.ts");
const DispositionController_1 = __webpack_require__(/*! @/controllers/DispositionController */ "./src/controllers/DispositionController.ts");
const SkillController_1 = __webpack_require__(/*! @/controllers/SkillController */ "./src/controllers/SkillController.ts");
const DncController_1 = __webpack_require__(/*! @/controllers/DncController */ "./src/controllers/DncController.ts");
const LeadController_1 = __webpack_require__(/*! @/controllers/LeadController */ "./src/controllers/LeadController.ts");
const Auth_1 = __webpack_require__(/*! @/middleware/Auth */ "./src/middleware/Auth.ts");
const RequireAdmin_1 = __webpack_require__(/*! @/middleware/RequireAdmin */ "./src/middleware/RequireAdmin.ts");
const RequirePermission_1 = __webpack_require__(/*! @/middleware/RequirePermission */ "./src/middleware/RequirePermission.ts");
const upload_1 = __webpack_require__(/*! @/middleware/upload */ "./src/middleware/upload.ts");
const Validator_1 = __importDefault(__webpack_require__(/*! @/middleware/Validator */ "./src/middleware/Validator.ts"));
const CallScript_1 = __webpack_require__(/*! @/schemas/CallScript */ "./src/schemas/CallScript.ts");
const Campaign_1 = __webpack_require__(/*! @/schemas/Campaign */ "./src/schemas/Campaign.ts");
const Disposition_1 = __webpack_require__(/*! @/schemas/Disposition */ "./src/schemas/Disposition.ts");
const Skill_1 = __webpack_require__(/*! @/schemas/Skill */ "./src/schemas/Skill.ts");
const Compliance_1 = __webpack_require__(/*! @/schemas/Compliance */ "./src/schemas/Compliance.ts");
const Dnc_1 = __webpack_require__(/*! @/schemas/Dnc */ "./src/schemas/Dnc.ts");
const Lead_1 = __webpack_require__(/*! @/schemas/Lead */ "./src/schemas/Lead.ts");
const note_1 = __webpack_require__(/*! @/schemas/note */ "./src/schemas/note.ts");
const express_1 = __webpack_require__(/*! express */ "express");
const queue_1 = __webpack_require__(/*! @/schemas/queue */ "./src/schemas/queue.ts");
const QueueController_1 = __webpack_require__(/*! @/controllers/QueueController */ "./src/controllers/QueueController.ts");
const AgentDayController_1 = __webpack_require__(/*! @/controllers/AgentDayController */ "./src/controllers/AgentDayController.ts");
const AgentDay_1 = __webpack_require__(/*! @/schemas/AgentDay */ "./src/schemas/AgentDay.ts");
const WorkforceController_1 = __webpack_require__(/*! @/controllers/WorkforceController */ "./src/controllers/WorkforceController.ts");
const workforce_1 = __webpack_require__(/*! @/schemas/workforce */ "./src/schemas/workforce.ts");
//asyncHandler error wrapper so you never write try/catch in controllers
const asyncHandler = (fn) => (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
};
exports.asyncHandler = asyncHandler;
class ApiRoute {
    path = "/api/v1/campaign/";
    router = (0, express_1.Router)();
    campaign = new CampaignController_1.CampaignController();
    statistics = new CallStatisticsController_1.CallStatisticsController();
    callScript = new CallScriptController_1.CallScriptController();
    disposition = new DispositionController_1.DispositionController();
    skill = new SkillController_1.SkillController();
    lead = new LeadController_1.LeadController();
    dnc = new DncController_1.DncController();
    notesDisposition = new CallNotesWithDispositionController_1.CallNotesWithDispositionController();
    queue = new QueueController_1.QueueController();
    agentDay = new AgentDayController_1.AgentDayController();
    constructor() {
        this.initializeRoutes();
    }
    initializeRoutes() {
        this.router.get(`/`, this.callScript.serverVersion);
        /* campaign routes */
        this.router.post(`${this.path}list`, Auth_1.Auth, (0, Validator_1.default)(Campaign_1.campaignListValidation, 'body'), (0, exports.asyncHandler)(this.campaign.campaignList));
        this.router.post(`${this.path}upsert`, Auth_1.Auth, (0, Validator_1.default)(Campaign_1.upsertCampaignValidation, 'body'), (0, exports.asyncHandler)(this.campaign.campaignUpsert));
        this.router.delete(`${this.path}delete`, Auth_1.Auth, (0, Validator_1.default)(Campaign_1.deleteCampaignValidation, 'body'), (0, exports.asyncHandler)(this.campaign.deleteCampaign));
        this.router.post(`${this.path}detail`, Auth_1.Auth, (0, Validator_1.default)(Campaign_1.campaignDetailByIdValidation, 'body'), (0, exports.asyncHandler)(this.campaign.campaignDetailById));
        this.router.post(`${this.path}analytics`, Auth_1.Auth, (0, Validator_1.default)(Campaign_1.campaignDetailByIdValidation, 'body'), (0, exports.asyncHandler)(this.campaign.campaignRuntimeAnalytics));
        this.router.post(`${this.path}live/snapshot`, Auth_1.Auth, (0, exports.asyncHandler)(this.campaign.campaignLiveSnapshot));
        this.router.get(`${this.path}calling-rules`, Auth_1.Auth, (0, exports.asyncHandler)(this.campaign.campaignCallingRules));
        /* Per-lead skills: leads per skill, team members holding each, the leads nobody can take (company-scoped) */
        this.router.get(`${this.path}:id/skill-coverage`, Auth_1.Auth, (0, exports.asyncHandler)(this.campaign.campaignSkillCoverage));
        this.router.post(`${this.path}global-search`, Auth_1.Auth, (0, Validator_1.default)(Campaign_1.campaignGlobalSearchValidation, 'body'), (0, exports.asyncHandler)(this.campaign.campaignGlobalSearch));
        this.router.post(`${this.path}change-state`, Auth_1.Auth, (0, Validator_1.default)(Campaign_1.changeStateValidation, 'body'), (0, exports.asyncHandler)(this.campaign.changeCampaignState));
        this.router.post(`${this.path}change-history`, Auth_1.Auth, (0, exports.asyncHandler)(this.campaign.campaignChangeHistory));
        /* MCM_RESET_RESULTS / MCM_FORCE_WRAP: supervisor actions (role-checked in the repository). */
        this.router.post(`${this.path}reset-results`, Auth_1.Auth, (0, exports.asyncHandler)(this.campaign.resetCampaignResults));
        this.router.post(`${this.path}force-wrap`, Auth_1.Auth, (0, exports.asyncHandler)(this.campaign.forceWrapAgent));
        this.router.post(`${this.path}random-leads`, Auth_1.Auth, (0, Validator_1.default)(Campaign_1.randomLeadValidation, 'body'), (0, exports.asyncHandler)(this.campaign.campaignRandomLead));
        this.router.post(`${this.path}member-based`, Auth_1.Auth, (0, Validator_1.default)(Campaign_1.memberCampaignListValidation, 'body'), (0, exports.asyncHandler)(this.campaign.memberCampaign));
        this.router.post(`${this.path}member-leads`, Auth_1.Auth, (0, Validator_1.default)(Campaign_1.memberCampaignLeadListValidation, 'body'), (0, exports.asyncHandler)(this.campaign.memberCampaignLeadList));
        this.router.post(`${this.path}active/list`, Auth_1.Auth, (0, Validator_1.default)(Campaign_1.activeCampaignListValidation, 'body'), RequireAdmin_1.RequireAdmin, (0, exports.asyncHandler)(this.campaign.companyActiveCampaignList));
        this.router.post(`${this.path}statistics`, Auth_1.Auth, (0, Validator_1.default)(Campaign_1.paginationSchema, 'body'), (0, exports.asyncHandler)(this.statistics.callStatisticsList));
        this.router.post(`${this.path}dropdown/list`, Auth_1.Auth, (0, Validator_1.default)(Campaign_1.paginationSchema, 'body'), (0, exports.asyncHandler)(this.statistics.callStatisticsCampaignList));
        this.router.post(`${this.path}member/call/report`, Auth_1.Auth, (0, Validator_1.default)(Campaign_1.paginationSchema, 'body'), (0, exports.asyncHandler)(this.statistics.memberCallsReport));
        this.router.post(`${this.path}compliance/report`, Auth_1.Auth, (0, Validator_1.default)(Compliance_1.complianceReportValidation, 'body'), (0, exports.asyncHandler)(this.statistics.complianceReport));
        /* Campaign Templates routes */
        this.router.post(`${this.path}template/list`, Auth_1.Auth, (0, Validator_1.default)(Campaign_1.campaignListValidation, 'body'), (0, exports.asyncHandler)(this.campaign.campaignTemplateList));
        this.router.post(`${this.path}template/upsert`, Auth_1.Auth, (0, Validator_1.default)(Campaign_1.upsertCampaignValidation, 'body'), (0, exports.asyncHandler)(this.campaign.campaignTemplateUpsert));
        this.router.delete(`${this.path}template/delete`, Auth_1.Auth, (0, Validator_1.default)(Campaign_1.deleteCampaignValidation, 'body'), (0, exports.asyncHandler)(this.campaign.deleteCampaignTemplate));
        this.router.post(`${this.path}template/detail`, Auth_1.Auth, (0, Validator_1.default)(Campaign_1.campaignDetailByIdValidation, 'body'), (0, exports.asyncHandler)(this.campaign.campaignDetailByIdTemplate));
        /* lead routes */
        this.router.post(`${this.path}lead/list`, Auth_1.Auth, (0, Validator_1.default)(Lead_1.leadListValidation, 'body'), (0, exports.asyncHandler)(this.lead.leadList));
        this.router.post(`${this.path}lead/upload`, upload_1.upload.single('file'), Auth_1.Auth, (0, exports.asyncHandler)(this.lead.addLeadCsvXlsx));
        this.router.post(`${this.path}lead/update`, Auth_1.Auth, (0, Validator_1.default)(Lead_1.updateLeadValidation, 'body'), (0, exports.asyncHandler)(this.lead.updateLead));
        this.router.delete(`${this.path}lead/delete`, Auth_1.Auth, (0, Validator_1.default)(Lead_1.deleteLeadValidation, 'body'), (0, exports.asyncHandler)(this.lead.deleteLead));
        this.router.post(`${this.path}lead/group/upsert`, Auth_1.Auth, (0, Validator_1.default)(Lead_1.leadGroupUpsertValidation, 'body'), (0, exports.asyncHandler)(this.lead.leadGroupUpsert));
        this.router.post(`${this.path}lead/group/list`, Auth_1.Auth, (0, Validator_1.default)(Lead_1.leadGroupListValidation, 'body'), (0, exports.asyncHandler)(this.lead.leadGroupList));
        this.router.post(`${this.path}lead/group/global-search`, Auth_1.Auth, (0, Validator_1.default)(Lead_1.leadGroupGlobalSearchValidation, 'body'), (0, exports.asyncHandler)(this.lead.leadGroupGlobalSearch));
        this.router.post(`${this.path}lead/group/detail`, Auth_1.Auth, (0, Validator_1.default)(Lead_1.leadGroupByIdValidation, 'body'), (0, exports.asyncHandler)(this.lead.leadGroupById));
        this.router.delete(`${this.path}lead/group/delete`, Auth_1.Auth, (0, Validator_1.default)(Lead_1.leadGroupDeleteValidation, 'body'), (0, exports.asyncHandler)(this.lead.deleteGroup));
        this.router.post(`${this.path}lead/validate-assignment`, Auth_1.Auth, (0, Validator_1.default)(Campaign_1.validateAssignedLeadValidation, 'body'), (0, exports.asyncHandler)(this.campaign.validateAssignedLead));
        /* Call Script routes */
        this.router.post(`${this.path}call-script/upsert`, Auth_1.Auth, (0, Validator_1.default)(CallScript_1.addCallScriptValidation, 'body'), (0, exports.asyncHandler)(this.callScript.upsert));
        this.router.post(`${this.path}call-script/list`, Auth_1.Auth, (0, Validator_1.default)(CallScript_1.CallScriptPaginationSchema, 'body'), (0, exports.asyncHandler)(this.callScript.list));
        this.router.post(`${this.path}call-script/detail`, Auth_1.Auth, (0, Validator_1.default)(CallScript_1.callScriptByIdValidation, 'body'), (0, exports.asyncHandler)(this.callScript.callScriptById));
        /* script-answers-report:route:begin */
        /* What agents recorded against one script's questions over a date range (company-scoped in the repository). */
        this.router.post(`${this.path}call-script/answers-report`, Auth_1.Auth, (0, Validator_1.default)(CallScript_1.scriptAnswersReportValidation, 'body'), (0, exports.asyncHandler)(this.callScript.answersReport));
        /* script-answers-report:route:end */
        this.router.delete(`${this.path}call-script/delete`, Auth_1.Auth, (0, Validator_1.default)(CallScript_1.callScriptUuidValidation, 'body'), (0, exports.asyncHandler)(this.callScript.delete));
        /* Disposition routes */
        this.router.post(`${this.path}disposition/upsert`, Auth_1.Auth, (0, Validator_1.default)(Disposition_1.createDispositionValidation, 'body'), (0, exports.asyncHandler)(this.disposition.upsert));
        this.router.post(`${this.path}disposition/list`, Auth_1.Auth, (0, Validator_1.default)(Disposition_1.DispositionPaginationSchema, 'body'), (0, exports.asyncHandler)(this.disposition.list));
        this.router.delete(`${this.path}disposition/delete`, Auth_1.Auth, (0, Validator_1.default)(Disposition_1.dispositionUuidValidation, 'body'), (0, exports.asyncHandler)(this.disposition.delete));
        /* Routing skills: the catalogue, and each person's 1-5 star rating */
        this.router.post(`${this.path}skills/upsert`, Auth_1.Auth, (0, Validator_1.default)(Skill_1.createSkillValidation, 'body'), (0, exports.asyncHandler)(this.skill.upsert));
        this.router.post(`${this.path}skills/list`, Auth_1.Auth, (0, Validator_1.default)(Skill_1.SkillPaginationSchema, 'body'), (0, exports.asyncHandler)(this.skill.list));
        this.router.delete(`${this.path}skills/delete`, Auth_1.Auth, (0, Validator_1.default)(Skill_1.skillUuidValidation, 'body'), (0, exports.asyncHandler)(this.skill.delete));
        this.router.post(`${this.path}skills/user/get`, Auth_1.Auth, (0, Validator_1.default)(Skill_1.userSkillsGetValidation, 'body'), (0, exports.asyncHandler)(this.skill.userGet));
        this.router.post(`${this.path}skills/users/get`, Auth_1.Auth, (0, Validator_1.default)(Skill_1.usersSkillsGetValidation, 'body'), (0, exports.asyncHandler)(this.skill.usersGet));
        this.router.post(`${this.path}skills/user/set`, Auth_1.Auth, (0, Validator_1.default)(Skill_1.userSkillsSetValidation, 'body'), (0, exports.asyncHandler)(this.skill.userSet));
        /* The same ratings from the skill's side: who holds this skill */
        this.router.post(`${this.path}skills/people/get`, Auth_1.Auth, (0, Validator_1.default)(Skill_1.skillPeopleGetValidation, 'body'), (0, exports.asyncHandler)(this.skill.peopleGet));
        this.router.post(`${this.path}skills/people/set`, Auth_1.Auth, (0, Validator_1.default)(Skill_1.skillPeopleSetValidation, 'body'), (0, exports.asyncHandler)(this.skill.peopleSet));
        /* Categories: Language, Customer service, Sales... a skill sits in exactly one */
        this.router.post(`${this.path}skills/categories/list`, Auth_1.Auth, (0, Validator_1.default)(Skill_1.skillCategoryListValidation, 'body'), (0, exports.asyncHandler)(this.skill.categoriesList));
        this.router.post(`${this.path}skills/categories/upsert`, Auth_1.Auth, (0, Validator_1.default)(Skill_1.skillCategoryUpsertValidation, 'body'), (0, exports.asyncHandler)(this.skill.categoryUpsert));
        this.router.delete(`${this.path}skills/categories/delete`, Auth_1.Auth, (0, Validator_1.default)(Skill_1.skillUuidValidation, 'body'), (0, exports.asyncHandler)(this.skill.categoryDelete));
        /* campaign contact routes */
        this.router.post(`${this.path}calls/contact-activity`, (0, exports.asyncHandler)(this.campaign.contactActivityCallSave));
        this.router.post(`${this.path}calls/wallet-update-webhook`, (0, exports.asyncHandler)(this.campaign.walletUpdateWebhook));
        this.router.post(`${this.path}contact/activity-note/save`, Auth_1.Auth, (0, Validator_1.default)(Campaign_1.contactActivityNoteSave, 'body'), (0, exports.asyncHandler)(this.campaign.contactActivityNoteSave));
        /* DNC routes */
        this.router.post(`${this.path}dnc/verify`, (0, Validator_1.default)(Dnc_1.verifyDncValidation, 'body'), (0, exports.asyncHandler)(this.dnc.verifyDnc));
        this.router.post(`${this.path}dnc/sync-ftc`, (0, Validator_1.default)(Dnc_1.syncFtcDncValidation, 'body'), (0, exports.asyncHandler)(this.dnc.syncFtcDnc));
        this.router.post(`${this.path}dnc/add`, Auth_1.Auth, (0, Validator_1.default)(Dnc_1.addNumberToDncValidation, 'body'), (0, exports.asyncHandler)(this.dnc.addNumberToDnc));
        this.router.post(`${this.path}dnc/list`, Auth_1.Auth, (0, Validator_1.default)(Dnc_1.dncListValidation, 'body'), (0, exports.asyncHandler)(this.dnc.dncList));
        this.router.delete(`${this.path}dnc/remove`, Auth_1.Auth, (0, Validator_1.default)(Dnc_1.removeDncValidation, 'body'), (0, exports.asyncHandler)(this.dnc.removeDnc));
        this.router.post(`${this.path}dnc/upload`, upload_1.upload.single('file'), Auth_1.Auth, (0, exports.asyncHandler)(this.dnc.addDncCsvXlsx));
        /* Notes and Disposition routes */
        this.router.post(`${this.path}notes-disposition/save`, Auth_1.Auth, (0, Validator_1.default)(note_1.notesDispositionSaveValidation, 'body'), (0, exports.asyncHandler)(this.notesDisposition.callNoteDispositionSave));
        this.router.post(`${this.path}notes/list`, Auth_1.Auth, (0, Validator_1.default)(note_1.notesListValidation, 'body'), (0, exports.asyncHandler)(this.notesDisposition.callNoteList));
        /* mcm:disposition-reads:v1 - reads for screens that were already routed.
           Auth is the only middleware: each handler validates its own body and
           answers 422 itself, so there is no Joi schema in front of these three. */
        const DispositionReads_1 = __webpack_require__(/*! @/services/dispositionReads */ "./src/services/dispositionReads.ts");
        this.router.post(`${this.path}disposition/general-summary`, Auth_1.Auth, (0, exports.asyncHandler)(DispositionReads_1.generalSummary));
        this.router.post(`${this.path}disposition/general-single-summary`, Auth_1.Auth, (0, exports.asyncHandler)(DispositionReads_1.generalSingleSummary));
        this.router.post(`${this.path}notes-disposition/summary`, Auth_1.Auth, (0, exports.asyncHandler)(DispositionReads_1.queueWrapupSummary));
        /* Campaign retry call log routes */
        this.router.post(`${this.path}retry-call-log`, Auth_1.Auth, (0, Validator_1.default)(Campaign_1.retryCallLogListValidation, 'body'), (0, exports.asyncHandler)(this.statistics.retryCallLogList));
        /**Queue Routes**/
        this.router.post(`${this.path}queue/upsert`, Auth_1.Auth, (0, Validator_1.default)(queue_1.createQueueValidation, "body"), this.queue.upsert);
        this.router.post(`${this.path}queue/list`, Auth_1.Auth, this.queue.list);
        this.router.post(`${this.path}queue/info`, Auth_1.Auth, (0, Validator_1.default)(queue_1.queueUuIdValidation, "body"), this.queue.info);
        this.router.post(`${this.path}queue/public-info`, (0, Validator_1.default)(queue_1.publicQueueInfoValidation, "body"), this.queue.publicInfo);
        this.router.delete(`${this.path}queue/delete`, Auth_1.Auth, (0, Validator_1.default)(queue_1.queueUuIdValidation, "body"), this.queue.delete);
        this.router.post(`${this.path}queue/role-based-queue`, Auth_1.Auth, this.queue.getRoleBasedQueue);
        this.router.post(`${this.path}queue/queue-involvement`, Auth_1.Auth, this.queue.getQueueInvolvement);
        /* In-queue callbacks: who is holding a place to be called back, and a supervisor withdrawing one */
        this.router.post(`${this.path}queue/callbacks/list`, Auth_1.Auth, this.queue.listCallbacks);
        this.router.post(`${this.path}queue/callbacks/cancel`, Auth_1.Auth, (0, Validator_1.default)(queue_1.queueCallbackCancelValidation, "body"), RequireAdmin_1.RequireAdmin, this.queue.cancelCallback);
        this.router.post(`${this.path}queue/agent/status`, Auth_1.Auth, (0, Validator_1.default)(queue_1.agentStatusValidation, "body"), this.queue.setAgentQueueStatus);
        /* The duty axis: on duty / on break (reason) / off duty, across every queue the person is on */
        /* duty.own for oneself, duty.others when the body names somebody else; the
           repository asks the same resolver again, so the answer cannot drift. */
        this.router.post(`${this.path}queue/agent/duty`, Auth_1.Auth, (0, Validator_1.default)(queue_1.agentDutyValidation, "body"), (0, RequirePermission_1.RequirePermission)("duty.own", { target: (req) => req.body?.user_uuid, othersKey: "duty.others" }), this.queue.duty);
        this.router.post(`${this.path}queue/agent/duty/idle-settings`, (0, Validator_1.default)(queue_1.companyDutySettingsValidation, "body"), Auth_1.Auth, (0, RequirePermission_1.RequirePermission)("duty.lock"), this.queue.saveDutyIdleSettings);
        this.router.post(`${this.path}queue/agent/duty/list`, Auth_1.Auth, (0, Validator_1.default)(queue_1.agentDutyListValidation, "body"), (0, RequirePermission_1.RequirePermission)("reports.agents.view"), this.queue.dutyList);
        /* Company-wide queue settings (section `queue`), mirrored here by the gateway on every save; read by the disconnect sweeper */
        this.router.post(`${this.path}queue/company-settings`, Auth_1.Auth, (0, Validator_1.default)(queue_1.companyQueueSettingsValidation, "body"), this.queue.companySettings);
        /* Agent-day reports from the duty history: where each person's day went,
           half-hour intervals, every break, and the preview figures per campaign.
           An AGENT sees their own day only (enforced in the repository). */
        const canViewAgentReports = (0, RequirePermission_1.RequirePermission)("reports.agents.view");
        /* Workforce (People module stage 5): schedules, time off and coverage.
           Reads need the reports permission (an AGENT is scoped to themselves in
           the repository); writes need duty.others; asking for time off is
           duty.own on yourself or duty.others on somebody else. */
        const canManageWorkforce = (0, RequirePermission_1.RequirePermission)("duty.others");
        const canAskTimeOff = (0, RequirePermission_1.RequirePermission)("duty.own", { target: (req) => req.body?.user_uuid, othersKey: "duty.others" });
        const workforce = new WorkforceController_1.WorkforceController();
        this.router.post(`${this.path}queue/workforce/schedule/list`, Auth_1.Auth, (0, Validator_1.default)(workforce_1.scheduleListValidation, "body"), canViewAgentReports, workforce.scheduleList);
        this.router.post(`${this.path}queue/workforce/schedule/save`, Auth_1.Auth, (0, Validator_1.default)(workforce_1.scheduleSaveValidation, "body"), canManageWorkforce, workforce.scheduleSave);
        this.router.post(`${this.path}queue/workforce/schedule/publish`, Auth_1.Auth, (0, Validator_1.default)(workforce_1.schedulePublishValidation, "body"), canManageWorkforce, workforce.schedulePublish);
        this.router.post(`${this.path}queue/workforce/timeoff/list`, Auth_1.Auth, (0, Validator_1.default)(workforce_1.timeOffListValidation, "body"), canViewAgentReports, workforce.timeOffList);
        this.router.post(`${this.path}queue/workforce/timeoff/request`, Auth_1.Auth, (0, Validator_1.default)(workforce_1.timeOffRequestValidation, "body"), canAskTimeOff, workforce.timeOffRequest);
        this.router.post(`${this.path}queue/workforce/timeoff/decide`, Auth_1.Auth, (0, Validator_1.default)(workforce_1.timeOffDecideValidation, "body"), canManageWorkforce, workforce.timeOffDecide);
        this.router.post(`${this.path}queue/workforce/coverage`, Auth_1.Auth, (0, Validator_1.default)(workforce_1.coverageValidation, "body"), canViewAgentReports, workforce.coverage);
        this.router.post(`${this.path}queue/agent-day/summary`, Auth_1.Auth, (0, Validator_1.default)(AgentDay_1.agentDayValidation, "body"), canViewAgentReports, this.agentDay.summary);
        this.router.post(`${this.path}queue/agent-day/intervals`, Auth_1.Auth, (0, Validator_1.default)(AgentDay_1.agentDayValidation, "body"), canViewAgentReports, this.agentDay.intervals);
        this.router.post(`${this.path}queue/agent-day/breaks`, Auth_1.Auth, (0, Validator_1.default)(AgentDay_1.agentDayValidation, "body"), canViewAgentReports, this.agentDay.breaks);
        this.router.post(`${this.path}queue/agent-day/preview`, Auth_1.Auth, (0, Validator_1.default)(AgentDay_1.agentDayValidation, "body"), canViewAgentReports, this.agentDay.preview);
        /* A person's seat in every queue: suspend / restore / remove. Called by default-api. */
        this.router.post(`${this.path}queue/member/state`, Auth_1.Auth, (0, Validator_1.default)(queue_1.memberStateValidation, "body"), RequireAdmin_1.RequireAdmin, this.queue.memberState);
        /**Queue Template Routes**/
        this.router.post(`${this.path}template/queue/upsert`, Auth_1.Auth, (0, Validator_1.default)(queue_1.createQueueValidation, "body"), this.queue.templateUpsert);
        this.router.post(`${this.path}template/queue/list`, Auth_1.Auth, this.queue.templateList);
        this.router.delete(`${this.path}template/queue/delete`, Auth_1.Auth, (0, Validator_1.default)(queue_1.queueUuIdValidation, "body"), this.queue.templateDelete);
        this.router.post(`${this.path}template/queue/info`, Auth_1.Auth, (0, Validator_1.default)(queue_1.queueUuIdValidation, "body"), this.queue.templateInfo);
        this.router.post(`${this.path}test/live-call-list`, (0, exports.asyncHandler)(this.campaign.liveCallList));
        this.router.post(`${this.path}test/active-campaign-list`, (0, exports.asyncHandler)(this.campaign.activeCampaignListTest));
        this.router.post(`${this.path}test/campaign-ai-agent-data`, (0, exports.asyncHandler)(this.campaign.campaignAiAgentDataTest));
        this.router.post(`${this.path}test/campaign-call-flow-funnel`, (0, exports.asyncHandler)(this.campaign.campaignCallFlowFunnelTest));
        this.router.use(`/*`, (req, res) => {
            res.status(ApiErrors_1.ApiErrors.NotFound.status).send(ApiErrors_1.ApiErrors.NotFound);
        });
    }
}
exports.ApiRoute = ApiRoute;


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/routes/api.ts?
}