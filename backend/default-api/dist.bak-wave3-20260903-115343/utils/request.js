"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getString = getString;
exports.getParams = getParams;
function getString(value, fallback = '') {
    if (Array.isArray(value))
        return value[0];
    return value !== null && value !== void 0 ? value : fallback;
}
function getParams(params) {
    const result = {};
    for (const key in params) {
        const value = params[key];
        result[key] = Array.isArray(value) ? value[0] : value;
    }
    return result;
}
