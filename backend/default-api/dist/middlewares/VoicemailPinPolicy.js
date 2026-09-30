"use strict";
/* Refuse a voicemail PIN shorter than the company's rule.
 *
 * Company > Policies > Voicemail policy stores `min_pin_length` (4..10). It sits
 * in front of `POST /api/user/update/:uuid?`, the one path every voicemail
 * dialog in the product saves through - a person's own settings page and the
 * admin's people screen alike - and it applies to admins too: the rule is the
 * company's, not a lock on one person.
 *
 * Only a PIN that is being CHANGED is checked. A save that sends the stored PIN
 * back unchanged is never refused, so a rule tightened today does not stop
 * everybody with an older PIN from saving anything else until they pick a new
 * one. A failure to read the rule lets the save through, as CompanyPolicyLock
 * does: the settings page must not go down because tenant-api hiccupped.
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
        const incoming = parseSettings((_a = req.body) === null || _a === void 0 ? void 0 : _a.settings);
        if (!incoming)
            return next();
        const pin = pinOf(incoming);
        if (!pin)
            return next();
        const policy = yield CompanyPolicyService_1.default.readPolicy(auth);
        const minLength = policy.source === "none" ? null : (0, companySection_1.minPinLengthFrom)((_b = policy.settings) === null || _b === void 0 ? void 0 : _b.company_policies);
        if (!minLength || pin.length >= minLength)
            return next();
        const targetUuid = String(((_c = req.params) === null || _c === void 0 ? void 0 : _c.uuid) || auth.uuid || "").trim();
        const stored = yield User_1.default.findOne({
            where: { uuid: targetUuid, company_uuid: auth.company_uuid },
            attributes: ["uuid", "settings"],
        });
        /* Unchanged PIN: not this middleware's business. */
        if (stored && pinOf(parseSettings(stored.settings) || {}) === pin)
            return next();
        return res.status(422).json({
            success: false,
            message: `Voicemail PIN must be at least ${minLength} digits. Your company set that rule under Company > Policies.`,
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
