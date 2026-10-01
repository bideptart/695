"use strict";
exports.sendError = (res, message, data, status) => res._end(status || 400, { error: { message }, data: data || null });
exports.sendSuccess = (res, message, data) => res._end(200, { message, data });
