"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
class BaseController {
    sendError(res, message, data = null, statusCode = 422) {
        let _response = { success: false, message };
        if (data) {
            _response["data"] = data;
        }
        return res.status(statusCode).json(_response);
    }
    sendSuccess(res, message, data = null, statusCode = 200) {
        let _response = { success: false, message };
        if (data) {
            _response["data"] = data;
        }
        return res.status(statusCode).json(_response);
    }
}
exports.default = BaseController;
//# sourceMappingURL=BaseControllerOld.js.map