"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.callDidwwRequestWholeSaleApi = void 0;
const axios_1 = __importDefault(require("axios"));
const didHelper_1 = require("./didHelper");
const callDidwwRequestWholeSaleApi = (url_1, data_1, ...args_1) => __awaiter(void 0, [url_1, data_1, ...args_1], void 0, function* (url, data, method = 'POST', extraHeaders = {}) {
    try {
        const response = yield (0, axios_1.default)({
            method: method,
            // url: `${DID_WW_URL}${url}`,
            // url: `http://localhost:9000/api/identity/upload/proof`,
            url: `https://wholesale-api.mycountrymobile.com/api/${url}`,
            data,
            headers: Object.assign(Object.assign({}, didHelper_1.WW_HEADER2), extraHeaders),
            timeout: 120000,
            maxBodyLength: Infinity,
            maxContentLength: Infinity,
        });
        return response.data;
    }
    catch (err) {
        throw err;
    }
});
exports.callDidwwRequestWholeSaleApi = callDidwwRequestWholeSaleApi;
