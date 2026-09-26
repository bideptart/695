"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.paginate = exports.notFound = exports.productionErrors = exports.developmentErrors = exports.sendSuccess = exports.sendError = exports.catchErrors = void 0;
exports.methodNotAllowedHandler = methodNotAllowedHandler;
exports.routeNotFoundHandler = routeNotFoundHandler;
exports.errorHandler = errorHandler;
const catchErrors = (fn) => {
    return function (req, res, next) {
        Promise.resolve(fn(req, res, next)).catch((err) => {
            // Log the error for debugging purposes
            console.error("Caught error:", err);
            // Extract file name and line number from the stack trace
            const stackLines = err.stack ? err.stack.split("\n") : [];
            const errorDetails = stackLines.length > 1
                ? stackLines[1].trim()
                : "No stack trace available";
            // Handle different types of errors
            if (err instanceof Error) {
                (0, exports.sendError)(res, `Error: ${err.message}. Details: ${errorDetails}`);
            }
            else if (typeof err === "string") {
                (0, exports.sendError)(res, err);
            }
            else {
                (0, exports.sendError)(res, "An unexpected error occurred.");
            }
        });
    };
};
exports.catchErrors = catchErrors;
// Helper function to send errors in the response
const sendError = (res, message, data = null, statusCode = 400) => {
    let _response = { success: false, message };
    if (data) {
        _response["data"] = data;
    }
    return res.status(statusCode).json(_response);
};
exports.sendError = sendError;
const sendSuccess = (res, message, data = null, statusCode = 200) => {
    let _response = { success: false, message };
    if (data) {
        _response["data"] = data;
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
const paginate = async (req, data) => {
    const { limit = 100, page = 1 } = req.body;
    const { count: total, rows } = data;
    const totalPages = Math.ceil(total / limit || 100);
    return {
        page,
        pageSize: limit,
        total,
        totalPages,
        rows: rows,
    };
};
exports.paginate = paginate;
//# sourceMappingURL=responseHelper.js.map