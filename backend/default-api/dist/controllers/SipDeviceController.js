"use strict";
/* Desk phones (Yealink, Poly) for the admin's own company.
 *
 *   POST /api/desk-phones/list          { search?, page?, limit? }
 *   POST /api/desk-phones/add           { mac_address, vendor, model, serial_number?, owner?, label?, supplied_by? }
 *   POST /api/desk-phones/bulk-add      { text }  or  { rows: [...] }
 *   POST /api/desk-phones/update        { uuid, label?, owner?, model?, serial_number?, supplied_by? }
 *   POST /api/desk-phones/credentials   { uuid }   -> what to type into the phone
 *   POST /api/desk-phones/rotate-secret { uuid }
 *   POST /api/desk-phones/remove        { uuid }
 *   GET  /api/desk-phones/template.csv
 *   GET  /api/desk-phones/catalogue     -> vendors and models the screen offers
 *   POST /api/desk-phones/mine          -> the signed-in person's own phones
 *   POST /api/desk-phones/mine/credentials { uuid }  -> own phone only
 *
 * The company always comes from the session. */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __rest = (this && this.__rest) || function (s, e) {
    var t = {};
    for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p) && e.indexOf(p) < 0)
        t[p] = s[p];
    if (s != null && typeof Object.getOwnPropertySymbols === "function")
        for (var i = 0, p = Object.getOwnPropertySymbols(s); i < p.length; i++) {
            if (e.indexOf(p[i]) < 0 && Object.prototype.propertyIsEnumerable.call(s, p[i]))
                t[p[i]] = s[p[i]];
        }
    return t;
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const BaseController_1 = __importDefault(require("./BaseController"));
const responseHelper_1 = require("../helpers/responseHelper");
const SipDeviceService_1 = __importStar(require("../services/SipDeviceService"));
const sipDeviceLogic_1 = require("../lib/sipDeviceLogic");
const companySection_1 = require("../lib/companySection");
class SipDeviceController extends BaseController_1.default {
    constructor() {
        super(...arguments);
        this.list = (req, res) => __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { company_uuid } = req.auth;
            const data = yield SipDeviceService_1.default.list(company_uuid, (_a = req.body) !== null && _a !== void 0 ? _a : {});
            return (0, responseHelper_1.sendSuccess)(res, "Success", data);
        });
        this.mine = (req, res) => __awaiter(this, void 0, void 0, function* () {
            const { company_uuid, uuid, db_name } = req.auth;
            const result = yield SipDeviceService_1.default.listMine(company_uuid, String(uuid));
            /* Told alongside the list so My Phone can offer "Add a phone" only when
               the company allows it - the same rule mineAdd enforces. */
            const self_setup_allowed = yield SipDeviceController.selfSetupAllowed(db_name, company_uuid, String(uuid));
            return (0, responseHelper_1.sendSuccess)(res, "Success", { result, total: result.length, self_setup_allowed });
        });
        /* A person adds a phone for themselves. The phone is always theirs: the
           owner is taken from the session, never from the body, and a room
           extension is refused, so this route can never make somebody else's phone. */
        this.mineAdd = (req, res) => __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { company_uuid, uuid, db_name, email } = req.auth;
            if (!(yield SipDeviceController.selfSetupAllowed(db_name, company_uuid, String(uuid)))) {
                return this.sendError(res, "Adding your own desk phone is switched off for your company. Ask an administrator to add it, or to turn on self setup under Company > Desk phones.", null, 403);
            }
            const body = (_a = req.body) !== null && _a !== void 0 ? _a : {};
            const input = {
                mac_address: body.mac_address,
                vendor: body.vendor,
                model: body.model,
                serial_number: body.serial_number,
                label: body.label,
                /* Their own phone is by definition one they brought. */
                supplied_by: "customer",
                owner: String(email || ""),
            };
            try {
                const device = yield SipDeviceService_1.default.add(company_uuid, input, uuid !== null && uuid !== void 0 ? uuid : null);
                return (0, responseHelper_1.sendSuccess)(res, "Desk phone added.", device, 201);
            }
            catch (error) {
                return this.fail(res, error);
            }
        });
        this.mineCredentials = (req, res) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const { company_uuid, uuid: me } = req.auth;
            const uuid = String((_b = (_a = req.body) === null || _a === void 0 ? void 0 : _a.uuid) !== null && _b !== void 0 ? _b : "");
            if (!uuid)
                return this.sendError(res, "Which phone? uuid is required.", null, 422);
            try {
                return (0, responseHelper_1.sendSuccess)(res, "Success", yield SipDeviceService_1.default.credentials(company_uuid, uuid, { user_uuid: String(me) }));
            }
            catch (error) {
                return this.fail(res, error);
            }
        });
        this.catalogue = (_req, res) => __awaiter(this, void 0, void 0, function* () {
            return (0, responseHelper_1.sendSuccess)(res, "Success", { vendors: sipDeviceLogic_1.SUPPORTED_VENDORS, models: sipDeviceLogic_1.VENDOR_MODELS });
        });
        this.template = (_req, res) => __awaiter(this, void 0, void 0, function* () {
            res.setHeader("Content-Type", "text/csv; charset=utf-8");
            res.setHeader("Content-Disposition", 'attachment; filename="desk-phones-template.csv"');
            return res.status(200).send(sipDeviceLogic_1.BULK_TEMPLATE_CSV);
        });
        this.add = (req, res) => __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { company_uuid, uuid } = req.auth;
            try {
                const device = yield SipDeviceService_1.default.add(company_uuid, (_a = req.body) !== null && _a !== void 0 ? _a : {}, uuid !== null && uuid !== void 0 ? uuid : null);
                return (0, responseHelper_1.sendSuccess)(res, "Desk phone added.", device, 201);
            }
            catch (error) {
                return this.fail(res, error);
            }
        });
        this.bulkAdd = (req, res) => __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { company_uuid, uuid } = req.auth;
            try {
                const outcome = yield SipDeviceService_1.default.bulkAdd(company_uuid, (_a = req.body) !== null && _a !== void 0 ? _a : {}, uuid !== null && uuid !== void 0 ? uuid : null);
                const n = outcome.added.length;
                const message = outcome.rejected.length === 0
                    ? `${n} desk phone${n === 1 ? "" : "s"} added.`
                    : `${n} added, ${outcome.rejected.length} row${outcome.rejected.length === 1 ? "" : "s"} need attention.`;
                return (0, responseHelper_1.sendSuccess)(res, message, outcome);
            }
            catch (error) {
                return this.fail(res, error);
            }
        });
        this.update = (req, res) => __awaiter(this, void 0, void 0, function* () {
            var _a;
            const { company_uuid } = req.auth;
            const _b = (_a = req.body) !== null && _a !== void 0 ? _a : {}, { uuid } = _b, patch = __rest(_b, ["uuid"]);
            if (!uuid)
                return this.sendError(res, "Which phone? uuid is required.", null, 422);
            try {
                const device = yield SipDeviceService_1.default.update(company_uuid, String(uuid), patch);
                return (0, responseHelper_1.sendSuccess)(res, "Desk phone updated.", device);
            }
            catch (error) {
                return this.fail(res, error);
            }
        });
        this.credentials = (req, res) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const { company_uuid } = req.auth;
            const uuid = String((_b = (_a = req.body) === null || _a === void 0 ? void 0 : _a.uuid) !== null && _b !== void 0 ? _b : "");
            if (!uuid)
                return this.sendError(res, "Which phone? uuid is required.", null, 422);
            try {
                return (0, responseHelper_1.sendSuccess)(res, "Success", yield SipDeviceService_1.default.credentials(company_uuid, uuid));
            }
            catch (error) {
                return this.fail(res, error);
            }
        });
        this.rotateSecret = (req, res) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const { company_uuid } = req.auth;
            const uuid = String((_b = (_a = req.body) === null || _a === void 0 ? void 0 : _a.uuid) !== null && _b !== void 0 ? _b : "");
            if (!uuid)
                return this.sendError(res, "Which phone? uuid is required.", null, 422);
            try {
                yield SipDeviceService_1.default.rotateSecret(company_uuid, uuid);
                return (0, responseHelper_1.sendSuccess)(res, "New SIP password issued. The phone needs the new details.", { uuid });
            }
            catch (error) {
                return this.fail(res, error);
            }
        });
        this.remove = (req, res) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const { company_uuid } = req.auth;
            const uuid = String((_b = (_a = req.body) === null || _a === void 0 ? void 0 : _a.uuid) !== null && _b !== void 0 ? _b : "");
            if (!uuid)
                return this.sendError(res, "Which phone? uuid is required.", null, 422);
            try {
                const gone = yield SipDeviceService_1.default.remove(company_uuid, uuid);
                return (0, responseHelper_1.sendSuccess)(res, "Desk phone removed.", gone);
            }
            catch (error) {
                return this.fail(res, error);
            }
        });
    }
    fail(res, error) {
        var _a;
        if (error instanceof SipDeviceService_1.SipDeviceError) {
            return this.sendError(res, error.message, (_a = error.details) !== null && _a !== void 0 ? _a : null, error.status);
        }
        throw error;
    }
    /** Company > Desk phones > "People may set up their own desk phone". */
    static selfSetupAllowed(db_name, company_uuid, actor_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                return (0, companySection_1.selfSetupAllowedFrom)(yield (0, companySection_1.readCompanySection)(db_name, company_uuid, "desk_phones", actor_uuid));
            }
            catch (_a) {
                return false;
            }
        });
    }
}
exports.default = SipDeviceController;
