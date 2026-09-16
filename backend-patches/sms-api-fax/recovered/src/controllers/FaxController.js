{
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.FaxController = void 0;
const BaseController_1 = __webpack_require__(/*! @/base/BaseController */ "./src/base/BaseController.ts");
const ResponseModel_1 = __webpack_require__(/*! @/base/ResponseModel */ "./src/base/ResponseModel.ts");
const ApiErrors_1 = __webpack_require__(/*! @/constants/ApiErrors */ "./src/constants/ApiErrors.ts");
const FaxRepository_1 = __webpack_require__(/*! @/repositories/FaxRepository */ "./src/repositories/FaxRepository.ts");
class FaxController extends BaseController_1.BaseController {
    constructor() {
        super(...arguments);
        this.sendFaxByTelnyx = async (request, response) => {
            try {
                const req = request;
                const requestData = request.body;
                const result = await FaxRepository_1.FaxRepository.sendFaxByTelnyx(requestData, req.user);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result,
                    },
                }));
            }
            catch (error) {
                if (!super.isNull(error.status)) {
                    super.handleError(error, error, response);
                }
                else {
                    super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
                }
            }
        };
        this.faxList = async (request, response) => {
            try {
                const req = request;
                const result = await FaxRepository_1.FaxRepository.faxList(request.body, req.user);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result,
                    },
                }));
            }
            catch (error) {
                if (!super.isNull(error.status)) {
                    super.handleError(error, error, response);
                }
                else {
                    super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
                }
            }
        };
        this.faxToNumberList = async (request, response) => {
            try {
                const req = request;
                const result = await FaxRepository_1.FaxRepository.faxToNumberList(request.body, req.user);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result,
                    },
                }));
            }
            catch (error) {
                if (!super.isNull(error.status)) {
                    super.handleError(error, error, response);
                }
                else {
                    super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
                }
            }
        };
        this.handleFaxWebhook = async (request, response) => {
            try {
                const req = request;
                const result = await FaxRepository_1.FaxRepository.handleFaxWebhook(request.body, req.user);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result,
                    },
                }));
            }
            catch (error) {
                if (!super.isNull(error.status)) {
                    super.handleError(error, error, response);
                }
                else {
                    super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
                }
            }
        };
    }
}
exports.FaxController = FaxController;


//# sourceURL=webpack://callmama-sms-api/./src/controllers/FaxController.ts?
}