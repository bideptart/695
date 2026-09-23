"use strict";
/* Route-level "may this person do `key`?" for the agent-workday keys.
 *
 *   callQueueRoute.post("/agent/duty", auth,
 *       RequireWorkdayPermission("duty.own", { target: (req) => req.body?.user_uuid, othersKey: "duty.others" }),
 *       catchErrors(callQueue.setAgentDuty));
 *
 * Runs after `auth` (it needs req.auth). It is the gateway's half of one
 * decision written in constants/workdayPermissions.ts; campaign-api makes the
 * same decision again from the role it is forwarded, so the two cannot
 * drift, and only this half can read what the other cannot:
 *
 *   1. The caller's RESOLVED system role (PermissionTreeService ->
 *      RoleResolverService): a custom role reads as its parent, and the
 *      free-text users.role string is never compared on its own.
 *   2. The company's role tree, for an explicit `agent_workday.action.*`
 *      box on a custom role. A box decides; a missing key falls back to the
 *      role's built-in column (unlike PermissionGuard, where a missing key
 *      is a refusal - these keys were never seeded into any tree, so that
 *      rule would lock everybody out on day one).
 *   3. The company lock (section duty_policy, lock_own_status): duty.own is
 *      refused for an AGENT while it is on, with the sentence the chip shows.
 *
 * On success the resolved system role is written back to req.auth.role, so
 * the forwarder's X-User-role header carries ADMIN / MANAGER / SUB-ADMIN /
 * AGENT to campaign-api rather than a custom role's name or a uuid; that is
 * what lets campaign-api's built-in column agree with this decision. The
 * tree can therefore NARROW what campaign-api allows, never widen it: a box
 * ticked beyond the parent's column passes here and is still refused there.
 *
 * ALWAYS ENFORCED. PermissionGuard has a report mode because its trees were
 * never checked against real traffic; here every role has a built-in answer,
 * so there is nothing to observe first. If the tree lookup itself fails
 * (database away) the decision falls back to the role string on req.auth
 * with no tree - the same answer campaign-api would give - and is logged;
 * the lock read already fails open inside CompanyPolicyService. */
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
exports.RequireWorkdayPermission = void 0;
const PermissionTreeService_1 = __importDefault(require("../services/PermissionTreeService"));
const CompanyPolicyService_1 = __importDefault(require("../services/CompanyPolicyService"));
const permissionTree_1 = require("../helpers/permissionTree");
const workdayPermissions_1 = require("../constants/workdayPermissions");
const routeOf = (req) => `${req.method} ${(req.originalUrl || "").split("?")[0]}`;
const RequireWorkdayPermission = (key, options = {}) => {
    if (!(0, workdayPermissions_1.isWorkdayKey)(key)) {
        /* A typo in a route file must fail at start-up, not at request time. */
        throw new Error(`RequireWorkdayPermission: "${key}" is not an agent-workday permission key`);
    }
    if (options.othersKey && !(0, workdayPermissions_1.isWorkdayKey)(options.othersKey)) {
        throw new Error(`RequireWorkdayPermission: "${options.othersKey}" is not an agent-workday permission key`);
    }
    return (req, res, next) => __awaiter(void 0, void 0, void 0, function* () {
        var _a, _b;
        const auth = req.auth;
        if (!(auth === null || auth === void 0 ? void 0 : auth.uuid) || !(auth === null || auth === void 0 ? void 0 : auth.company_uuid)) {
            return res.status(401).json({ success: false, message: "Un-authenticate or deleted User" });
        }
        const self = String(auth.uuid).trim();
        const target = options.target ? String((_a = options.target(req)) !== null && _a !== void 0 ? _a : "").trim() : "";
        const isSelf = !target || target === self;
        const asked = !isSelf && options.othersKey ? options.othersKey : key;
        let role = auth.role;
        let box;
        let systemRole = null;
        try {
            const context = yield PermissionTreeService_1.default.contextForCaller(auth);
            systemRole = context.systemRole;
            if (!systemRole && context.customRoleUuid) {
                /* A custom role on the row that resolved to nothing (deleted,
                   another company's, parentless): the narrowest column, and
                   AGENT is what is forwarded - never the free-text string,
                   which on such a row is the custom role's old name. */
                systemRole = "AGENT";
            }
            role = (_b = systemRole) !== null && _b !== void 0 ? _b : auth.role;
            box = (0, permissionTree_1.readPermission)(context.chosen.tree, (0, workdayPermissions_1.workdayTreePath)(asked));
        }
        catch (error) {
            console.error("workdayPermission: tree lookup failed, deciding on the role string alone:", JSON.stringify({ user: auth.uuid, company: auth.company_uuid, key: asked, route: routeOf(req) }), (error === null || error === void 0 ? void 0 : error.message) || error);
        }
        let lockOwnStatus = false;
        if (asked === "duty.own") {
            const policy = yield CompanyPolicyService_1.default.readPolicy(auth);
            lockOwnStatus = policy.source !== "none" && (0, workdayPermissions_1.readDutyLock)(policy.settings);
        }
        const decision = (0, workdayPermissions_1.resolveWorkdayPermission)({ role, key: asked, tree: box, lockOwnStatus });
        if (decision.ok === false) {
            return res.status(403).json({ success: false, message: decision.message, permission: asked });
        }
        /* Forward the resolved key, not the free-text column, to campaign-api. */
        if (systemRole)
            auth.role = systemRole;
        return next();
    });
};
exports.RequireWorkdayPermission = RequireWorkdayPermission;
exports.default = exports.RequireWorkdayPermission;
