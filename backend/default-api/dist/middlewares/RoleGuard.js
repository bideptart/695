"use strict";
/* Route-level "administrators only".
 *
 * Sits in front of the routes that add, remove or re-role people, manage roles,
 * or edit the company template. Each handler still runs the per-target rules
 * from helpers/roleGuard.ts (own role, owner-only); this only settles the one
 * question that has no target: is the caller an administrator at all?
 *
 * The decision is on the caller's resolved system role, never on the free-text
 * users.role string. A caller whose role cannot be resolved is refused.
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
exports.RequireAdminRole = void 0;
const RoleResolverService_1 = __importDefault(require("../services/RoleResolverService"));
const roleGuard_1 = require("../helpers/roleGuard");
const RequireAdminRole = (req, res, next) => __awaiter(void 0, void 0, void 0, function* () {
    const auth = req.auth;
    if (!(auth === null || auth === void 0 ? void 0 : auth.uuid) || !(auth === null || auth === void 0 ? void 0 : auth.company_uuid)) {
        return res.status(401).json({ success: false, message: "Un-authenticate or deleted User" });
    }
    try {
        const caller = yield RoleResolverService_1.default.resolveCaller(auth);
        const decision = (0, roleGuard_1.decideAdminAction)({ caller });
        if (!decision.ok) {
            return res.status(decision.status).json({ success: false, message: decision.message });
        }
        return next();
    }
    catch (error) {
        console.error("RequireAdminRole: could not resolve the caller's role:", (error === null || error === void 0 ? void 0 : error.message) || error);
        return res.status(403).json({
            success: false,
            message: "Your role could not be checked, so this change was not made. Please try again.",
        });
    }
});
exports.RequireAdminRole = RequireAdminRole;
