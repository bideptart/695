"use strict";
/* Refuse a voicemail PIN shorter than the company's rule (Company > Policies >
 * Voicemail policy, min_pin_length 4..10). COMPILED BY HAND from
 * src/middlewares/VoicemailPinPolicy.ts - keep the two in step. Only a PIN
 * that is being changed is checked; a rule that cannot be read lets the save
 * through, as CompanyPolicyLock does. */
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
exports.VoicemailPinPolicy = void 0;
const User_1 = __importDefault(require("../models/User"));
const CompanyPolicyService_1 = __importDefault(require("../services/CompanyPolicyService"));
const companySection_1 = require("../lib/companySection");
const parseSettings = (value) => {
    if (typeof value === "string") {
        try {
            return JSON.parse(value);
        }
        catch (error) {
            return null;
        }
    }
    return value && typeof value === "object" ? value : null;
};
const settingsFromRequest = (req) => {
    var _a, _b, _c;
    return parseSettings((_b = (_a = req.body) === null || _a === void 0 ? void 0 : _a.settings) !== null && _b !== void 0 ? _b : (((_c = req.body) === null || _c === void 0 ? void 0 : _c.key) === "settings" ? req.body.value : null));
};
const pinOf = (settings) => {
    const node = settings === null || settings === void 0 ? void 0 : settings.voicemail_pin;
    const raw = node && typeof node === "object" ? node.value : undefined;
    return raw === undefined || raw === null ? "" : String(raw).trim();
};
const VoicemailPinPolicy = (req, res, next) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c;
    try {
        const auth = req.auth;
        if (!auth)
            return next();
        const incoming = settingsFromRequest(req);
        if (!incoming)
            return next();
        const pin = pinOf(incoming);
        if (!pin)
            return next();
        const policy = yield CompanyPolicyService_1.default.readPolicy(auth);
        const minLength = policy.source === "none" ? 4 : ((0, companySection_1.minPinLengthFrom)((_b = policy.settings) === null || _b === void 0 ? void 0 : _b.company_policies) || 4);
        if (/^\d+$/.test(pin) && pin.length >= minLength && pin.length <= 10)
            return next();
        const targetUuid = String(((_c = req.params) === null || _c === void 0 ? void 0 : _c.uuid) || auth.uuid || "").trim();
        const stored = yield User_1.default.findOne({
            where: { uuid: targetUuid, company_uuid: auth.company_uuid },
            attributes: ["uuid", "settings"],
        });
        if (stored && pinOf(parseSettings(stored.settings) || {}) === pin)
            return next();
        return res.status(422).json({
            success: false,
            message: `Voicemail PIN must contain only ${minLength} to 10 digits.`,
            field: "settings.voicemail_pin.value",
            min_pin_length: minLength,
        });
    }
    catch (error) {
        console.error("voicemailPinPolicy: check failed, allowing the request.", (error === null || error === void 0 ? void 0 : error.message) || error);
        return next();
    }
});
exports.VoicemailPinPolicy = VoicemailPinPolicy;
exports.default = exports.VoicemailPinPolicy;
