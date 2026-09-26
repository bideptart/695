"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BaseController = void 0;
const ResponseModel_1 = require("./ResponseModel");
class BaseController {
    handleError(apiError, error, response) {
        if ((apiError === null || apiError === void 0 ? void 0 : apiError.status) === undefined) {
            response.status(apiError.status).send(new ResponseModel_1.ResponseModel({
                success: false,
                error: {
                    message: (error === null || error === void 0 ? void 0 : error.message) ? error === null || error === void 0 ? void 0 : error.message : apiError.message,
                },
            }));
        }
        else {
            response.status(apiError === null || apiError === void 0 ? void 0 : apiError.status).send(new ResponseModel_1.ResponseModel({
                success: false,
                error: {
                    message: error === null || error === void 0 ? void 0 : error.message,
                },
            }));
        }
    }
    isNull(val) {
        if (typeof val === "string") {
            val = val.trim();
        }
        if (val === undefined ||
            val === null ||
            typeof val === "undefined" ||
            val === "" ||
            val === "undefined" ||
            typeof val === undefined) {
            return true;
        }
        return false;
    }
}
exports.BaseController = BaseController;
//# sourceMappingURL=BaseController.js.map