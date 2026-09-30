"use strict";
/* The C12 structure endpoints: extensions, the manager line, the caller-ID
 * name and the default office.
 *
 * Every handler here is thin on purpose. The rules are in lib/c12/*, which are
 * byte-identical twins of the frontend modules and have their tests there; the
 * I/O is in the three C12 services. What is left is: read the company off the
 * token, never off the body; ask; answer; and write the refusal down.
 *
 * THE COMPANY IS ALWAYS req.auth.company_uuid. A company_uuid in a body is
 * never read. Every one of these endpoints would otherwise let somebody read
 * another company's extensions, or rename another company's calls.
 *
 * REFUSALS ARE AUDITED THROUGH lib/c12/auditSeam, which resolves C9's
 * AuditLogService at run time and does nothing where C9 has not landed. C9 is
 * not on 181 today, so on 181 today these refusals happen and are not recorded.
 */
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
const BaseController_1 = __importDefault(require("../controllers/BaseController"));
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));
const C12ExtensionService_1 = __importDefault(require("../services/C12ExtensionService"));
const C12ManagerService_1 = __importDefault(require("../services/C12ManagerService"));
const C12CompanyService_1 = __importDefault(require("../services/C12CompanyService"));
const C12MembershipService_1 = __importDefault(require("../services/C12MembershipService"));
const auditSeam_1 = require("../lib/c12/auditSeam");
const callerIdName_1 = require("../lib/c12/callerIdName");
const refusalStatus_1 = require("../lib/c12/refusalStatus");
class C12StructureController extends BaseController_1.default {
    constructor() {
        super(...arguments);
        /* ---- Extensions ------------------------------------------------------ */
        /** GET /api/c12/extension/next-free?office=<site_uuid> */
        this.nextFreeExtension = (req, res) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const { company_uuid } = req.auth;
            const office = String((_b = (_a = req.query) === null || _a === void 0 ? void 0 : _a.office) !== null && _b !== void 0 ? _b : "").trim() || null;
            const { extension, partial } = yield C12ExtensionService_1.default.nextFreeFor(company_uuid, office);
            if (!extension) {
                return this.sendSuccess(res, "No free extension in this range", {
                    extension: null,
                    partial,
                    message: partial
                        ? "The numbers already in use could not all be read, so no suggestion is being made."
                        : "Every number in this location's range is taken. Widen the range, or free one up.",
                });
            }
            return this.sendSuccess(res, "Next free extension", { extension, partial });
        });
        /** POST /api/c12/extension/check  { extension, site_uuid?, ignore_uuid? } */
        this.checkExtension = (req, res) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            const { company_uuid } = req.auth;
            const verdict = yield C12ExtensionService_1.default.checkExtensionFor({
                company_uuid,
                extension: (_a = req.body) === null || _a === void 0 ? void 0 : _a.extension,
                site_uuid: (_c = (_b = req.body) === null || _b === void 0 ? void 0 : _b.site_uuid) !== null && _c !== void 0 ? _c : null,
                ignore_uuid: (_e = (_d = req.body) === null || _d === void 0 ? void 0 : _d.ignore_uuid) !== null && _e !== void 0 ? _e : null,
            });
            /* Advisory: a 200 with ok:false, because the admin is still typing.
               The refusal that matters is the one on the save. */
            return this.sendSuccess(res, verdict.ok ? "Free" : "Not available", verdict);
        });
        /** PUT /api/c12/extension/:user_uuid  { extension, site_uuid? } */
        this.setExtension = (req, res) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g;
            const { company_uuid } = req.auth;
            const user_uuid = String((_b = (_a = req.params) === null || _a === void 0 ? void 0 : _a.user_uuid) !== null && _b !== void 0 ? _b : "").trim();
            if (!user_uuid)
                return this.sendError(res, "Which person?");
            const result = yield C12ExtensionService_1.default.allocateExtension({
                company_uuid,
                user_uuid,
                extension: (_c = req.body) === null || _c === void 0 ? void 0 : _c.extension,
                site_uuid: (_e = (_d = req.body) === null || _d === void 0 ? void 0 : _d.site_uuid) !== null && _e !== void 0 ? _e : null,
                ignore_uuid: user_uuid,
            });
            if (!result.ok) {
                const status = (0, refusalStatus_1.statusForC12Refusal)(result.code);
                yield this.refused(req, "c12.extension.set", "user", user_uuid, String((_f = result.message) !== null && _f !== void 0 ? _f : "").slice(0, 200), status);
                return this.sendError(res, result.message || "That extension cannot be used.", {
                    code: result.code,
                    holder: (_g = result.holder) !== null && _g !== void 0 ? _g : null,
                }, status);
            }
            return this.sendSuccess(res, "Extension saved", { extension: result.extension });
        });
        /** POST /api/c12/office/:site_uuid/extension-range  { prefix?, range_start?, range_end? } */
        this.setOfficeRange = (req, res) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k;
            const { company_uuid } = req.auth;
            const site_uuid = String((_b = (_a = req.params) === null || _a === void 0 ? void 0 : _a.site_uuid) !== null && _b !== void 0 ? _b : "").trim();
            const body = ((_c = req.body) !== null && _c !== void 0 ? _c : {});
            const proposed = {
                site_uuid,
                name: String((_d = body.name) !== null && _d !== void 0 ? _d : "this location"),
                prefix: (_e = body.prefix) !== null && _e !== void 0 ? _e : null,
                range_start: (_f = body.range_start) !== null && _f !== void 0 ? _f : null,
                range_end: (_g = body.range_end) !== null && _g !== void 0 ? _g : null,
            };
            const overlaps = yield C12ExtensionService_1.default.prefixOverlapsFor(company_uuid, proposed);
            if (overlaps.length) {
                const message = overlaps.map((overlap) => overlap.message).join(" ");
                yield this.refused(req, "c12.office.range", "site", site_uuid, message.slice(0, 200), 409);
                return this.sendError(res, message, { code: "OVERLAP", overlaps }, 409);
            }
            const Site = require("../models/Site").default;
            yield Site.update({
                extension_prefix: (_h = body.prefix) !== null && _h !== void 0 ? _h : null,
                extension_range_start: (_j = body.range_start) !== null && _j !== void 0 ? _j : null,
                extension_range_end: (_k = body.range_end) !== null && _k !== void 0 ? _k : null,
            }, { where: { uuid: site_uuid, company_uuid } });
            return this.sendSuccess(res, "Extension range saved", proposed);
        });
        /** GET /api/c12/extension/pool */
        this.extensionPool = (req, res) => __awaiter(this, void 0, void 0, function* () {
            const { company_uuid } = req.auth;
            const { pool, offices } = yield C12ExtensionService_1.default.poolAndOffices(company_uuid);
            return this.sendSuccess(res, "Extension pool", { pool, offices });
        });
        /** POST /api/c12/extension/pool  { start, end } */
        this.setExtensionPool = (req, res) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            const { company_uuid } = req.auth;
            const body = ((_a = req.body) !== null && _a !== void 0 ? _a : {});
            const Company = require("../models/Company").default;
            yield Company.update({
                extension_pool_start: String((_b = body.start) !== null && _b !== void 0 ? _b : "").trim() || null,
                extension_pool_end: String((_c = body.end) !== null && _c !== void 0 ? _c : "").trim() || null,
            }, { where: { uuid: company_uuid } });
            return this.sendSuccess(res, "Extension range saved");
        });
        /* ---- The manager line ------------------------------------------------ */
        /** PUT /api/user/:uuid/manager  { manager_uuid | null }
         *
         *  Deliberately NOT a field on /api/user/update: that handler destructures
         *  a fixed key list and replaces the record, and eight other callers share
         *  it. One field, one route, nothing else can move through it. */
        this.setManager = (req, res) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f;
            const { company_uuid } = req.auth;
            const person_uuid = String((_b = (_a = req.params) === null || _a === void 0 ? void 0 : _a.uuid) !== null && _b !== void 0 ? _b : "").trim();
            const raw = (_c = req.body) === null || _c === void 0 ? void 0 : _c.manager_uuid;
            const manager_uuid = raw === null || raw === undefined || String(raw).trim() === "" ? null : String(raw).trim();
            const result = yield C12ManagerService_1.default.setManager(company_uuid, person_uuid, manager_uuid);
            if (!result.ok) {
                const status = (0, refusalStatus_1.statusForC12Refusal)(result.code);
                yield this.refused(req, "c12.manager.set", "user", person_uuid, String((_d = result.message) !== null && _d !== void 0 ? _d : "").slice(0, 200), status);
                return this.sendError(res, result.message || "That manager cannot be set.", { code: result.code }, status);
            }
            return this.sendSuccess(res, manager_uuid ? "Manager saved" : "Manager cleared", {
                manager_uuid: (_e = result.manager_uuid) !== null && _e !== void 0 ? _e : null,
                manager_name: (_f = result.manager_name) !== null && _f !== void 0 ? _f : null,
            });
        });
        /** GET /api/c12/people/search?person=<uuid>&q=<term>&limit=<n>
         *
         *  The manager picker's only source. It answers with people this ONE person
         *  may report to, already filtered for company, self and loops, so the list
         *  cannot offer something the save refuses. The save still re-checks. */
        this.searchManagers = (req, res) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f;
            const { company_uuid } = req.auth;
            const person_uuid = String((_b = (_a = req.query) === null || _a === void 0 ? void 0 : _a.person) !== null && _b !== void 0 ? _b : "").trim();
            if (!person_uuid)
                return this.sendError(res, "Which person?");
            const result = yield C12ManagerService_1.default.searchManagers(company_uuid, person_uuid, (_d = (_c = req.query) === null || _c === void 0 ? void 0 : _c.q) !== null && _d !== void 0 ? _d : "", Number((_f = (_e = req.query) === null || _e === void 0 ? void 0 : _e.limit) !== null && _f !== void 0 ? _f : 20));
            return this.sendSuccess(res, "People who could be the manager", result);
        });
        /** GET /api/c12/people/by-manager - the grouped list, Unassigned included. */
        this.peopleByManager = (req, res) => __awaiter(this, void 0, void 0, function* () {
            const { company_uuid } = req.auth;
            const grouped = yield C12ManagerService_1.default.groupsFor(company_uuid);
            return this.sendSuccess(res, "People by manager", grouped);
        });
        /* ---- The caller-ID name ---------------------------------------------- */
        /** GET /api/c12/company/caller-id-name */
        this.getCompanyCallerIdName = (req, res) => __awaiter(this, void 0, void 0, function* () {
            const { company_uuid } = req.auth;
            const current = yield C12CompanyService_1.default.companyCallerIdName(company_uuid);
            return this.sendSuccess(res, "Company caller ID name", Object.assign(Object.assign({}, current), { caveat: callerIdName_1.CALLER_ID_DISPLAY_CAVEAT }));
        });
        /** POST /api/c12/company/caller-id-name  { name } */
        this.setCompanyCallerIdName = (req, res) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const { company_uuid } = req.auth;
            const result = yield C12CompanyService_1.default.setCompanyCallerIdName(company_uuid, (_a = req.body) === null || _a === void 0 ? void 0 : _a.name);
            if (!result.ok) {
                const status = (0, refusalStatus_1.statusForC12Refusal)(result.code);
                yield this.refused(req, "c12.caller_id_name.company", "company", company_uuid, String((_b = result.message) !== null && _b !== void 0 ? _b : "").slice(0, 200), status);
                return this.sendError(res, result.message || "That name cannot be used.", { code: result.code }, status);
            }
            return this.sendSuccess(res, "Caller ID name saved", { name: result.name, caveat: callerIdName_1.CALLER_ID_DISPLAY_CAVEAT });
        });
        /** POST /api/c12/number/:uuid/caller-id-name  { name } */
        this.setNumberCallerIdName = (req, res) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            const { company_uuid } = req.auth;
            const number_uuid = String((_b = (_a = req.params) === null || _a === void 0 ? void 0 : _a.uuid) !== null && _b !== void 0 ? _b : "").trim();
            const result = yield C12CompanyService_1.default.setNumberCallerIdName(company_uuid, number_uuid, (_c = req.body) === null || _c === void 0 ? void 0 : _c.name);
            if (!result.ok) {
                const status = (0, refusalStatus_1.statusForC12Refusal)(result.code);
                yield this.refused(req, "c12.caller_id_name.number", "did_number", number_uuid, String((_d = result.message) !== null && _d !== void 0 ? _d : "").slice(0, 200), status);
                return this.sendError(res, result.message || "That name cannot be used.", { code: result.code }, status);
            }
            const resolution = yield C12CompanyService_1.default.resolveForNumber(company_uuid, number_uuid);
            return this.sendSuccess(res, "Caller ID name saved", {
                name: result.name,
                in_force: resolution,
                caveat: callerIdName_1.CALLER_ID_DISPLAY_CAVEAT,
            });
        });
        /* ---- The default office ---------------------------------------------- */
        /** POST /api/c12/office/:site_uuid/make-default */
        this.makeDefaultOffice = (req, res) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            const { company_uuid } = req.auth;
            const site_uuid = String((_b = (_a = req.params) === null || _a === void 0 ? void 0 : _a.site_uuid) !== null && _b !== void 0 ? _b : "").trim();
            const result = yield C12CompanyService_1.default.makeDefault(company_uuid, site_uuid);
            if (!result.ok) {
                const status = (0, refusalStatus_1.statusForC12Refusal)(result.code);
                yield this.refused(req, "c12.office.default", "site", site_uuid, String((_c = result.message) !== null && _c !== void 0 ? _c : "").slice(0, 200), status);
                return this.sendError(res, result.message || "That location cannot become the default.", { code: result.code }, status);
            }
            return this.sendSuccess(res, "Default location saved", { default_uuid: result.default_uuid });
        });
        /** DELETE /api/c12/office/:site_uuid?successor=<uuid> */
        this.deleteOffice = (req, res) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h;
            const { company_uuid } = req.auth;
            const site_uuid = String((_b = (_a = req.params) === null || _a === void 0 ? void 0 : _a.site_uuid) !== null && _b !== void 0 ? _b : "").trim();
            const successor = String((_f = (_d = (_c = req.query) === null || _c === void 0 ? void 0 : _c.successor) !== null && _d !== void 0 ? _d : (_e = req.body) === null || _e === void 0 ? void 0 : _e.successor_uuid) !== null && _f !== void 0 ? _f : "").trim() || null;
            const result = yield C12CompanyService_1.default.deleteOffice(company_uuid, site_uuid, successor);
            if (!result.ok) {
                const status = (0, refusalStatus_1.statusForC12Refusal)(result.code);
                yield this.refused(req, "c12.office.delete", "site", site_uuid, String((_g = result.message) !== null && _g !== void 0 ? _g : "").slice(0, 200), status);
                return this.sendError(res, result.message || "That location cannot be deleted.", { code: result.code }, status);
            }
            return this.sendSuccess(res, "Location deleted", { new_default_uuid: (_h = result.new_default_uuid) !== null && _h !== void 0 ? _h : null });
        });
        /* ---- Contact-centre licences and room members ------------------------ */
        /** GET /api/c12/contact-centre/licences */
        this.licenceSummary = (req, res) => __awaiter(this, void 0, void 0, function* () {
            const { company_uuid } = req.auth;
            return this.sendSuccess(res, "Contact-centre licences", yield C12MembershipService_1.default.summaryFor(company_uuid));
        });
        /** POST /api/c12/contact-centre/check-roster  { queue_uuid?, user_uuids[] } */
        this.checkRoster = (req, res) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            const { company_uuid } = req.auth;
            const body = ((_a = req.body) !== null && _a !== void 0 ? _a : {});
            const plan = yield C12MembershipService_1.default.checkRoster(company_uuid, (_b = body.queue_uuid) !== null && _b !== void 0 ? _b : null, Array.isArray(body.user_uuids) ? body.user_uuids : []);
            if (!plan.ok) {
                yield this.refused(req, "c12.licence.join", "queue", (_c = body.queue_uuid) !== null && _c !== void 0 ? _c : null, String((_d = plan.message) !== null && _d !== void 0 ? _d : "").slice(0, 200), 409);
                return this.sendError(res, plan.message || "No contact-centre licences left.", plan, 409);
            }
            return this.sendSuccess(res, "Licences available", plan);
        });
        /** GET /api/c12/rooms?office=<site_uuid> - the rooms a picker may offer. */
        this.rooms = (req, res) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const { company_uuid } = req.auth;
            const office = String((_b = (_a = req.query) === null || _a === void 0 ? void 0 : _a.office) !== null && _b !== void 0 ? _b : "").trim() || null;
            const devices = yield C12MembershipService_1.default.roomsFor(company_uuid, office);
            return this.sendSuccess(res, "Room phones", { rooms: devices });
        });
    }
    actor(req) {
        return __awaiter(this, void 0, void 0, function* () {
            const auth = req.auth;
            let client_ip = null;
            try {
                client_ip = yield CommonHelper_1.default.getClientIp(req);
            }
            catch (_a) {
                client_ip = null;
            }
            return (0, auditSeam_1.c12Actor)(auth, client_ip);
        });
    }
    /** One place so a refusal is never recorded with a different shape. */
    refused(req_1, action_1, entity_type_1, entity_uuid_1, summary_1) {
        return __awaiter(this, arguments, void 0, function* (req, action, entity_type, entity_uuid, summary, status_code = 422) {
            yield (0, auditSeam_1.recordC12)(yield this.actor(req), {
                action,
                entity_type,
                entity_uuid,
                summary,
                outcome: "denied",
                status_code,
            });
        });
    }
}
exports.default = C12StructureController;
