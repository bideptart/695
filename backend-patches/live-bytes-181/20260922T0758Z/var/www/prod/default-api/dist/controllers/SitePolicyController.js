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
const BaseController_1 = __importDefault(require("./BaseController"));
const responseHelper_1 = require("../helpers/responseHelper");
const SitePolicyService_1 = __importDefault(require("../services/SitePolicyService"));
const SettingsHierarchyService_1 = __importDefault(require("../services/SettingsHierarchyService"));
const VoicemailPinRolloutService_1 = __importDefault(require("../services/VoicemailPinRolloutService"));
const PropagationAuditService_1 = __importDefault(require("../services/PropagationAuditService"));
const policyRegistry_1 = require("../services/policyRegistry");
class SitePolicyController extends BaseController_1.default {
    catalog(_req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            return (0, responseHelper_1.sendSuccess)(res, "Success", {
                registry_version: policyRegistry_1.POLICY_REGISTRY_VERSION,
                precedence: policyRegistry_1.POLICY_PRECEDENCE,
                policies: (0, policyRegistry_1.policyRegistryCatalog)(),
                office_sections: (0, policyRegistry_1.officePolicySectionCatalog)(),
            });
        });
    }
    propagation(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const auth = req.auth;
            const dashboard = yield PropagationAuditService_1.default.dashboard(auth.company_uuid, (_a = req.body) === null || _a === void 0 ? void 0 : _a.limit);
            return (0, responseHelper_1.sendSuccess)(res, "Success", dashboard);
        });
    }
    listCompany(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const auth = req.auth;
            const sites = yield SitePolicyService_1.default.listCompany(auth.company_uuid);
            return (0, responseHelper_1.sendSuccess)(res, "Success", { sites });
        });
    }
    list(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const auth = req.auth;
            const sections = yield SitePolicyService_1.default.list(auth.company_uuid, String(req.params.site_uuid || ""));
            return (0, responseHelper_1.sendSuccess)(res, "Success", { site_uuid: req.params.site_uuid, sections });
        });
    }
    get(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const auth = req.auth;
            const row = yield SitePolicyService_1.default.get(auth.company_uuid, String(req.params.site_uuid || ""), (_a = req.body) === null || _a === void 0 ? void 0 : _a.section);
            if (!row)
                return _super.sendError.call(this, res, "No office policy has been saved for this section.", null, 404);
            return (0, responseHelper_1.sendSuccess)(res, "Success", row);
        });
    }
    history(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            const auth = req.auth;
            const rows = yield SitePolicyService_1.default.history(auth.company_uuid, String(req.params.site_uuid || ""), (_a = req.body) === null || _a === void 0 ? void 0 : _a.section, (_b = req.body) === null || _b === void 0 ? void 0 : _b.limit);
            return (0, responseHelper_1.sendSuccess)(res, "Success", {
                site_uuid: req.params.site_uuid,
                section: (_c = req.body) === null || _c === void 0 ? void 0 : _c.section,
                rows,
            });
        });
    }
    save(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            const auth = req.auth;
            const result = yield SitePolicyService_1.default.save({
                companyUuid: auth.company_uuid,
                siteUuid: String(req.params.site_uuid || ""),
                section: (_a = req.body) === null || _a === void 0 ? void 0 : _a.section,
                settings: (_b = req.body) === null || _b === void 0 ? void 0 : _b.settings,
                expectedVersion: (_c = req.body) === null || _c === void 0 ? void 0 : _c.version,
                auth,
                actorUuid: auth.uuid,
                actorName: `${auth.first_name || ""} ${auth.last_name || ""}`.trim() || null,
                correlationId: req.header("x-correlation-id"),
            });
            return (0, responseHelper_1.sendSuccess)(res, result.changed ? "Office policy saved." : "Nothing has changed.", result);
        });
    }
    bulkSave(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const auth = req.auth;
            const result = yield SitePolicyService_1.default.bulkSave({
                companyUuid: auth.company_uuid,
                changes: (_a = req.body) === null || _a === void 0 ? void 0 : _a.changes,
                actorUuid: auth.uuid,
                actorName: `${auth.first_name || ""} ${auth.last_name || ""}`.trim() || null,
                correlationId: req.header("x-correlation-id"),
            });
            const failed = result.results.filter((item) => !item.ok).length;
            const changed = result.results.filter((item) => item.ok && item.changed).length;
            return (0, responseHelper_1.sendSuccess)(res, failed
                ? `${changed} office policy updates saved; ${failed} require review.`
                : `${changed} office policy updates saved.`, result);
        });
    }
    bulkPreview(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const auth = req.auth;
            const result = yield SitePolicyService_1.default.bulkPreview({
                companyUuid: auth.company_uuid,
                changes: (_a = req.body) === null || _a === void 0 ? void 0 : _a.changes,
                correlationId: req.header("x-correlation-id"),
            });
            const ready = result.results.filter((item) => item.ok).length;
            const blocked = result.results.length - ready;
            return (0, responseHelper_1.sendSuccess)(res, blocked ? `${ready} updates are ready; ${blocked} require review.` : `${ready} updates are ready.`, result);
        });
    }
    effective(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const auth = req.auth;
            const targetUuid = String(req.params.uuid || auth.uuid || "");
            const result = yield SettingsHierarchyService_1.default.resolveForUser(auth, targetUuid);
            if (!result)
                return _super.sendError.call(this, res, "User could not be found in your company.", null, 404);
            return (0, responseHelper_1.sendSuccess)(res, "Success", result);
        });
    }
    voicemailPinStatus(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const result = yield VoicemailPinRolloutService_1.default.status(req.auth);
            return (0, responseHelper_1.sendSuccess)(res, "Success", result);
        });
    }
    voicemailPinSave(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            const auth = req.auth;
            const result = yield VoicemailPinRolloutService_1.default.savePolicy({
                companyUuid: auth.company_uuid,
                required: ((_a = req.body) === null || _a === void 0 ? void 0 : _a.required) === true,
                enforceAfter: (_b = req.body) === null || _b === void 0 ? void 0 : _b.enforce_after,
                expectedVersion: (_c = req.body) === null || _c === void 0 ? void 0 : _c.version,
                actorUuid: auth.uuid,
                actorName: `${auth.first_name || ""} ${auth.last_name || ""}`.trim() || null,
            });
            return (0, responseHelper_1.sendSuccess)(res, result.changed ? "Voicemail PIN rollout policy saved." : "Nothing has changed.", result);
        });
    }
    voicemailPinHistory(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const rows = yield VoicemailPinRolloutService_1.default.history(req.auth.company_uuid, (_a = req.body) === null || _a === void 0 ? void 0 : _a.limit);
            return (0, responseHelper_1.sendSuccess)(res, "Success", { rows });
        });
    }
    voicemailPinRemind(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const result = yield VoicemailPinRolloutService_1.default.remind(req.auth, {
                userUuids: (_a = req.body) === null || _a === void 0 ? void 0 : _a.user_uuids,
                confirm: ((_b = req.body) === null || _b === void 0 ? void 0 : _b.confirm) === true,
            });
            return (0, responseHelper_1.sendSuccess)(res, result.preview ? "Reminder preview ready; no messages were sent." : "Reminder request completed.", result);
        });
    }
}
exports.default = SitePolicyController;
