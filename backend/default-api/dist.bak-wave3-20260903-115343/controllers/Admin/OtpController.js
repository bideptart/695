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
const BaseController_1 = __importDefault(require("../../controllers/BaseController"));
const OtpCountryService_1 = require("../../services/OtpCountryService");
class OtpController extends BaseController_1.default {
    constructor() {
        super(...arguments);
        this.countries = (_request, response) => __awaiter(this, void 0, void 0, function* () {
            const result = yield OtpCountryService_1.OtpCountryService.listCountries();
            return this.sendSuccess(response, "Success", result);
        });
        this.saveCountries = (request, response) => __awaiter(this, void 0, void 0, function* () {
            const admin = request.auth;
            const result = yield OtpCountryService_1.OtpCountryService.saveCountries(request.body, admin === null || admin === void 0 ? void 0 : admin.uuid);
            return this.sendSuccess(response, "OTP countries updated successfully", result);
        });
    }
}
exports.default = OtpController;
