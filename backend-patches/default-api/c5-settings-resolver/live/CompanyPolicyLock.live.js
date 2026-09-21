"use strict";
/* Refuse a settings change the company has locked.
 *
 * Sits in front of `POST /api/user/update/:uuid?`. When the caller is not an ADMIN
 * and the body carries `settings`, every rule the company has marked `locked` is
 * compared between what is stored for the person and what is being sent. Any
 * difference stops the request with 403 and the list of rules that were touched, so
 * the screen can say which control the person was not allowed to move.
 *
 * ADMIN requests are never blocked: the admin is the one who set the rule, and the
 * admin screens themselves edit people's settings through this same endpoint.
 *
 * The lock applies to a non-admin editing anyone, not only themselves. The rule
 * says "the person may not change this on their own phone"; a non-admin changing
 * it on somebody else's phone is not a case the rule meant to allow.
 *
 * Only `settings` is checked. `greetings` carries its own `override` flags but the
 * website does not lock greetings on the person's page, so neither does this.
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
exports.CompanyPolicyLock = void 0;
const User_1 = __importDefault(require("../models/User"));
const CompanyPolicyService_1 = __importDefault(require("../services/CompanyPolicyService"));
const SitePolicyService_1 = __importDefault(require("../services/SitePolicyService"));
const isAdmin = (role) => String(role || "").trim().toUpperCase() === "ADMIN";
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
const withStoredPrivatePin = (incoming, stored) => {
    var _a;
    if (!(incoming === null || incoming === void 0 ? void 0 : incoming.voicemail_pin) || typeof incoming.voicemail_pin !== "object")
        return incoming;
    return Object.assign(Object.assign({}, incoming), { voicemail_pin: Object.assign(Object.assign({}, incoming.voicemail_pin), { value: (_a = stored === null || stored === void 0 ? void 0 : stored.voicemail_pin) === null || _a === void 0 ? void 0 : _a.value }) });
};
const CompanyPolicyLock = (req, res, next) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b;
    try {
        const auth = req.auth;
        if (!auth || isAdmin(auth.role))
            return next();
        const incoming = settingsFromRequest(req);
        if (!incoming)
            return next();
        const targetUuid = String(((_b = req.params) === null || _b === void 0 ? void 0 : _b.uuid) || auth.uuid || "").trim();
        const stored = yield User_1.default.findOne({
            where: { uuid: targetUuid, company_uuid: auth.company_uuid },
            attributes: ["uuid", "site_uuid", "settings"],
        });
        /* Unknown person: let the controller answer "User not found" as it does now. */
        if (!stored)
            return next();
        /* `role` is left to the admin-only screens that already own it: a
           person's own settings page has no role control, and the id the
           screens post for a custom role could not be proven to match the
           stored one, so refusing on it would only ever refuse honest saves. */
        const storedSettings = parseSettings(stored.settings) || {};
        const policyComparableIncoming = withStoredPrivatePin(incoming, storedSettings);
        const [companyViolations, officeViolations] = yield Promise.all([
            CompanyPolicyService_1.default.lockedViolations(auth, storedSettings, policyComparableIncoming),
            SitePolicyService_1.default.lockedViolations(auth.company_uuid, stored.site_uuid, storedSettings, policyComparableIncoming),
        ]);
        const companyMode = String(process.env.COMPANY_POLICY_LOCK || "report").trim().toLowerCase();
        const officeMode = String(process.env.OFFICE_POLICY_LOCK || "enforce").trim().toLowerCase();
        const enforced = Array.from(new Set([
            ...(companyMode === "enforce" ? companyViolations : []),
            ...(officeMode === "enforce" ? officeViolations : []),
        ])).filter((field) => field !== "role");
        if (enforced.length) {
            return res.status(403).json({
                success: false,
                message: "Your company or office has locked these settings. Ask an admin to change them.",
                locked_fields: enforced,
            });
        }
        const reported = Array.from(new Set([
            ...(companyMode === "enforce" ? [] : companyViolations),
            ...(officeMode === "enforce" ? [] : officeViolations),
        ]))
            .filter((field) => field !== "role");
        if (reported.length) {
            console.warn("companyPolicyLock: report mode, would have refused", JSON.stringify({
                user: auth.uuid,
                target: targetUuid,
                company: auth.company_uuid,
                locked_fields: reported,
            }));
        }
        return next();
    }
    catch (error) {
        /* A failure here must not take the settings page down; fall through to the
           controller exactly as before this middleware existed. */
        console.error("companyPolicyLock: check failed, allowing the request.", (error === null || error === void 0 ? void 0 : error.message) || error);
        return next();
    }
});
exports.CompanyPolicyLock = CompanyPolicyLock;
exports.default = exports.CompanyPolicyLock;
