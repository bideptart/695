"use strict";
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
const BaseController_1 = __importDefault(require("../BaseController"));
const Role_1 = __importDefault(require("../../models/Role"));
const sequelize_1 = require("sequelize");
const RoleValidator_1 = __importDefault(require("../../validators/RoleValidator"));
const globalResponse_1 = __importDefault(require("../../responses/globalResponse"));
const paginate_1 = require("../../utils/paginate");
const CustomRole_1 = __importDefault(require("../../models/CustomRole"));
const User_1 = __importDefault(require("../../models/User"));
const RoleFeature_1 = __importDefault(require("../../models/RoleFeature"));
const RoleResolverService_1 = __importDefault(require("../../services/RoleResolverService"));
const roleGuard_1 = require("../../helpers/roleGuard");
class RolesController extends BaseController_1.default {
    // public async getRoleList(req: IRequest, res: Response): Promise<object> {
    //     const model = await Role.findAll({
    //         attributes: {
    //             exclude: ["id"]
    //         }
    //     });
    //     return super.sendSuccess(res, "Success", model)
    // }
    info(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { company_uuid } = req.auth;
            const { uuid } = req.params;
            const model = yield Role_1.default.findAll({
                where: {
                    uuid, company_uuid
                },
                attributes: {
                    exclude: ["id"]
                }
            });
            return _super.sendSuccess.call(this, res, "Success", model);
        });
    }
    list(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { company_uuid } = req.auth;
            const { type } = req.params;
            const { search = null, page = 1, limit = 25, filter = [] } = req.body;
            const offset = (page - 1) * limit;
            let where = {};
            if (!type) {
                where = {
                    name: {
                        [sequelize_1.Op.ne]: "ADMIN"
                    }
                };
            }
            if (Array.isArray(filter) && filter.length) {
                filter.forEach(_value => {
                    const { key, value } = _value;
                    where[key] = { [sequelize_1.Op.like]: `${value}%` };
                });
            }
            if (search) {
                where['name'] = { [sequelize_1.Op.like]: `${search}%` };
            }
            ;
            const model = yield Role_1.default.findAndCountAll({
                where: Object.assign({ [sequelize_1.Op.or]: [
                        {
                            company_uuid: "PREDEFINED"
                        },
                        {
                            company_uuid
                        }
                    ] }, where),
                attributes: {
                    exclude: ["id"]
                },
                order: [["created_at", "DESC"]],
                offset,
                limit
            });
            return _super.sendSuccess.call(this, res, "Success", yield (0, paginate_1.paginate)(req, model, { limit, page }));
        });
    }
    predefined(_, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const model = yield Role_1.default.findAll({
                where: {
                    company_uuid: "PREDEFINED"
                },
                attributes: {
                    exclude: ["id"]
                }
            });
            return _super.sendSuccess.call(this, res, "Success", model);
        });
    }
    upsert(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { error, value } = RoleValidator_1.default.validate(req.body);
            const { company_uuid } = req.auth;
            const { uuid = null } = req.params;
            if (error) {
                return _super.sendError.call(this, res, error.details[0].message, 422);
            }
            let model;
            const { name, display = true, description, permission } = value; //timezone, time_format, language, greeting_language, regional_format, business_hour_type, business_hour_value
            if (uuid) {
                /* Scoped to the caller's own company.
                 *
                 * Without company_uuid here, any signed-in user could rewrite any
                 * role by id - and the roles table holds only the PREDEFINED
                 * platform roles that every customer shares, so one request would
                 * have changed permissions for the whole platform.
                 *
                 * No tenant's company_uuid is the string "PREDEFINED", so this
                 * makes those rows unreachable from a tenant request while leaving
                 * a company free to manage roles it created itself, which is what
                 * the create branch below stamps with company_uuid. */
                model = yield Role_1.default.update({ name, description, permission }, { where: { uuid, company_uuid }, returning: true });
            }
            else {
                model = yield Role_1.default.create({ name, display, description, permission, company_uuid });
            }
            return _super.sendSuccess.call(this, res, uuid ? globalResponse_1.default.UPDATE : globalResponse_1.default.INSERT, model, 201);
        });
    }
    remove(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid } = req.params;
            const { company_uuid } = req.auth;
            /* Deleting by id alone let any signed-in user permanently remove a
               PREDEFINED platform role - one that every customer depends on - with
               a single request. Scoped to the caller's company, those rows are
               unreachable. */
            const deleted = yield Role_1.default.destroy({ where: { uuid, company_uuid } });
            /* It used to report success whether or not a row existed, so a refused
               delete looked identical to a completed one. */
            if (!deleted) {
                return _super.sendError.call(this, res, "That role was not found, or does not belong to your company.", 404);
            }
            return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS);
        });
    }
    upsertCustomRole(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const { company_uuid } = req.auth;
            const { uuid, name, role_uuid, permission, description } = req.body;
            /* You may not edit the role you are signed in as.
             *
             * Without this, anybody signed in could rewrite their own role's
             * permissions and grant themselves anything - which makes the whole
             * permission system decorative.
             *
             * The check is on which role the caller HOLDS, not on their role name.
             * That distinction is load-bearing: roughly half the user records here
             * carry a raw uuid in the name column, so a name-based check would fail
             * to match for those people and lock real administrators out of
             * managing roles at all.
             *
             * Both ids are considered because a caller may hold a custom role, a
             * predefined one, or have both columns populated. Missing either would
             * leave a way round it. */
            const callerOwnRoleUuids = [(_a = req.auth) === null || _a === void 0 ? void 0 : _a.custom_role_uuid, (_b = req.auth) === null || _b === void 0 ? void 0 : _b.role_uuid]
                .map((value) => String(value || "").trim())
                .filter(Boolean);
            if (uuid && callerOwnRoleUuids.includes(String(uuid).trim())) {
                return res.status(403).send({
                    success: false,
                    error: {
                        message: "You cannot change the permissions of the role you are signed in as. Ask another administrator to make this change.",
                    },
                });
            }
            /* A custom role's NAME used to be copied into users.role, so a role
               named ADMIN made its holders the account owner. The name is display
               only now, but a custom role called ADMIN or AGENT would still confuse
               every screen that shows both, so the four built-in names are reserved. */
            if (name && (0, roleGuard_1.normaliseSystemRole)(name)) {
                return _super.sendError.call(this, res, `"${name}" is the name of a built-in role. Choose a different name.`, null, 422);
            }
            /* The parent must be one of the four built-in roles: it is what the
               holder becomes on the server (users.role), so it cannot be free text
               or a company-created row. */
            if (role_uuid) {
                const parentKey = yield RoleResolverService_1.default.systemRoleFromRoleUuid(role_uuid);
                if (!parentKey) {
                    return _super.sendError.call(this, res, "role_uuid must be one of the built-in roles (ADMIN, MANAGER, SUB-ADMIN, AGENT).", null, 422);
                }
            }
            const requestObj = {};
            if (name)
                requestObj.name = name;
            if (role_uuid)
                requestObj.role_uuid = role_uuid;
            if (permission)
                requestObj.permission = permission;
            if (description)
                requestObj.description = description;
            let result;
            if (uuid) {
                /* Scoped, so one company cannot edit another company's role. */
                result = yield CustomRole_1.default.update(requestObj, { where: { uuid, company_uuid } });
            }
            else {
                if (company_uuid)
                    requestObj.company_uuid = company_uuid;
                result = yield CustomRole_1.default.create(requestObj);
            }
            if (result) {
                return _super.sendSuccess.call(this, res, `Custom role ${uuid ? 'updated' : 'added'} successfully`);
            }
        });
    }
    removeCustomRole(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid } = req.params;
            const { company_uuid } = req.auth;
            /* Scoped, so one company cannot delete another company's role. */
            const removed = yield CustomRole_1.default.destroy({ where: { uuid, company_uuid } });
            if (!removed) {
                return _super.sendError.call(this, res, "That role was not found, or does not belong to your company.", 404);
            }
            return _super.sendSuccess.call(this, res, "Custom role removed successfully");
        });
    }
    getCustomRoles(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const { company_uuid } = req.auth;
                let { limit = 25, page = '1', search = null, sort_col = "id", sort_dir = "DESC" } = req.body;
                limit = parseInt(limit !== null && limit !== void 0 ? limit : "25") || 25;
                const offset = (parseInt(page !== null && page !== void 0 ? page : "1") - 1) * limit;
                const queryOptions = {
                    where: { company_uuid: company_uuid },
                    limit,
                    offset,
                    order: sort_col ? [[sort_col, sort_dir]] : [],
                    attributes: {
                        exclude: ['id'], // Exclude company_uuid from the result
                    },
                };
                const response = yield CustomRole_1.default.findAndCountAll(queryOptions);
                return _super.sendSuccess.call(this, res, 'Custom role retrieved successfully', yield (0, paginate_1.paginate)(req, response, { limit, page: parseInt(page) }), 200);
            }
            catch (error) {
                return _super.sendError.call(this, res, error.message || "Custom role retrieving error");
            }
        });
    }
    getRoleList(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const { plan_uuid, company_uuid } = req.auth;
                let { limit = 25, page = '1', search = null, sort_col = "id", sort_dir = "DESC", type, admin_display = false } = req.body;
                limit = parseInt(limit !== null && limit !== void 0 ? limit : "25") || 25;
                const pageNum = parseInt(page !== null && page !== void 0 ? page : "1") || 1;
                const offset = (pageNum - 1) * limit;
                let mappedCustomRole = [];
                let mappedRoleFeature = [];
                const [systemRoleUserCounts, customRoleUserCounts] = yield Promise.all([
                    User_1.default.findAll({
                        where: {
                            company_uuid,
                            [sequelize_1.Op.and]: [
                                {
                                    role_uuid: {
                                        [sequelize_1.Op.not]: null,
                                    },
                                },
                                {
                                    [sequelize_1.Op.or]: [
                                        { custom_role_uuid: null },
                                        { custom_role_uuid: "" },
                                    ],
                                },
                            ],
                        },
                        attributes: [
                            "role_uuid",
                            [(0, sequelize_1.fn)("COUNT", (0, sequelize_1.col)("uuid")), "user_count"],
                        ],
                        group: ["role_uuid"],
                        raw: true,
                    }),
                    User_1.default.findAll({
                        where: {
                            company_uuid,
                            [sequelize_1.Op.and]: [
                                {
                                    custom_role_uuid: {
                                        [sequelize_1.Op.not]: null,
                                    },
                                },
                                {
                                    custom_role_uuid: {
                                        [sequelize_1.Op.ne]: "",
                                    },
                                },
                            ],
                        },
                        attributes: [
                            "custom_role_uuid",
                            [(0, sequelize_1.fn)("COUNT", (0, sequelize_1.col)("uuid")), "user_count"],
                        ],
                        group: ["custom_role_uuid"],
                        raw: true,
                    }),
                ]);
                const systemRoleUserCountMap = new Map(systemRoleUserCounts.map((record) => [
                    record.role_uuid,
                    Number(record.user_count) || 0,
                ]));
                const customRoleUserCountMap = new Map(customRoleUserCounts.map((record) => [
                    record.custom_role_uuid,
                    Number(record.user_count) || 0,
                ]));
                let roleRelation = [{
                        model: Role_1.default,
                        as: "role",
                        attributes: ["name", "company_uuid"],
                        required: true
                    }];
                if (admin_display === false) {
                    roleRelation[0].where = { display: true };
                }
                if (!type || type === 'system') {
                    const roleFeatures = yield RoleFeature_1.default.findAll({
                        where: plan_uuid ? { plan_uuid } : {},
                        include: roleRelation,
                        attributes: {
                            exclude: ["id"],
                        },
                        order: sort_col ? [[sort_col, sort_dir]] : [],
                    });
                    mappedRoleFeature = roleFeatures.map((record) => ({
                        uuid: record.uuid,
                        role_uuid: record.role_uuid,
                        plan_uuid: record.plan_uuid,
                        permission: record.permission,
                        description: record.description,
                        name: record.role.name,
                        company_uuid: record.role.company_uuid,
                        user_count: systemRoleUserCountMap.get(record.role_uuid) || 0,
                        type: "system",
                    }));
                }
                if (!type || type === 'custom') {
                    const customRoles = yield CustomRole_1.default.findAll({
                        where: { company_uuid },
                        attributes: {
                            exclude: ["id", "created_at", "updated_at", "createdAt", "updatedAt"],
                        },
                    });
                    mappedCustomRole = customRoles.map((record) => ({
                        uuid: record.uuid,
                        role_uuid: record.role_uuid,
                        plan_uuid: record.plan_uuid,
                        permission: record.permission,
                        description: record.description,
                        name: record.name,
                        company_uuid: record.company_uuid,
                        user_count: customRoleUserCountMap.get(record.uuid) || 0,
                        type: "custom",
                    }));
                }
                const combined = [...mappedRoleFeature, ...mappedCustomRole];
                if (sort_col) {
                    combined.sort((a, b) => {
                        const dir = sort_dir === "DESC" ? -1 : 1;
                        return a[sort_col] > b[sort_col] ? dir : -dir;
                    });
                }
                const paginatedData = combined.slice(offset, offset + limit);
                return _super.sendSuccess.call(this, res, "Roles retrieved successfully", {
                    total: combined.length,
                    limit,
                    page: pageNum,
                    rows: paginatedData,
                }, 200);
            }
            catch (error) {
                return _super.sendError.call(this, res, error.message || "Roles retrieving error");
            }
        });
    }
    checkUserPermission(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            try {
                const { plan_uuid } = req.auth;
                const { user_uuid } = req.body;
                const user = yield User_1.default.findOne({
                    where: { uuid: user_uuid },
                    attributes: ['first_name', 'last_name', 'role_uuid'],
                    include: [
                        {
                            model: Role_1.default,
                            as: 'role_data',
                            required: false,
                            attributes: ["name", "description"],
                            include: [
                                {
                                    model: RoleFeature_1.default,
                                    as: "plan_role_feature",
                                    required: false,
                                    where: {
                                        plan_uuid: plan_uuid
                                    },
                                    attributes: ["permission"]
                                }
                            ]
                        },
                        {
                            model: CustomRole_1.default,
                            as: 'custom_role_data',
                            required: false,
                            attributes: ["name", "permission", "description"]
                        }
                    ],
                    raw: true
                });
                if (!user) {
                    return _super.sendError.call(this, res, 'User not found');
                }
                let permission = ((_a = user["custom_role_data.permission"]) !== null && _a !== void 0 ? _a : user["role_data.plan_role_feature.permission"]);
                if (!permission) {
                    return _super.sendError.call(this, res, 'Permission not assigned to this user');
                }
                return _super.sendSuccess.call(this, res, "Roles permission retrieved successfully", permission, 200);
            }
            catch (error) {
                console.error('checkUserPermission error:', error);
                return _super.sendError.call(this, res, error.message || "Error while retrieving permissions");
            }
        });
    }
}
exports.default = RolesController;
