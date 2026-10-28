"use strict";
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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
var _a;
Object.defineProperty(exports, "__esModule", { value: true });
const dotenv_1 = __importDefault(require("dotenv"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const Company_1 = __importDefault(require("../models/Company"));
const DeviceSecurityModel_1 = __importDefault(require("../models/DeviceSecurityModel"));
const User_1 = __importDefault(require("../models/User"));
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));
const IpAllowlistService_1 = require("../services/IpAllowlistService");
const ipAllowlistFeatureFlag_1 = require("../middlewares/ipAllowlistFeatureFlag");
const sequelize_1 = require("sequelize");
const PlanEntitlementGuard_1 = require("../helpers/PlanEntitlementGuard"); // plan-entitlement-guard
dotenv_1.default.config();
const PLAN_RENEW_SCOPE = "PLAN_RENEW";
const DEFAULT_MAX_CONCURRENT_LOGINS = 3;
const MAX_CONCURRENT_LOGINS = Math.max(1, Number.parseInt(String((_a = process.env.MAX_CONCURRENT_LOGINS) !== null && _a !== void 0 ? _a : DEFAULT_MAX_CONCURRENT_LOGINS), 10) || DEFAULT_MAX_CONCURRENT_LOGINS);
const LOGIN_LIMIT_EXCEEDED_MESSAGE = `Your session has been logged out because this account reached the ${MAX_CONCURRENT_LOGINS} active login limit.`;
const PLAN_RENEW_ALLOWED_ROUTES = new Set([
    "GET:/api/user/info",
    "POST:/api/user/current-plan-detail",
    "POST:/api/card/list",
    "POST:/api/payment/plan-renew",
    /*MCM_NUMBERS_ROUND3_V1*/
    /* The renewal screen prices the renewal before it is paid for, naming its
       own company. That request now has to prove whose it is, so the session
       it is made with must be let through to it. */
    "POST:/api/plan/calculate-tax",
    "POST:/api/payment/upgrade-trial-plan",
    /*MCM_LICENSING_V1 a suspended licensing company's admin may see Licensing and pay */
    "GET:/api/licensing/snapshot",
    "POST:/api/licensing/renewal/simulate",
    "POST:/api/licensing/wallet/top-up",
]);
const auth = (req, res, next) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k;
    try {
        const jwtSecret = process.env.JWT_SECRET;
        const authHeader = req.headers.authorization;
        if (!authHeader) {
            return res.status(401).json({ message: "Authorization header missing" });
        }
        const parts = authHeader.split(" ");
        if (parts.length !== 2 || parts[0] !== "Bearer") {
            return res.status(401).json({ message: "Invalid token format" });
        }
        const token = parts[1];
        let decoded;
        try {
            decoded = jsonwebtoken_1.default.verify(token, jwtSecret);
        }
        catch (err) {
            return res.status(401).json({ message: `Unauthorized: ${err.message}` });
        }
        // ✅ CHECK: skip device check for guest
        const isGuest = ["guest", "aiBot"].includes(decoded === null || decoded === void 0 ? void 0 : decoded.type);
        if (!isGuest) {
            const decodedUserUuid = String((_a = decoded === null || decoded === void 0 ? void 0 : decoded.uuid) !== null && _a !== void 0 ? _a : "").trim();
            if (!decodedUserUuid) {
                console.warn("auth: token-carries-no-uuid " + req.method + " " + (req.originalUrl || "").split("?")[0]);
                return res.status(401).json({ message: `Your session has been logged out. Please log in again.` });
            }
            const activeSessions = yield DeviceSecurityModel_1.default.findAll({
                where: { user_uuid: decodedUserUuid },
                attributes: ["uuid", "user_uuid", "token", "created_at"],
                include: [
                    {
                        model: User_1.default,
                        as: "user_detail",
                        required: false,
                        attributes: {
                            exclude: ["auto_recharge_setting", "low_balance_settings"],
                        },
                        include: [
                            {
                                model: Company_1.default,
                                as: "company",
                                attributes: [
                                    "amount",
                                    "stripe_token",
                                    "plan_uuid",
                                    "db_name",
                                    "website_uuid",
                                    "plan_status",
                                    "plan_features", // plan-entitlement-guard
                                ],
                                required: false,
                            },
                        ],
                    },
                ],
                order: [["created_at", "DESC"]],
                limit: MAX_CONCURRENT_LOGINS,
            });
            let deviceTokenExist = null;
            for (const session of activeSessions) {
                const storedToken = String((_b = session === null || session === void 0 ? void 0 : session.token) !== null && _b !== void 0 ? _b : "").trim();
                if (!storedToken) {
                    continue;
                }
                // Keep existing plaintext sessions valid while new sessions are stored encrypted.
                if (storedToken === token) {
                    yield session.update({ token: yield CommonHelper_1.default.encrypt(token) });
                    deviceTokenExist = session;
                    break;
                }
                try {
                    if ((yield CommonHelper_1.default.decrypt(storedToken)) === token) {
                        deviceTokenExist = session;
                        break;
                    }
                }
                catch (error) {
                    // A decrypt failure means this is not a matching encrypted token.
                    // One line, no stack: this fires for every request a browser makes
                    // with a stale token, and the ten-line stack was flooding the log.
                    console.warn("auth: stored session token could not be decrypted (" +
                        ((error && (error.code || error.message)) || error) +
                        ") " +
                        req.method +
                        " " +
                        (req.originalUrl || "").split("?")[0]);
                    // A decrypt failure means this is not a matching encrypted token.
                }
            }
            if (!deviceTokenExist) {
                const encryptedToken = yield CommonHelper_1.default.encrypt(token);
                const storedSession = yield DeviceSecurityModel_1.default.findOne({
                    where: {
                        token: {
                            [sequelize_1.Op.in]: [encryptedToken, token],
                        },
                    },
                    attributes: ["user_uuid"],
                });
                const storedSessionUserUuid = String((_c = storedSession === null || storedSession === void 0 ? void 0 : storedSession.user_uuid) !== null && _c !== void 0 ? _c : "").trim();
                if (!storedSession || !storedSessionUserUuid || storedSessionUserUuid !== decodedUserUuid) {
                    console.warn("auth: session-not-matched uuid=" + decodedUserUuid + " reason=" + (!storedSession ? "token-not-in-store" : (!storedSessionUserUuid ? "row-has-no-user" : "row-belongs-to-other")) + " " + req.method + " " + (req.originalUrl || "").split("?")[0]);
                    return res.status(401).json({ message: `Your session has been logged out. Please log in again.` });
                }
                return res.status(401).json({ message: LOGIN_LIMIT_EXCEEDED_MESSAGE });
            }
            // continue with your existing logic
            const { access_scope } = decoded;
            const sessionUserUuid = String((_d = deviceTokenExist === null || deviceTokenExist === void 0 ? void 0 : deviceTokenExist.user_uuid) !== null && _d !== void 0 ? _d : "").trim();
            const user = deviceTokenExist === null || deviceTokenExist === void 0 ? void 0 : deviceTokenExist.user_detail;
            if (!sessionUserUuid ||
                sessionUserUuid !== decodedUserUuid ||
                !user ||
                !user.role ||
                !user.company) {
                return res.status(401).json({ message: "Un-authenticate or deleted User" });
            }
            /* People module stage 2 (11 Sep 2026): the company's inactivity timeout,
               enforced here rather than only in the browser. A session row that was
               never touched (updated_at = created_at) is treated as seen now, so
               switching the rule on does not sign every existing session out at once. */
            try {
                const idleSeconds = yield (yield Promise.resolve().then(() => __importStar(require("../services/ScimService")))).idleSecondsFor(/*MCM_POLICYREAD_V1 named fields, not a spread: `user` is a Sequelize row whose uuid/role are prototype getters, so the spread carried neither and tenant-api refused every read (re-applied on 104.131.68.96, 25 Sep 2026) */{ uuid: user.uuid, role: user.role, company_uuid: user.company_uuid || user.company.uuid, db_name: user.company.db_name, extension: user.extension, caller_id: user.caller_id, first_name: user.first_name, last_name: user.last_name });
                const createdAt = new Date(deviceTokenExist.created_at || Date.now()).getTime();
                const updatedAt = new Date(deviceTokenExist.updated_at || createdAt).getTime();
                const touchedBefore = updatedAt - createdAt > 1000;
                if (idleSeconds > 0 && touchedBefore && Date.now() - updatedAt > idleSeconds * 1000) {
                    yield DeviceSecurityModel_1.default.destroy({ where: { uuid: deviceTokenExist.uuid } });
                    return res.status(401).json({ message: "Signed out after inactivity. Please sign in again.", reason: "idle_timeout" });
                }
                if (!touchedBefore || Date.now() - updatedAt > 5 * 60 * 1000) {
                    DeviceSecurityModel_1.default.update({ updated_at: new Date() }, { where: { uuid: deviceTokenExist.uuid } }).catch(() => undefined);
                }
            }
            catch (idleError) { /* never on the request path */ }
            if ((0, ipAllowlistFeatureFlag_1.ipAllowlistEnforcementEnabled)()) {
                const clientIp = yield CommonHelper_1.default.getClientIp(req);
                const allowlistResult = yield (0, IpAllowlistService_1.checkIpAllowlist)({
                    dbName: user.company.db_name,
                    companyUuid: user.company_uuid,
                    clientIp,
                    userUuid: sessionUserUuid,
                    userRole: user.role,
                });
                if (!allowlistResult.allowed) {
                    // Refuse this request AND end the session, so the next
                    // attempt - from anywhere - has to go through login again,
                    // which is gated by the identical check.
                    yield DeviceSecurityModel_1.default.destroy({
                        where: { user_uuid: sessionUserUuid },
                    });
                    return res.status(403).json({
                        message: "This session is no longer valid from this network. Please sign in again.",
                        error: { code: "IP_NOT_ALLOWED" },
                    });
                }
            }
            // (rest of your logic unchanged...)
            if (access_scope === PLAN_RENEW_SCOPE) {
                const routePath = (req.originalUrl || "").split("?")[0];
                const routeKey = `${req.method.toUpperCase()}:${routePath}`;
                const isCompanyPlanInactive = ((_e = user === null || user === void 0 ? void 0 : user.company) === null || _e === void 0 ? void 0 : _e.plan_status) === "EXPIRED";
                /*MCM_NUMBERS_ROUND3_V1*/
                /* A plan-renewal session may sign out - itself, and nobody
                   else. Signing out was not on the list, so the portal could
                   not end this session; and once the plan had been paid for,
                   the session was refused everything, sign-out included. It is
                   let through whatever the plan's state. The sign-out route
                   takes a `user_uuid`: one that is not this session's own
                   person is refused here (helpers/numbersRound3). */
                const renewalSignOut = require("../helpers/numbersRound3").renewalSignOut(routeKey, req.body, user === null || user === void 0 ? void 0 : user.uuid);
                if (renewalSignOut.refuse) {
                    return res.status(403).json({ message: renewalSignOut.refuse });
                }
                if (!renewalSignOut.allowed && ((user === null || user === void 0 ? void 0 : user.role) !== "ADMIN" || !isCompanyPlanInactive)) {
                    return res.status(403).json({ message: "Your account is currently restricted. Please try again later." });
                }
                if (!renewalSignOut.allowed && !PLAN_RENEW_ALLOWED_ROUTES.has(routeKey)) {
                    return res.status(403).json({ message: "This endpoint is not available for plan renewal token." });
                }
            }
            else if ((user === null || user === void 0 ? void 0 : user.status) !== "ACTIVE") {
                /* Person states (3 Sep 2026): say which state it is, in plain
                   words. A suspended person's sessions are destroyed when they
                   are suspended, so this is mostly reached by a request that
                   was already in flight, or by a token minted before the
                   change. */
                const restricted = {
                    SUSPENDED: "Your account has been suspended. Ask your administrator to reactivate it.",
                    PENDING: "Your account is waiting to be activated. Accept your invitation or ask your administrator.",
                };
                return res.status(403).json({
                    message: restricted[String((_f = user === null || user === void 0 ? void 0 : user.status) !== null && _f !== void 0 ? _f : "")] || "Your account is currently restricted and cannot perform this action.",
                });
            }
            else if (((_g = user === null || user === void 0 ? void 0 : user.company) === null || _g === void 0 ? void 0 : _g.plan_status) !== "ACTIVE") {
                yield DeviceSecurityModel_1.default.destroy({
                    where: { user_uuid: sessionUserUuid },
                });
                return res.status(401).json({
                    message: "Your session has been logged out because your company plan is no longer active.",
                });
            }
            let response = Object.assign(Object.assign({}, user.toJSON()), ((_j = (_h = user.toJSON()) === null || _h === void 0 ? void 0 : _h.company) !== null && _j !== void 0 ? _j : {}));
            const domain = response === null || response === void 0 ? void 0 : response.company.db_name.replace("mcm_", "").concat((_k = process.env.DOMAIN_SUFFIX) !== null && _k !== void 0 ? _k : "").replace("@", ".");
            response.domain = domain;
            response.token = token;
            response.access_scope = access_scope;
            response.current_device_uuid = deviceTokenExist.uuid;
            delete response["company"];
            req.auth = response;
            /*MCM_LICENSING_SEAT_FEATURES_V1 the person's seat plan (helpers/licensing/seatPlan).
              Adds req.auth.seat_plan_uuid (on) or seat_plan_report_uuid (report).
              req.auth.plan_uuid stays the company's. Never throws, never blocks. */
            if (require("../helpers/licensing/seatPlan").mode() !== "off") {
                yield require("../helpers/licensing/seatPlan").attachSeatPlan(req.auth);
            }
            // req.auth = {
            //     ...user.toJSON(),
            //     token,
            //     access_scope
            // };
        }
        else {
            const nameParts = ((decoded === null || decoded === void 0 ? void 0 : decoded.name) || "").trim().split(/\s+/).filter(Boolean);
            const first_name = nameParts[0] || "Guest User";
            const last_name = nameParts.slice(1).join(" ") || "";
            req.auth = Object.assign(Object.assign({}, decoded), { first_name,
                last_name,
                token });
        }
        /* People module (10 Sep 2026): last sign-in / last activity, stamped at
           most once every ten minutes per person, never on the request path. */
        try {
            const stampUuid = String((req.auth && (req.auth.uuid || req.auth.user_uuid)) || "").trim();
            const stampType = String((req.auth && req.auth.type) || "");
            if (stampUuid && stampType !== "guest" && stampType !== "aiBot") {
                const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);
                User_1.default.update({ last_login_at: new Date() }, { where: { uuid: stampUuid, [sequelize_1.Op.or]: [{ last_login_at: null }, { last_login_at: { [sequelize_1.Op.lt]: tenMinutesAgo } }] }, hooks: false }).catch(() => undefined);
            }
        }
        catch (stampError) { /* never on the request path */ }
        // plan-entitlement-guard: does the company's plan include the module this route belongs to?
        // Report mode logs what it would refuse; PLAN_ENFORCE=enforce answers 403. Never throws.
        const planAnswer = yield (0, PlanEntitlementGuard_1.planEntitlementCheck)(req, res);
        if (planAnswer)
            return planAnswer;
        next();
    }
    catch (err) {
        console.error("🚀 Unauthorized ~ auth ~ err:", err);
        return res.status(401).json({ message: `Unauthorized: ${err === null || err === void 0 ? void 0 : err.message}` });
    }
});
exports.default = auth;
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
