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
 * SCOPE - the third question, asked after the tree passes and only on routes
 * that act on a target person: "is that person inside the caller's admin
 * scope?" (helpers/adminScope.ts, services/AdminScopeService.ts). Reach is
 * derived from the role: a location admin reaches the people at their
 * locations (their own site unless the owner stored more); a group admin the
 * members of their groups (the groups they manage unless the owner stored a
 * list); the owner the whole company; anybody else only themselves. The log
 * line carries scope_source so it says whether a stored key or the role
 * default applied. It uses the same mode switch and the same log line, with
 * `reason: "scope"`, so the report-mode log answers both questions at once.
 * RequireInScope() is the
 * scope check alone, for routes that have no tree key (restore, suspend,
 * reactivate).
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
exports.RequireInScope = exports.RequirePermission = exports.scopeMode = void 0;
const PermissionTreeService_1 = __importDefault(require("../services/PermissionTreeService"));
const AdminScopeService_1 = __importDefault(require("../services/AdminScopeService"));
const permissionTree_1 = require("../helpers/permissionTree");
/*MCM_PERMISSION_FAILCLOSED_V1*/
/* B-NEW-4: the permission gate fails CLOSED. Only the literal word "report"
   turns enforcement off; unset, empty or a typo enforces. Deliberately local to
   this file and used only for PERMISSION_ENFORCE: the shared permissionMode()
   also serves PLAN_ENFORCE (NOT set on 181) and ADMIN_SCOPE_ENFORCE, and
   flipping their defaults would refuse real customer traffic. Per-route
   options.mode overrides are evaluated first and are unaffected. */
const mcmPermissionModeStrict = (raw) => String(raw !== null && raw !== void 0 ? raw : "").trim().toLowerCase() === "report" ? "report" : "enforce";
/* SCOPE MODE (15 Sep 2026). The scope question can be shadowed on its own:
   ADMIN_SCOPE_ENFORCE=report logs "would have refused" with reason "scope" and
   lets the request through while the tree question stays on PERMISSION_ENFORCE.
   Unset, the scope question follows the tree's mode as before. Used so the
   role-derived reach (effectiveScope) can be installed and watched before it
   refuses anybody. A per-guard options.mode still wins over both. */
const scopeMode = (fallback, env = process.env) => env.ADMIN_SCOPE_ENFORCE !== undefined && env.ADMIN_SCOPE_ENFORCE !== "" ? (0, permissionTree_1.permissionMode)(env.ADMIN_SCOPE_ENFORCE) : fallback;
exports.scopeMode = scopeMode;
const targetUuids = (raw) => {
    const list = Array.isArray(raw) ? raw : [raw];
    return list.map((item) => String(item !== null && item !== void 0 ? item : "").trim()).filter(Boolean);
};
const routeOf = (req) => `${req.method} ${(req.originalUrl || "").split("?")[0]}`;
/**
 * The scope question for every target uuid. Returns null when all pass;
 * otherwise the express answer (403 in enforce mode) or, in report mode, null
 * after writing the log line. Throws on a lookup failure - the caller decides
 * what a failure means under the mode.
 */
function checkScope(req, res, auth, key, mode, targets) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a, _b, _c, _d, _e, _f;
        for (const targetUuid of targets) {
            if (targetUuid === String(auth.uuid).trim())
                continue;
            /* The key and the body travel with the question: a group admin is
               refused identity verbs (delete, role, restore, suspend, reactivate,
               an edit carrying identity fields) whoever the target is. */
            const { decision, context } = yield AdminScopeService_1.default.decide(auth, targetUuid, { key, body: req.body });
            if (decision.ok)
                continue;
            const outcome = (0, permissionTree_1.applyMode)(decision, mode, key);
            if (!outcome.pass)
                return res.status(outcome.status).json(outcome.body);
            console.warn("permissionGuard: report mode, would have refused", JSON.stringify({
                user: auth.uuid,
                company: auth.company_uuid,
                role: context.callerRole,
                key,
                reason: "scope",
                scope_reason: decision.reason,
                scope_level: context.effective_scope.level,
                scope_source: context.scope_source,
                scope_mode: mode,
                stored_level: (_b = (_a = context.stored_scope) === null || _a === void 0 ? void 0 : _a.level) !== null && _b !== void 0 ? _b : null,
                target: targetUuid,
                target_site: (_d = (_c = context.target) === null || _c === void 0 ? void 0 : _c.site_uuid) !== null && _d !== void 0 ? _d : null,
                target_groups: (_f = (_e = context.target) === null || _e === void 0 ? void 0 : _e.group_uuids) !== null && _f !== void 0 ? _f : [],
                route: routeOf(req),
            }));
        }
        return null;
    });
}
const RequirePermission = (key, options = {}) => {
    return (req, res, next) => __awaiter(void 0, void 0, void 0, function* () {
        const auth = req.auth;
        if (!(auth === null || auth === void 0 ? void 0 : auth.uuid) || !(auth === null || auth === void 0 ? void 0 : auth.company_uuid)) {
            return res.status(401).json({ success: false, message: "Un-authenticate or deleted User" });
        }
        if (options.when && !options.when(req))
            return next();
        const mode = options.mode || mcmPermissionModeStrict(process.env.PERMISSION_ENFORCE);
        const rawTarget = options.target ? options.target(req) : undefined;
        const targets = targetUuids(rawTarget);
        /* "Self" is a single-person route acting on the caller. A bulk route
           whose list happens to hold only the caller is not a self-edit. */
        const isSelf = !Array.isArray(rawTarget) && targets.length === 1 && targets[0] === String(auth.uuid).trim();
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
                    route: routeOf(req),
                }));
            }
            /* The tree said yes (or report mode let it through). Now: is the
               target inside the caller's scope? The owner and self never are
               looked up (AdminScopeService.decide answers those without a query). */
            if (targets.length && !options.skipScope) {
                const refused = yield checkScope(req, res, auth, key, options.mode || (0, exports.scopeMode)(mode), targets);
                if (refused)
                    return refused;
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
/**
 * The scope question alone, for routes that act on a person but have no
 * tree key (restore, suspend, reactivate - see ../../backend-patches/permissions/README.md
 * for why those got no key). `key` is only a label for the log and the 403.
 */
const RequireInScope = (key, target) => {
    return (req, res, next) => __awaiter(void 0, void 0, void 0, function* () {
        const auth = req.auth;
        if (!(auth === null || auth === void 0 ? void 0 : auth.uuid) || !(auth === null || auth === void 0 ? void 0 : auth.company_uuid)) {
            return res.status(401).json({ success: false, message: "Un-authenticate or deleted User" });
        }
        const mode = (0, exports.scopeMode)(mcmPermissionModeStrict(process.env.PERMISSION_ENFORCE));
        const targets = targetUuids(target(req));
        if (!targets.length)
            return next();
        try {
            const refused = yield checkScope(req, res, auth, key, mode, targets);
            if (refused)
                return refused;
            return next();
        }
        catch (error) {
            console.error("permissionGuard: scope check failed:", (error === null || error === void 0 ? void 0 : error.message) || error);
            if (mode === "enforce") {
                return res.status(403).json({
                    success: false,
                    message: "Your admin scope could not be checked, so this was not allowed. Please try again.",
                    permission: key,
                });
            }
            return next();
        }
    });
};
exports.RequireInScope = RequireInScope;
exports.default = exports.RequirePermission;
