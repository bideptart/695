{
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.QueueController = void 0;
const BaseController_1 = __webpack_require__(/*! @/base/BaseController */ "./src/base/BaseController.ts");
const ResponseModel_1 = __webpack_require__(/*! @/base/ResponseModel */ "./src/base/ResponseModel.ts");
const ApiErrors_1 = __webpack_require__(/*! @/constants/ApiErrors */ "./src/constants/ApiErrors.ts");
const QueueRepository_1 = __webpack_require__(/*! @/repositories/QueueRepository */ "./src/repositories/QueueRepository.ts");
class QueueController extends BaseController_1.BaseController {
    upsert = async (request, response) => {
        try {
            const result = await QueueRepository_1.QueueRepository.upsert(request?.body, request?.user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: result
                }
            }));
        }
        catch (error) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
            }
            else {
                return super.handleError(error, error, response);
            }
        }
    };
    templateUpsert = async (request, response) => {
        try {
            const result = await QueueRepository_1.QueueRepository.templateUpsert(request?.body, request?.user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: result
                }
            }));
        }
        catch (error) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
            }
            else {
                return super.handleError(error, error, response);
            }
        }
    };
    list = async (request, response) => {
        try {
            const result = await QueueRepository_1.QueueRepository.list(request?.body, request?.user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: "Success",
                    result
                }
            }));
        }
        catch (error) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
            }
            else {
                return super.handleError(error, error, response);
            }
        }
    };
    templateList = async (request, response) => {
        try {
            const result = await QueueRepository_1.QueueRepository.templateList(request?.body, request?.user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: "Success",
                    result
                }
            }));
        }
        catch (error) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
            }
            else {
                return super.handleError(error, error, response);
            }
        }
    };
    delete = async (request, response) => {
        try {
            const result = await QueueRepository_1.QueueRepository.delete(request?.body, request?.user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: result
            }));
        }
        catch (error) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
            }
            else {
                return super.handleError(error, error, response);
            }
        }
    };
    templateDelete = async (request, response) => {
        try {
            const result = await QueueRepository_1.QueueRepository.templateDelete(request?.body, request?.user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: result
            }));
        }
        catch (error) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
            }
            else {
                return super.handleError(error, error, response);
            }
        }
    };
    templateInfo = async (request, response) => {
        try {
            const result = await QueueRepository_1.QueueRepository.templateInfo(request?.body, request?.user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: "Success",
                    result
                }
            }));
        }
        catch (error) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
            }
            else {
                return super.handleError(error, error, response);
            }
        }
    };
    info = async (request, response) => {
        try {
            const result = await QueueRepository_1.QueueRepository.info(request?.body, request?.user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: "Success",
                    result
                }
            }));
        }
        catch (error) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
            }
            else {
                return super.handleError(error, error, response);
            }
        }
    };
    publicInfo = async (request, response) => {
        try {
            // The gateway forwards the signed-in caller's company when there is one;
            // an internal service call carries no identity and is answered as before.
            const callerCompany = String(request?.headers?.["x-user-company_uuid"] || "").trim();
            const result = await QueueRepository_1.QueueRepository.publicInfo(request?.body, callerCompany);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: "Success",
                    result
                }
            }));
        }
        catch (error) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
            }
            else {
                return super.handleError(error, error, response);
            }
        }
    };
    setAgentQueueStatus = async (request, response) => {
        try {
            const result = await QueueRepository_1.QueueRepository.setAgentQueueStatus(request?.body, request?.user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: "Success",
                    result
                }
            }));
        }
        catch (error) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
            }
            else {
                return super.handleError(error, error, response);
            }
        }
    };
    /** default-api calls this when a person is suspended, reactivated, removed, restored or purged. */
    /* Duty: start / break / end shift, or ready again, for oneself or (with
       the right role) for somebody else; and the duty of everyone on the
       company's queues. */
    duty = async (request, response) => {
        try {
            const result = await QueueRepository_1.QueueRepository.setDuty(request?.body, request?.user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: result }));
        }
        catch (error) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
            }
            else {
                return super.handleError(error, error, response);
            }
        }
    };
    saveDutyIdleSettings = async (request, response) => {
        try {
            const result = await QueueRepository_1.QueueRepository.saveDutyIdleSettings(request?.body, request?.user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: result }));
        }
        catch (error) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
            }
            else {
                return super.handleError(error, error, response);
            }
        }
    };
    dutyList = async (request, response) => {
        try {
            const result = await QueueRepository_1.QueueRepository.listDuty(request?.body, request?.user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: result }));
        }
        catch (error) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
            }
            else {
                return super.handleError(error, error, response);
            }
        }
    };
    memberState = async (request, response) => {
        try {
            const result = await QueueRepository_1.QueueRepository.setMemberState(request?.body, request?.user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: result }));
        }
        catch (error) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
            }
            else {
                return super.handleError(error, error, response);
            }
        }
    };
    queueAgentStatus = async (request, response) => {
        try {
            return await QueueRepository_1.QueueRepository.queueAgentStatus(request.body);
        }
        catch (error) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error, errObject, response);
        }
    };
    getQueueInvolvement = async (request, response) => {
        try {
            const result = await QueueRepository_1.QueueRepository.getQueueInvolvement(request?.body, request?.user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: "Success",
                    result
                }
            }));
        }
        catch (error) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
            }
            else {
                return super.handleError(error, error, response);
            }
        }
    };
    /* The company's queue settings mirror (section `queue`): the gateway
       forwards every save of that section here. */
    companySettings = async (request, response) => {
        try {
            const result = await QueueRepository_1.QueueRepository.saveCompanyQueueSettings(request?.body, request?.user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: result }));
        }
        catch (error) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
            }
            else {
                return super.handleError(error, error, response);
            }
        }
    };
    getRoleBasedQueue = async (request, response) => {
        try {
            const result = await QueueRepository_1.QueueRepository.getRoleBasedQueue(request?.body, request?.user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: "Success",
                    result
                }
            }));
        }
        catch (error) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
            }
            else {
                return super.handleError(error, error, response);
            }
        }
    };
    /* in-queue callbacks: begin */
    listCallbacks = async (request, response) => {
        try {
            const result = await QueueRepository_1.QueueRepository.listCallbacks(request?.body, request?.user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: "Success",
                    result
                }
            }));
        }
        catch (error) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
            }
            else {
                return super.handleError(error, error, response);
            }
        }
    };
    cancelCallback = async (request, response) => {
        try {
            const result = await QueueRepository_1.QueueRepository.cancelCallback(request?.body, request?.user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: {
                    message: "Success",
                    result
                }
            }));
        }
        catch (error) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
            }
            else {
                return super.handleError(error, error, response);
            }
        }
    };
}
exports.QueueController = QueueController;


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/controllers/QueueController.ts?
}