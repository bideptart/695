{
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.AgentDayController = void 0;
const BaseController_1 = __webpack_require__(/*! @/base/BaseController */ "./src/base/BaseController.ts");
const ResponseModel_1 = __webpack_require__(/*! @/base/ResponseModel */ "./src/base/ResponseModel.ts");
const ApiErrors_1 = __webpack_require__(/*! @/constants/ApiErrors */ "./src/constants/ApiErrors.ts");
const AgentDayRepository_1 = __webpack_require__(/*! @/repositories/AgentDayRepository */ "./src/repositories/AgentDayRepository.ts");
/* Agent-day reports: where each person's day went (summary, half-hour
   intervals, breaks) and the preview figures per campaign. */
class AgentDayController extends BaseController_1.BaseController {
    run = (fn) => async (request, response) => {
        try {
            const result = await fn(request?.body, request?.user);
            return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: result }));
        }
        catch (error) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
            }
            return super.handleError(error, error, response);
        }
    };
    summary = this.run((body, user) => AgentDayRepository_1.AgentDayRepository.summary(body, user));
    intervals = this.run((body, user) => AgentDayRepository_1.AgentDayRepository.intervals(body, user));
    breaks = this.run((body, user) => AgentDayRepository_1.AgentDayRepository.breaks(body, user));
    preview = this.run((body, user) => AgentDayRepository_1.AgentDayRepository.preview(body, user));
}
exports.AgentDayController = AgentDayController;


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/controllers/AgentDayController.ts?
}