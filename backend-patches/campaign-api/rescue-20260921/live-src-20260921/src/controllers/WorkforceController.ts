{
Object.defineProperty(exports, "__esModule", { value: true });
exports.WorkforceController = void 0;
const HttpException_1 = __webpack_require__(/*! @/exceptions/HttpException */ "./src/exceptions/HttpException.ts");
const WorkforceRepository_1 = __webpack_require__(/*! @/repositories/WorkforceRepository */ "./src/repositories/WorkforceRepository.ts");
/* Workforce routes (People module stage 5). Thin: validation is the Joi
   schema on the route, reach is decided in the repository from the role. */
const send = (res, data, message = "Success") => res.status(200).json({ success: true, data: { message, ...data } });
const fail = (res, error) => {
    const status = error instanceof HttpException_1.HttpException ? error.status : Number(error?.status) || 500;
    if (status >= 500)
        console.error("[workforce]", error?.stack || error);
    return res.status(status).json({ success: false, error: { message: error?.message || "Server error" } });
};
class WorkforceController {
    scheduleList = async (req, res) => { try {
        return send(res, await WorkforceRepository_1.WorkforceRepository.listSchedules(req.auth ?? req.user, req.body));
    }
    catch (e) {
        return fail(res, e);
    } };
    scheduleSave = async (req, res) => { try {
        return send(res, await WorkforceRepository_1.WorkforceRepository.saveSchedules(req.auth ?? req.user, req.body), "Schedule saved");
    }
    catch (e) {
        return fail(res, e);
    } };
    schedulePublish = async (req, res) => { try {
        return send(res, await WorkforceRepository_1.WorkforceRepository.publishSchedules(req.auth ?? req.user, req.body), "Schedule published");
    }
    catch (e) {
        return fail(res, e);
    } };
    timeOffList = async (req, res) => { try {
        return send(res, await WorkforceRepository_1.WorkforceRepository.listTimeOff(req.auth ?? req.user, req.body));
    }
    catch (e) {
        return fail(res, e);
    } };
    timeOffRequest = async (req, res) => { try {
        return send(res, await WorkforceRepository_1.WorkforceRepository.requestTimeOff(req.auth ?? req.user, req.body), "Request sent");
    }
    catch (e) {
        return fail(res, e);
    } };
    timeOffDecide = async (req, res) => { try {
        return send(res, await WorkforceRepository_1.WorkforceRepository.decideTimeOff(req.auth ?? req.user, req.body), "Decided");
    }
    catch (e) {
        return fail(res, e);
    } };
    coverage = async (req, res) => { try {
        return send(res, await WorkforceRepository_1.WorkforceRepository.coverage(req.auth ?? req.user, req.body));
    }
    catch (e) {
        return fail(res, e);
    } };
}
exports.WorkforceController = WorkforceController;
exports.default = WorkforceController;


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/controllers/WorkforceController.ts?
}