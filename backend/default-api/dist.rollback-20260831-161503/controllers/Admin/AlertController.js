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
const SecurityAlertApiService_1 = require("../../services/SecurityAlertApiService");
const BaseController_1 = __importDefault(require("../BaseController"));
class AlertController extends BaseController_1.default {
    constructor() {
        super(...arguments);
        this.rules = (_request, response) => __awaiter(this, void 0, void 0, function* () {
            const result = yield SecurityAlertApiService_1.SecurityAlertApiService.getAlertRules();
            return this.sendSuccess(response, "Success", result);
        });
        this.recipients = (_request, response) => __awaiter(this, void 0, void 0, function* () {
            const result = yield SecurityAlertApiService_1.SecurityAlertApiService.getAlertRecipients();
            return this.sendSuccess(response, "Success", result);
        });
        this.saveRules = (request, response) => __awaiter(this, void 0, void 0, function* () {
            const admin = request.auth;
            const result = yield SecurityAlertApiService_1.SecurityAlertApiService.saveAlertRules(Object.assign(Object.assign({}, request.body), { actor_uuid: admin.uuid }));
            return this.sendSuccess(response, "Alert rules updated successfully", result);
        });
        this.saveRecipients = (request, response) => __awaiter(this, void 0, void 0, function* () {
            const admin = request.auth;
            const result = yield SecurityAlertApiService_1.SecurityAlertApiService.saveAlertRecipients(Object.assign(Object.assign({}, request.body), { actor_uuid: admin.uuid }));
            return this.sendSuccess(response, "Alert recipients updated successfully", result);
        });
        this.list = (request, response) => __awaiter(this, void 0, void 0, function* () {
            const result = yield SecurityAlertApiService_1.SecurityAlertApiService.listAlerts(request.body);
            return this.sendSuccess(response, "Success", result);
        });
        this.detail = (request, response) => __awaiter(this, void 0, void 0, function* () {
            const result = yield SecurityAlertApiService_1.SecurityAlertApiService.getAlertDetail(this.getUuid(request));
            return this.sendSuccess(response, "Success", result);
        });
        this.acknowledge = (request, response) => __awaiter(this, void 0, void 0, function* () {
            const admin = request.auth;
            const result = yield SecurityAlertApiService_1.SecurityAlertApiService.acknowledgeAlert(this.getUuid(request), admin.uuid);
            return this.sendSuccess(response, "Alert acknowledged", result);
        });
        this.resolve = (request, response) => __awaiter(this, void 0, void 0, function* () {
            const admin = request.auth;
            const result = yield SecurityAlertApiService_1.SecurityAlertApiService.resolveAlert(this.getUuid(request), admin.uuid);
            return this.sendSuccess(response, "Alert resolved", result);
        });
        this.releaseBlock = (request, response) => __awaiter(this, void 0, void 0, function* () {
            const admin = request.auth;
            const result = yield SecurityAlertApiService_1.SecurityAlertApiService.releaseAlertBlock(this.getUuid(request), admin.uuid);
            return this.sendSuccess(response, "Alert block released", result);
        });
    }
    getUuid(request) {
        return String(request.params.uuid);
    }
}
exports.default = AlertController;
