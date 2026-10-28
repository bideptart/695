"use strict";
/* Find the permission tree that applies to the signed-in person.
 *
 * The reading and the decision live in helpers/permissionTree.ts (pure). This
 * file does the lookups, in the order that file documents:
 *
 *   custom role  -> custom_roles.permission (this company's row)
 *   system role  -> role_features (company's plan + role)
 *                -> roles.permission (the PREDEFINED row)
 *                -> users.permission (carried on req.auth)
 *                -> role_features for the platform's default plan
 *
 * Which role the person holds comes from RoleResolverService, so the same
 * resolution the People rules use (custom_role_uuid -> parent, role_uuid, a
 * uuid in users.role, a bare key in users.role) is used here too. The free-text
 * role string is never compared on its own.
 *
 * CACHE. Trees are cached per company for 30 seconds. A role edit therefore
 * takes up to half a minute to reach the server's decision, which is shorter
 * than the time the website takes to notice (it re-reads /api/user/info on the
 * next page load). Keyed by the thing that was looked up, so two people on the
 * same custom role share one lookup.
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
exports.TREE_CACHE_MS = void 0;
const CustomRole_1 = __importDefault(require("../models/CustomRole"));
const Role_1 = __importDefault(require("../models/Role"));
const RoleFeature_1 = __importDefault(require("../models/RoleFeature"));
const Plan_1 = __importDefault(require("../models/Plan"));
const RoleResolverService_1 = __importDefault(require("../services/RoleResolverService"));
const permissionTree_1 = require("../helpers/permissionTree");
exports.TREE_CACHE_MS = 30 * 1000;
const cache = new Map();
const companyCache = (company_uuid) => {
    let entries = cache.get(company_uuid);
    if (!entries) {
        entries = new Map();
        cache.set(company_uuid, entries);
    }
    return entries;
};
function cached(company_uuid_1, key_1, load_1) {
    return __awaiter(this, arguments, void 0, function* (company_uuid, key, load, now = Date.now()) {
        const entries = companyCache(company_uuid);
        const hit = entries.get(key);
        if (hit && now - hit.at < exports.TREE_CACHE_MS)
            return hit.value;
        const value = yield load();
        entries.set(key, { at: now, value });
        return value;
    });
}
class PermissionTreeService {
    /** Forget every cached tree, or only one company's. */
    static clearCache(company_uuid) {
        /*MCM_LICENSING_SEAT_FEATURES_V1 seat plans are forgotten with the trees */
        if (require("../helpers/licensing/seatPlan").mode() !== "off") {
            require("../helpers/licensing/seatPlan").clearCache(company_uuid);
        }
        if (company_uuid)
            cache.delete(company_uuid);
        else
            cache.clear();
    }
    /** custom_roles.permission for a role of this company, or null. */
    static customRoleTree(custom_role_uuid, company_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            return cached(company_uuid, `custom:${custom_role_uuid}`, () => __awaiter(this, void 0, void 0, function* () {
                var _a;
                const row = yield CustomRole_1.default.findOne({
                    where: { uuid: custom_role_uuid, company_uuid },
                    attributes: ["uuid", "permission"],
                    raw: true,
                });
                return (_a = row === null || row === void 0 ? void 0 : row.permission) !== null && _a !== void 0 ? _a : null;
            }));
        });
    }
    /** role_features.permission for (plan, role), or null. */
    static planRoleTree(plan_uuid, role_uuid, company_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            return cached(company_uuid, `plan:${plan_uuid}:${role_uuid}`, () => __awaiter(this, void 0, void 0, function* () {
                var _a;
                const row = yield RoleFeature_1.default.findOne({
                    where: { plan_uuid, role_uuid },
                    attributes: ["uuid", "permission"],
                    raw: true,
                });
                return (_a = row === null || row === void 0 ? void 0 : row.permission) !== null && _a !== void 0 ? _a : null;
            }));
        });
    }
    /** roles.permission on the role row itself, or null. */
    static roleRowTree(role_uuid, company_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            return cached(company_uuid, `role:${role_uuid}`, () => __awaiter(this, void 0, void 0, function* () {
                var _a;
                const row = yield Role_1.default.findOne({
                    where: { uuid: role_uuid },
                    attributes: ["uuid", "permission"],
                    raw: true,
                });
                return (_a = row === null || row === void 0 ? void 0 : row.permission) !== null && _a !== void 0 ? _a : null;
            }));
        });
    }
    /**
     * The platform's default tree for a system role: the role_features row
     * PlansController seeds for the default plan. Null when there is none.
     */
    static defaultPlanRoleTree(role_uuid, company_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            return cached(company_uuid, `default:${role_uuid}`, () => __awaiter(this, void 0, void 0, function* () {
                var _a;
                const plan = yield Plan_1.default.findOne({
                    where: { is_default: 1, status: "A" },
                    attributes: ["uuid"],
                    order: [["created_at", "DESC"]],
                    raw: true,
                });
                if (!(plan === null || plan === void 0 ? void 0 : plan.uuid))
                    return null;
                const row = yield RoleFeature_1.default.findOne({
                    where: { plan_uuid: plan.uuid, role_uuid },
                    attributes: ["uuid", "permission"],
                    raw: true,
                });
                return (_a = row === null || row === void 0 ? void 0 : row.permission) !== null && _a !== void 0 ? _a : null;
            }));
        });
    }
    /** Resolve the caller and pick the tree that applies to them. */
    static contextForCaller(auth) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            const identity = yield RoleResolverService_1.default.resolveCaller(auth);
            const company_uuid = String((_a = auth.company_uuid) !== null && _a !== void 0 ? _a : "");
            const customRoleUuid = identity.customRoleUuid ? String(identity.customRoleUuid) : null;
            /* The PREDEFINED row for the resolved key is the id role_features and
               roles.permission are keyed on; identity.roleUuid may be empty when the
               person was resolved through a custom role's parent. */
            let roleUuid = identity.roleUuid ? String(identity.roleUuid) : null;
            if (identity.systemRole) {
                const { byKey } = yield RoleResolverService_1.default.systemRoles();
                roleUuid = (_c = (_b = byKey.get(identity.systemRole)) === null || _b === void 0 ? void 0 : _b.uuid) !== null && _c !== void 0 ? _c : roleUuid;
            }
            /* The owner needs no tree; do not spend four queries finding one. */
            if (identity.systemRole === "ADMIN") {
                return { systemRole: "ADMIN", roleUuid, customRoleUuid, chosen: { source: "none", tree: null } };
            }
            const candidates = [];
            if (customRoleUuid) {
                candidates.push({ source: "custom_role", tree: yield this.customRoleTree(customRoleUuid, company_uuid) });
            }
            if (roleUuid) {
                const plan_uuid = String((_d = auth.plan_uuid) !== null && _d !== void 0 ? _d : "").trim();
                /*MCM_LICENSING_SEAT_FEATURES_V1 the seat plan's role tree first; the company
                  plan's stays next, so a seat plan without a tree for this role falls back. */
                const seatPlanUuid = String(auth.seat_plan_uuid || "").trim();
                if (seatPlanUuid && seatPlanUuid !== plan_uuid) {
                    candidates.push({ source: "plan_role_feature", tree: yield this.planRoleTree(seatPlanUuid, roleUuid, company_uuid) });
                }
                if (plan_uuid) {
                    candidates.push({ source: "plan_role_feature", tree: yield this.planRoleTree(plan_uuid, roleUuid, company_uuid) });
                }
                candidates.push({ source: "system_role", tree: yield this.roleRowTree(roleUuid, company_uuid) });
            }
            candidates.push({ source: "user", tree: (_e = auth.permission) !== null && _e !== void 0 ? _e : null });
            if (roleUuid) {
                candidates.push({ source: "default_plan", tree: yield this.defaultPlanRoleTree(roleUuid, company_uuid) });
            }
            /*MCM_LICENSING_SEAT_FEATURES_V1 custom role clamped to the seat plan (on); report logging. */
            let chosen = (0, permissionTree_1.selectTree)(candidates);
            if (require("../helpers/licensing/seatPlan").mode() !== "off") {
                chosen = yield require("../helpers/licensing/seatPlan").adjustChosen(this, auth, { systemRole: identity.systemRole, roleUuid, customRoleUuid, company_uuid, chosen });
            }
            return { systemRole: identity.systemRole, roleUuid, customRoleUuid, chosen };
        });
    }
    /** The whole question in one call: may this caller do `key`? */
    static decide(auth_1, key_1) {
        return __awaiter(this, arguments, void 0, function* (auth, key, options = {}) {
            const context = yield this.contextForCaller(auth);
            const decision = (0, permissionTree_1.evaluatePermission)({
                systemRole: context.systemRole,
                tree: context.chosen.tree,
                key,
                isSelf: options.isSelf,
                selfKey: options.selfKey,
            });
            return { decision, context };
        });
    }
}
exports.default = PermissionTreeService;
