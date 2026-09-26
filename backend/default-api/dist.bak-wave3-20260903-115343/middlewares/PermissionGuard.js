"use strict";
/* Route-level "does your role's permission tree allow this?"
 *
 *   userRoute.delete("/delete/:uuid", auth, RequireAdminRole,
 *       RequirePermission("account_setting.access.USER.action.delete"), ...)
 *
 * Runs after `auth` (it needs req.auth) and, where one is wired, after
 * RequireAdminRole: that guard answers "is the caller an administrator at all",
 * this one answers "did the administrator's role get this particular box
 * ticked". Both are needed; neither replaces the other.
 *
 * The tree, its sources and the decision are in helpers/permissionTree.ts and
 * services/PermissionTreeService.ts. The account owner (ADMIN) passes
 * everything. A caller whose role cannot be resolved is refused.
 *
 * MODES - the same switch shape as CompanyPolicyLock:
 *   PERMISSION_ENFORCE unset / "report"  log "would have refused", let it through
 *   PERMISSION_ENFORCE=enforce           answer 403 { message, permission }
 *
 * Report is the default on purpose. Some of these routes (/api/user/list is
 * the obvious one) are read by screens that have nothing to do with the People
 * page, and the trees seeded for the built-in roles have never been checked
 * against real traffic. A few days of the log line show which keys real roles
 * are missing before anything is refused.
 *
 * A failure inside the check (database away, role table unreadable) lets the
 * request through in report mode and refuses it in enforce mode, so enforce is
 * never quietly open.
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
exports.RequirePermission = void 0;
const PermissionTreeService_1 = __importDefault(require("../services/PermissionTreeService"));
const permissionTree_1 = require("../helpers/permissionTree");
const RequirePermission = (key, options = {}) => {
    return (req, res, next) => __awaiter(void 0, void 0, void 0, function* () {
        var _a;
        const auth = req.auth;
        if (!(auth === null || auth === void 0 ? void 0 : auth.uuid) || !(auth === null || auth === void 0 ? void 0 : auth.company_uuid)) {
            return res.status(401).json({ success: false, message: "Un-authenticate or deleted User" });
        }
        if (options.when && !options.when(req))
            return next();
        const mode = (0, permissionTree_1.permissionMode)(process.env.PERMISSION_ENFORCE);
        const rawTarget = options.target ? options.target(req) : "";
        const targetUuid = String((_a = (Array.isArray(rawTarget) ? rawTarget[0] : rawTarget)) !== null && _a !== void 0 ? _a : "").trim();
        const isSelf = !!targetUuid && targetUuid === String(auth.uuid).trim();
        try {
            const { decision, context } = yield PermissionTreeService_1.default.decide(auth, key, {
                isSelf,
                selfKey: options.selfKey,
            });
            const outcome = (0, permissionTree_1.applyMode)(decision, mode, key);
            if (!outcome.pass) {
                return res.status(outcome.status).json(outcome.body);
            }
            if (outcome.log && !decision.ok) {
                console.warn("permissionGuard: report mode, would have refused", JSON.stringify({
                    user: auth.uuid,
                    company: auth.company_uuid,
                    role: context.systemRole,
                    role_uuid: context.roleUuid,
                    custom_role_uuid: context.customRoleUuid,
                    tree_source: context.chosen.source,
                    key,
                    reason: decision.reason,
                    self: isSelf,
                    route: `${req.method} ${(req.originalUrl || "").split("?")[0]}`,
                }));
            }
            return next();
        }
        catch (error) {
            console.error("permissionGuard: check failed:", (error === null || error === void 0 ? void 0 : error.message) || error);
            if (mode === "enforce") {
                return res.status(403).json({
                    success: false,
                    message: "Your permissions could not be checked, so this was not allowed. Please try again.",
                    permission: key,
                });
            }
            return next();
        }
    });
};
exports.RequirePermission = RequirePermission;
exports.default = exports.RequirePermission;
