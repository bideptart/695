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
var _a;
Object.defineProperty(exports, "__esModule", { value: true });
exports.DidwwService = void 0;
const BaseController_1 = __importDefault(require("../controllers/BaseController"));
const axios_1 = __importDefault(require("axios"));
class DidwwService extends BaseController_1.default {
    constructor() {
        super();
    }
    static callDidwwGetRequest(url) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const response = yield axios_1.default.get(`${this.didUrl}/v3/${url}`, {
                    headers: {
                        'Api-Key': this.apiKey,
                    },
                });
                return response.data;
            }
            catch (error) {
                return { success: false, message: error === null || error === void 0 ? void 0 : error.message };
            }
        });
    }
}
exports.DidwwService = DidwwService;
_a = DidwwService;
DidwwService.didUrl = `${process.env.DIDWW_API_URL}`;
DidwwService.apiKey = `${process.env.DIDWW_API_KEY}`;
// private static didUrlWholesale: string = `https://wholesale-api.mycountrymobile.com/api/did/`;
DidwwService.didUrlWholesale = `http://localhost:9000/api/did/`;
DidwwService.apiKeyWholesale = `ba4b170c5df9b05f87762fe8e0c17a4302bc0bb9`;
DidwwService.didHeaderWholesale = {
    "Accept": "application/json",
    "Content-Type": "application/json",
    "Api-Key": _a.apiKeyWholesale,
};
