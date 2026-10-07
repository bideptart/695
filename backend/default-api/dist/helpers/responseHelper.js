"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.notFound = exports.productionErrors = exports.developmentErrors = exports.sendSuccess = exports.sendError = exports.catchErrors = void 0;
exports.methodNotAllowedHandler = methodNotAllowedHandler;
exports.routeNotFoundHandler = routeNotFoundHandler;
exports.errorHandler = errorHandler;
const globalResponse_1 = __importDefault(require("../responses/globalResponse"));
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const winston_1 = __importDefault(require("winston"));
const logDir = path_1.default.join(__dirname, "../../logs");
if (!fs_1.default.existsSync(logDir)) {
    fs_1.default.mkdirSync(logDir, { recursive: true });
}
const ymdDate = new Date().toISOString().substring(0, 10);
const logger = winston_1.default.createLogger({
    level: "info",
    format: winston_1.default.format.combine(winston_1.default.format.timestamp(), winston_1.default.format.json(), /*MCM_NUMBERS_ROUND3_V1*/ require("./numbersRound3").redactedFormat(winston_1.default)),
    transports: [
        new winston_1.default.transports.File({
            filename: path_1.default.join(logDir, `errors-${ymdDate}.log`),
            level: "error",
        }),
        new winston_1.default.transports.File({
            filename: path_1.default.join(logDir, `combined-${ymdDate}.log`),
        }),
    ],
});
const logErrorToFile = (req, err, statusCode) => {
    logger.error((err === null || err === void 0 ? void 0 : err.message) || String(err), {
        endpoint: req.originalUrl || req.url,
        error: (err === null || err === void 0 ? void 0 : err.stack) || String(err),
        method: req.method,
        statusCode,
    });
};
const catchErrors = (fn) => {
    return function (req, res, next) {
        Promise.resolve(fn(req, res, next)).catch((err) => {
            // Log the error for debugging purposes
            // console.error("Caught error:", err);
            var _a, _b;
            // Extract file name and line number from the stack trace
            const stackLines = err.stack ? err.stack.split("\n") : [];
            const errorDetails = stackLines.length > 1
                ? stackLines[1].trim()
                : "No stack trace available";
            if (res.headersSent) {
                return next(err);
            }
            // Handle different types of errors
            if (err instanceof Error) {
                const statusCode = Number((err === null || err === void 0 ? void 0 : err.statusCode) || (err === null || err === void 0 ? void 0 : err.status) || 422);
                logErrorToFile(req, err, statusCode);
                (0, exports.sendError)(res, (_a = err.message) !== null && _a !== void 0 ? _a : globalResponse_1.default.FAILURE, (_b = err === null || err === void 0 ? void 0 : err.data) !== null && _b !== void 0 ? _b : null, statusCode);
            }
            else if (typeof err === "string") {
                logErrorToFile(req, err, 422);
                (0, exports.sendError)(res, err);
            }
            else {
                logErrorToFile(req, err, 422);
                (0, exports.sendError)(res, "An unexpected error occurred.");
            }
        });
    };
};
exports.catchErrors = catchErrors;
// Helper function to send errors in the response
const sendError = (res, message, data = null, statusCode = 422) => {
    if (res.headersSent) {
        return;
    }
    ;
    let _response = { success: false, message };
    if (data) {
        _response["data"] = data;
    }
    return res.status(statusCode).json(_response);
};
exports.sendError = sendError;
const sendSuccess = (res, message = "Success", data = null, statusCode = 200) => {
    if (res.headersSent) {
        return;
    }
    ;
    let _response = { success: true, data: { message } };
    if (data) {
        if (!_response.data.result) {
            _response.data['result'] = Object.assign({}, data);
        }
        else {
            _response["data"] = Object.assign({}, data);
        }
    }
    return res.status(statusCode).json(_response);
};
exports.sendSuccess = sendSuccess;
function methodNotAllowedHandler(req, res, next) {
    res.status(405).json({ message: "Method Not Allowed" });
}
function routeNotFoundHandler(req, res) {
    res.status(404).json({ message: "Route Not Found" });
}
function errorHandler(err, req, res, next) {
    console.error("Internal Server Error:", err.message);
    res.status(500).json({ message: "Internal Server Error" });
}
/*
  Development Error Handler
*/
const developmentErrors = (err, req, res, next) => {
    err.stack = err.stack || "";
    const errorDetails = {
        message: err.message,
        status: err.status || 500,
        stack: err.stack,
    };
    res.status(err.status || 500).json(errorDetails);
};
exports.developmentErrors = developmentErrors;
/*
  Production Error Handler
*/
const productionErrors = (err, req, res, next) => {
    res.status(err.status || 500).json({
        error: "Internal Server Error",
    });
};
exports.productionErrors = productionErrors;
/*
  404 Not Found Handler
*/
const notFound = (req, res, next) => {
    res.status(404).json({
        message: "Route not found",
    });
};
exports.notFound = notFound;
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
