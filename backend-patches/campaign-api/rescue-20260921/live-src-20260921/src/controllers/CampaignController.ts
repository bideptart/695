{
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.CampaignController = void 0;
const jurisdictions_1 = __webpack_require__(/*! @/services/dialer/jurisdictions */ "./src/services/dialer/jurisdictions.ts");
const BaseController_1 = __webpack_require__(/*! @/base/BaseController */ "./src/base/BaseController.ts");
const ResponseModel_1 = __webpack_require__(/*! @/base/ResponseModel */ "./src/base/ResponseModel.ts");
const CampaignRepository_1 = __webpack_require__(/*! @/repositories/CampaignRepository */ "./src/repositories/CampaignRepository.ts");
const LiveCallRepository_1 = __webpack_require__(/*! @/repositories/LiveCallRepository */ "./src/repositories/LiveCallRepository.ts");
const DialerEngine_1 = __webpack_require__(/*! @/services/dialer/DialerEngine */ "./src/services/dialer/DialerEngine.ts");
const HttpException_1 = __webpack_require__(/*! @/utils/HttpException */ "./src/utils/HttpException.ts");
class CampaignController extends BaseController_1.BaseController {
    getRequestUser(request) {
        if (!request.user) {
            throw new HttpException_1.HttpException(401, "Unauthorized");
        }
        return request.user;
    }
    campaignList = async (request, response) => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository_1.CampaignRepository.campaignList(request.body, user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: 'Campaign list retrieved successfully',
                    result, // contains rows, total, page, limit, totalPages
                },
            }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    campaignGlobalSearch = async (request, response) => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository_1.CampaignRepository.campaignGlobalSearch(request.body, user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: result,
            }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    campaignUpsert = async (request, response) => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository_1.CampaignRepository.campaignUpsert(request.body, user);
            const message = result && typeof result === "object" && "leadAssignmentQueued" in result
                && result.leadAssignmentQueued
                ? "Campaign saved successfully. Lead assignment is processing in background"
                : "Campaign saved successfully";
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message,
                    result, // contains rows, total, page, limit, totalPages
                },
            }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    campaignTemplateList = async (request, response) => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository_1.CampaignRepository.campaignTemplateList(request.body, user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: 'Campaign template list retrieved successfully',
                    result,
                },
            }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    campaignTemplateUpsert = async (request, response) => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository_1.CampaignRepository.campaignTemplateUpsert(request.body, user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: 'Campaign template saved successfully',
                    result,
                },
            }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    /**
     * The calling rules for one country, so the campaign screen can show the
     * hours it is about to agree to. Read-only, and it reads the same module
     * the dialer enforces, so the screen cannot promise hours the dialer will
     * not keep.
     */
    campaignCallingRules = async (request, response) => {
        try {
            const result = (0, jurisdictions_1.describeCallingRules)(request.query?.country);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: { result },
            }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    deleteCampaignTemplate = async (request, response) => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository_1.CampaignRepository.deleteCampaignTemplate(request.body, user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: 'Campaign template deleted successfully',
                    result,
                },
            }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    campaignDetailByIdTemplate = async (request, response) => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository_1.CampaignRepository.campaignDetailByIdTemplate(request.body, user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: 'Template campaign detail retrieved successfully',
                    result, // contains rows, total, page, limit, totalPages
                },
            }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    deleteCampaign = async (request, response) => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository_1.CampaignRepository.deleteCampaign(request.body, user);
            const message = result && typeof result === "object" && "cleanupQueued" in result
                && result.cleanupQueued
                ? "Campaign deleted successfully. Cleanup is processing in background"
                : "Campaign deleted successfully";
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message,
                    result, // contains rows, total, page, limit, totalPages
                },
            }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    campaignDetailById = async (request, response) => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository_1.CampaignRepository.campaignDetailById(request.body, user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: 'Campaign detail retrieved successfully',
                    result, // contains rows, total, page, limit, totalPages
                },
            }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    campaignRuntimeAnalytics = async (request, response) => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository_1.CampaignRepository.campaignRuntimeAnalytics(request.body, user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: 'Campaign runtime analytics retrieved successfully',
                    result,
                },
            }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    /** The dialer engine's live board: one campaign, or every running campaign of the company. */
    campaignLiveSnapshot = async (request, response) => {
        try {
            const user = this.getRequestUser(request);
            const campaignId = String(request.body?.campaignId || "").trim();
            const result = campaignId
                ? DialerEngine_1.DialerEngine.snapshot(campaignId)
                : DialerEngine_1.DialerEngine.snapshotsForCompany(String(user.company_uuid));
            if (campaignId && result && String(result?.campaignId) !== campaignId) {
                throw new HttpException_1.HttpException(404, "Campaign is not running.");
            }
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: 'Live campaign board',
                    result,
                    engine: { enabled: DialerEngine_1.DialerEngine.enabled, dryRun: DialerEngine_1.DialerEngine.dryRun },
                },
            }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    campaignChangeHistory = async (request, response) => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository_1.CampaignRepository.campaignChangeHistory(request.body, user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: { message: 'OK', result } }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    /* MCM_RESET_RESULTS / MCM_FORCE_WRAP: supervisor actions. */
    resetCampaignResults = async (request, response) => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository_1.CampaignRepository.resetCampaignResults(request.body, user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: { message: 'Results reset', result } }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    forceWrapAgent = async (request, response) => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository_1.CampaignRepository.forceWrapAgent(request.body, user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: { message: 'Wrap-up ended', result } }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    changeCampaignState = async (request, response) => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository_1.CampaignRepository.changeCampaignState(request.body, user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: 'Campaign state changed successfully',
                    result, // contains rows, total, page, limit, totalPages
                },
            }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    campaignRandomLead = async (request, response) => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository_1.CampaignRepository.campaignRandomLead(request.body, user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: 'Campaign leads retrieved successfully',
                    result, // contains rows, total, page, limit, totalPages
                },
            }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    /* GET /campaign/:id/skill-coverage - for the campaign page: leads per
       skill, team members holding each, and the leads nobody can take. */
    campaignSkillCoverage = async (request, response) => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository_1.CampaignRepository.skillCoverage(String(request.params?.id ?? ""), user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: 'Campaign skill coverage retrieved successfully',
                    result,
                },
            }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    validateAssignedLead = async (request, response) => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository_1.CampaignRepository.validateAssignedLead(request.body, user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: result.message,
                    result,
                },
            }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    memberCampaign = async (request, response) => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository_1.CampaignRepository.memberCampaign(request.body, user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: 'Campaign list retrieved successfully',
                    result,
                },
            }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    companyActiveCampaignList = async (request, response) => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository_1.CampaignRepository.companyActiveCampaignList(request.body, user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: 'Active campaign list retrieved successfully',
                    result,
                },
            }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    memberCampaignLeadList = async (request, response) => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository_1.CampaignRepository.memberCampaignLeadList(request.body, user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: 'Campaign member leads retrieved successfully',
                    result, // contains rows, total, page, limit, totalPages
                },
            }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    contactActivityCallSave = async (request, response) => {
        try {
            const result = await CampaignRepository_1.CampaignRepository.contactActivityCallSave(request.body);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: 'Success',
                    result, // contains rows, total, page, limit, totalPages
                },
            }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    walletUpdateWebhook = async (request, response) => {
        try {
            const result = await CampaignRepository_1.CampaignRepository.walletUpdateWebhook(request.body);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: 'Success',
                    result, // contains rows, total, page, limit, totalPages
                },
            }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    contactActivityNoteSave = async (request, response) => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository_1.CampaignRepository.contactActivityNoteSave(request.body, user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: 'Success',
                    result, // contains rows, total, page, limit, totalPages
                },
            }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    campaignAiLiveCallTest = async (request, response) => {
        try {
            const result = await LiveCallRepository_1.LiveCallRepository.campaignAiLiveCall(request.body);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: 'Success',
                    result, // contains rows, total, page, limit, totalPages
                },
            }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    liveCallList = async (request, response) => {
        try {
            const result = await LiveCallRepository_1.LiveCallRepository.liveCallList(request.body);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: 'Success',
                    result, // contains rows, total, page, limit, totalPages
                },
            }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    activeCampaignListTest = async (request, response) => {
        try {
            const result = await LiveCallRepository_1.LiveCallRepository.activeCampaignList(request.body);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: 'Success',
                    result, // contains rows, total, page, limit, totalPages
                },
            }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    campaignAiAgentDataTest = async (request, response) => {
        try {
            const result = await LiveCallRepository_1.LiveCallRepository.campaignAiAgentData(request.body);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: 'Success',
                    result, // contains rows, total, page, limit, totalPages
                },
            }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    campaignCallFlowFunnelTest = async (request, response) => {
        try {
            const result = await LiveCallRepository_1.LiveCallRepository.campaignCallFlowFunnel(request.body);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: 'Success',
                    result, // contains rows, total, page, limit, totalPages
                },
            }));
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
}
exports.CampaignController = CampaignController;


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/controllers/CampaignController.ts?
}