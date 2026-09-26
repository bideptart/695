"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DID_WW_KEY = exports.DID_WW_URL = void 0;
const normalizeBaseUrl = (value) => {
    if (!value)
        return undefined;
    return value.replace(/\/+$/, "/");
};
exports.DID_WW_URL = normalizeBaseUrl(process.env.DID_WW_URL);
exports.DID_WW_KEY = process.env.DID_WW_KEY;
