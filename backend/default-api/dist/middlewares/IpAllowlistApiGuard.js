"use strict";
/* The API-key surface's own copy of the allowlist check.
 *
 * `checkIpAllowlist` (see `IpAllowlistService.ts`) is called directly from
 * `AuthController.login` because a session login and an API-key request start
 * from different information - login has an email and a password to resolve a
 * company from; an API-key request has the key. This file is the second
 * caller, wired in as ordinary Express middleware rather than an inline call,
 * because a middleware is what an existing API-key route can be given without
 * its handler needing to know this feature exists.
 *
 * NOT MOUNTED ANYWHERE BY THIS PATCH. Api-key authentication in this codebase
 * lives behind more than one entry point (grep for how `AuthMiddleware.ts` and
 * `PrivateCallAuth.ts` each resolve a caller before this was written), and
 * deciding WHICH of those should gain a network restriction - and whether a
 * server-to-server integration that has never needed one should suddenly get
 * one - is a product decision, not a default this patch should make silently.
 * Mount this on the specific router(s) an operator chooses, after confirming
 * with them which API-key traffic is expected to originate outside a
 * company's own office network today (webhook receivers and third-party
 * integrations very often do, deliberately).
 *
 * Usage once mounted:
 *
 *   router.use("/some/api-key/route", ipAllowlistApiGuard);
 *
 * expects `req.auth` (or a resolved company context earlier middleware
 * attaches) to already carry `company_uuid` and, for the audit log, `uuid`.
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
exports.ipAllowlistApiGuard = void 0;
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));
const IpAllowlistService_1 = require("../services/IpAllowlistService");
const ipAllowlistFeatureFlag_1 = require("./ipAllowlistFeatureFlag");
const Company_1 = __importDefault(require("../models/Company"));
const ipAllowlistApiGuard = (req, res, next) => __awaiter(void 0, void 0, void 0, function* () {
    if (!(0, ipAllowlistFeatureFlag_1.ipAllowlistEnforcementEnabled)())
        return next();
    const auth = req.auth;
    const companyUuid = auth === null || auth === void 0 ? void 0 : auth.company_uuid;
    if (!companyUuid)
        return next();
    try {
        const company = yield Company_1.default.findOne({
            where: { uuid: companyUuid },
            attributes: ["db_name"],
        });
        if (!(company === null || company === void 0 ? void 0 : company.db_name))
            return next();
        const clientIp = yield CommonHelper_1.default.getClientIp(req);
        const result = yield (0, IpAllowlistService_1.checkIpAllowlist)({
            dbName: company.db_name,
            companyUuid,
            clientIp,
            userUuid: (auth === null || auth === void 0 ? void 0 : auth.uuid) || null,
        });
        if (!result.allowed) {
            return res.status(403).json({
                success: false,
                message: "This request is not allowed from this network.",
                error: { code: "IP_NOT_ALLOWED" },
            });
        }
        return next();
    }
    catch (_a) {
        // Same fail-open rule as the login path: a broken CHECK must not
        // become an outage for every API-key call this company makes.
        return next();
    }
});
exports.ipAllowlistApiGuard = ipAllowlistApiGuard;
