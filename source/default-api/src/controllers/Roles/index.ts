import { Response } from "express";
import BaseController from "../BaseController";
import { IAuth, IRequest } from "@/interfaces/IRequest";
import Role from "@/models/Role";
import { Op, fn, col } from "sequelize";
import roleValidator from "@/validators/RoleValidator";
import { IRoleCreationAttributes } from "@/interfaces/IRole";
import API_RESPONSE from "@/responses/globalResponse";
import { IRequestBody } from "@/interfaces/IRequestBody";
import { paginate } from "@/utils/paginate";
import CustomRole from "@/models/CustomRole";
import { IQuery } from "@/interfaces/IQuery";
import User from "@/models/User";
import RoleFeature from "@/models/RoleFeature";
import RoleResolverService from "@/services/RoleResolverService";
import PermissionTreeService from "@/services/PermissionTreeService";
import Company from "@/models/Company";
import { normaliseSystemRole } from "@/helpers/roleGuard";
import {
    ChosenTree,
    clampTreeToPlan,
    peelPlanFeatures,
    selectTree,
    TreeCandidate,
} from "@/helpers/permissionTree";

interface UpsertRequest {
    name: string;
    description: string;
    uuid?: string;
    permission: string;
}
export default class RolesController extends BaseController {
    constructor() {
        super();
        /* Routers hand these methods to Express unbound, so anything reaching
           `this` throws at request time. Bind once here. */
        const proto = Object.getPrototypeOf(this);
        for (const name of Object.getOwnPropertyNames(proto)) {
            if (name === "constructor") continue;
            const fn = (this as any)[name];
            if (typeof fn === "function") (this as any)[name] = fn.bind(this);
        }
    }

    // public async getRoleList(req: IRequest, res: Response): Promise<object> {
    //     const model = await Role.findAll({
    //         attributes: {
    //             exclude: ["id"]
    //         }
    //     });
    //     return super.sendSuccess(res, "Success", model)
    // }

    public async info(req: IRequest, res: Response): Promise<object> {
        const { company_uuid } = req.auth as IAuth;
        const { uuid } = req.params;
        const model = await Role.findAll({
            where: {
                uuid, company_uuid
            },
            attributes: {
                exclude: ["id"]
            }
        });
        return super.sendSuccess(res, "Success", model)
    }

    public async list(req: IRequest, res: Response): Promise<object> {

        const { company_uuid } = req.auth as IAuth;
        const { type } = req.params;
        const { search = null, page = 1, limit = 25, filter = [] } = req.body as IRequestBody;

        const offset = (page - 1) * limit;
        let where: any = {};
        if (!type) {
            where = {
                name: {
                    [Op.ne]: "ADMIN"
                }
            };
        }

        if (Array.isArray(filter) && filter.length) {
            filter.forEach(_value => {
                const { key, value } = _value;
                where[key] = { [Op.like]: `${value}%` }
            });
        }

        if (search) {
            where['name'] = { [Op.like]: `${search}%` };
        };

        const model = await Role.findAndCountAll({
            where: {
                [Op.or]: [
                    {
                        company_uuid: "PREDEFINED"
                    },
                    {
                        company_uuid
                    }
                ],
                ...where
            },
            attributes: {
                exclude: ["id"]
            },
            order: [["created_at", "DESC"]],
            offset,
            limit
        });

        return super.sendSuccess(res, "Success", await paginate(req, model, { limit, page }))
    }

    public async predefined(_: any, res: Response): Promise<object> {
        const model = await Role.findAll({
            where: {
                company_uuid: "PREDEFINED"
            },
            attributes: {
                exclude: ["id"]
            }
        });
        return super.sendSuccess(res, "Success", model)
    }

    public async upsert(req: IRequest, res: Response): Promise<object> {
        const { error, value } = roleValidator.validate(req.body);
        const { company_uuid } = req.auth as IAuth;
        const { uuid = null } = req.params as { uuid?: string | null };

        if (error) {
            return super.sendError(res, error.details[0].message, 422);
        }

        let model;

        const { name, display = true, description, permission } = value as IRoleCreationAttributes; //timezone, time_format, language, greeting_language, regional_format, business_hour_type, business_hour_value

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
            model = await Role.update(
                { name, description, permission },
                { where: { uuid, company_uuid }, returning: true }
            )
        } else {
            model = await Role.create({ name, display, description, permission, company_uuid });
        }

        return super.sendSuccess(res, uuid ? API_RESPONSE.UPDATE : API_RESPONSE.INSERT, model, 201);
    }

    public async remove(req: IRequest, res: Response): Promise<object> {
        const { uuid } = req.params;
        const { company_uuid } = req.auth as IAuth;

        /* Deleting by id alone let any signed-in user permanently remove a
           PREDEFINED platform role - one that every customer depends on - with
           a single request. Scoped to the caller's company, those rows are
           unreachable. */
        const deleted = await Role.destroy({ where: { uuid, company_uuid } });

        /* It used to report success whether or not a row existed, so a refused
           delete looked identical to a completed one. */
        if (!deleted) {
            return super.sendError(res, "That role was not found, or does not belong to your company.", 404);
        }

        return super.sendSuccess(res, API_RESPONSE.SUCCESS);
    }

    public async upsertCustomRole(req: IRequest, res: Response): Promise<object | undefined> {
        const { company_uuid } = req.auth as IAuth;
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
        const callerOwnRoleUuids = [req.auth?.custom_role_uuid, req.auth?.role_uuid]
            .map((value) => String(value || "").trim())
            .filter(Boolean);

        if (uuid && callerOwnRoleUuids.includes(String(uuid).trim())) {
            return res.status(403).send({
                success: false,
                error: {
                    message:
                        "You cannot change the permissions of the role you are signed in as. Ask another administrator to make this change.",
                },
            });
        }

        /* A custom role's NAME used to be copied into users.role, so a role
           named ADMIN made its holders the account owner. The name is display
           only now, but a custom role called ADMIN or AGENT would still confuse
           every screen that shows both, so the five built-in names are reserved. */
        if (name && normaliseSystemRole(name)) {
            return super.sendError(res, `"${name}" is the name of a built-in role. Choose a different name.`, null, 422);
        }

        /* The parent must be one of the five built-in roles: it is what the
           holder becomes on the server (users.role), so it cannot be free text
           or a company-created row. */
        if (role_uuid) {
            const parentKey = await RoleResolverService.systemRoleFromRoleUuid(role_uuid);
            if (!parentKey) {
                return super.sendError(res, "role_uuid must be one of the built-in roles (ADMIN, MANAGER, SUB-ADMIN, AGENT, SUPERVISOR).", null, 422);
            }
        }

        const requestObj: any = {};

        if (name) requestObj.name = name;
        if (role_uuid) requestObj.role_uuid = role_uuid;
        if (description) requestObj.description = description;

        /* A role can never grant more than the company's plan includes.
         *
         * The tree is clamped against the plan's own tree before it is stored
         * (helpers/permissionTree.ts, clampTreeToPlan, says why there). The
         * ceiling comes from the same place the guard reads the built-in
         * roles from, so a custom role and its parent are measured with one
         * ruler. What was left out is returned so the screen can say "N
         * permissions are not on your plan and were left out". */
        let dropped_permissions: string[] = [];
        let plan_tree_source: string | null = null;
        if (permission) {
            const ceiling = await RolesController.planCeilingForCompany(req.auth as IAuth);
            plan_tree_source = ceiling.source;
            if (ceiling.source === "none") {
                /* Fail closed, as the guard does: with no plan tree anywhere
                   nothing can be shown to be included, so nothing is granted.
                   The dropped list tells the screen exactly what happened. */
                console.warn(
                    `[roles] no plan tree found for company ${company_uuid}; custom role saved with every permission off`,
                );
            }
            const clamped = clampTreeToPlan(peelPlanFeatures(permission), ceiling.tree ?? {});
            dropped_permissions = clamped.dropped;
            requestObj.permission = { plan_features: clamped.tree };
        }

        let result;
        if (uuid) {
            /* Scoped, so one company cannot edit another company's role. */
            result = await CustomRole.update(requestObj, { where: { uuid, company_uuid } });
        } else {
            if (company_uuid) requestObj.company_uuid = company_uuid;
            result = await CustomRole.create(requestObj);
        }

        if (result) {
            return super.sendSuccess(res, `Custom role ${uuid ? 'updated' : 'added'} successfully`, {
                dropped_permissions,
                dropped_count: dropped_permissions.length,
                plan_tree_source,
            });
        }
    }

    /**
     * The plan's whole tree for this company - the most any role here may
     * hold. In order:
     *   role_features for (company's plan, ADMIN)   what the guard reads for
     *                                               built-in roles; the ADMIN
     *                                               row is seeded with the
     *                                               complete plan features
     *   companies.plan_features                     the company's own copy,
     *                                               what the website shows the
     *                                               account owner
     *   role_features for (default plan, ADMIN)     a plan that never got its
     *                                               rows seeded
     *   roles.permission on the PREDEFINED ADMIN row
     * `none` when nothing holds a tree. Lookups are the 30-second cached ones
     * PermissionTreeService already keeps per company.
     */
    private static async planCeilingForCompany(auth: IAuth): Promise<ChosenTree> {
        const company_uuid = String(auth?.company_uuid ?? "").trim();
        const plan_uuid = String(auth?.plan_uuid ?? "").trim();
        const { byKey } = await RoleResolverService.systemRoles();
        const adminUuid = byKey.get("ADMIN")?.uuid ?? null;

        const candidates: TreeCandidate[] = [];
        if (adminUuid && plan_uuid) {
            candidates.push({
                source: "plan_role_feature",
                tree: await PermissionTreeService.planRoleTree(plan_uuid, adminUuid, company_uuid),
            });
        }
        if (company_uuid) {
            const company: any = await Company.findOne({
                where: { uuid: company_uuid },
                attributes: ["plan_features"],
                raw: true,
            });
            candidates.push({ source: "company_plan_features", tree: company?.plan_features ?? null });
        }
        if (adminUuid) {
            candidates.push({ source: "default_plan", tree: await PermissionTreeService.defaultPlanRoleTree(adminUuid, company_uuid) });
            candidates.push({ source: "system_role", tree: await PermissionTreeService.roleRowTree(adminUuid, company_uuid) });
        }
        return selectTree(candidates);
    }

    public async removeCustomRole(req: IRequest, res: Response): Promise<object> {
        const { uuid } = req.params;
        const { company_uuid } = req.auth as IAuth;
        /* Scoped, so one company cannot delete another company's role. */
        const removed = await CustomRole.destroy({ where: { uuid, company_uuid } });
        if (!removed) {
            return super.sendError(res, "That role was not found, or does not belong to your company.", 404);
        }
        return super.sendSuccess(res, "Custom role removed successfully");
    }

    public async getCustomRoles(req: IRequest, res: Response): Promise<object | Array<Object>> {
        try {

            const { company_uuid } = req.auth as IAuth;

            let { limit = 25, page = '1', search = null, sort_col = "id", sort_dir = "DESC" }: any = req.body;
            limit = parseInt(limit ?? "25") || 25;
            const offset = (parseInt(page ?? "1") - 1) * limit;

            const queryOptions = {
                where: { company_uuid: company_uuid },
                limit,
                offset,
                order: sort_col ? [[sort_col, sort_dir]] : [],
                attributes: {
                    exclude: ['id'], // Exclude company_uuid from the result
                },
            } as IQuery;
            const response: any = await CustomRole.findAndCountAll(queryOptions);

            return super.sendSuccess(res, 'Custom role retrieved successfully', await paginate(req, response, { limit, page: parseInt(page) }), 200);
        } catch (error: any) {
            return super.sendError(res, error.message || "Custom role retrieving error");
        }
    }

    public async getRoleList(req: IRequest, res: Response): Promise<object> {
        try {
            const { plan_uuid, company_uuid } = req.auth as IAuth;
            let {
                limit = 25,
                page = '1',
                search = null,
                sort_col = "id",
                sort_dir = "DESC",
                type,
                admin_display = false
            }: any = req.body;

            limit = parseInt(limit ?? "25") || 25;
            const pageNum = parseInt(page ?? "1") || 1;
            const offset = (pageNum - 1) * limit;
            let mappedCustomRole: any = [];
            let mappedRoleFeature: any = [];
            const [systemRoleUserCounts, customRoleUserCounts] = await Promise.all([
                User.findAll({
                    where: {
                        company_uuid,
                        [Op.and]: [
                            {
                                role_uuid: {
                                    [Op.not]: null,
                                },
                            },
                            {
                                [Op.or]: [
                                    { custom_role_uuid: null },
                                    { custom_role_uuid: "" },
                                ],
                            },
                        ],
                    } as any,
                    attributes: [
                        "role_uuid",
                        [fn("COUNT", col("uuid")), "user_count"],
                    ],
                    group: ["role_uuid"],
                    raw: true,
                }),
                User.findAll({
                    where: {
                        company_uuid,
                        [Op.and]: [
                            {
                                custom_role_uuid: {
                                    [Op.not]: null,
                                },
                            },
                            {
                                custom_role_uuid: {
                                    [Op.ne]: "",
                                },
                            },
                        ],
                    } as any,
                    attributes: [
                        "custom_role_uuid",
                        [fn("COUNT", col("uuid")), "user_count"],
                    ],
                    group: ["custom_role_uuid"],
                    raw: true,
                }),
            ]);
            const systemRoleUserCountMap = new Map(
                systemRoleUserCounts.map((record: any) => [
                    record.role_uuid,
                    Number(record.user_count) || 0,
                ]),
            );
            const customRoleUserCountMap = new Map(
                customRoleUserCounts.map((record: any) => [
                    record.custom_role_uuid,
                    Number(record.user_count) || 0,
                ]),
            );

            let roleRelation: any = [{
                model: Role,
                as: "role",
                attributes: ["name", "company_uuid"],
                required: true
            }];

            if (admin_display === false) {
                roleRelation[0].where = { display: true };
            }

            if (!type || type === 'system') {
                const roleFeatures: any = await RoleFeature.findAll({
                    where: plan_uuid ? { plan_uuid } : {},
                    include: roleRelation,
                    attributes: {
                        exclude: ["id"],
                    },
                    order: sort_col ? [[sort_col, sort_dir]] : [],
                });

                mappedRoleFeature = roleFeatures.map((record: any) => ({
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
                const customRoles = await CustomRole.findAll({
                    where: { company_uuid },
                    attributes: {
                        exclude: ["id", "created_at", "updated_at", "createdAt", "updatedAt"],
                    },
                });

                mappedCustomRole = customRoles.map((record: any) => ({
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
                combined.sort((a: any, b: any) => {
                    const dir = sort_dir === "DESC" ? -1 : 1;
                    return a[sort_col] > b[sort_col] ? dir : -dir;
                });
            }
            const paginatedData = combined.slice(offset, offset + limit);

            return super.sendSuccess(
                res,
                "Roles retrieved successfully",
                {
                    total: combined.length,
                    limit,
                    page: pageNum,
                    rows: paginatedData,
                },
                200,
            );
        } catch (error: any) {
            return super.sendError(res, error.message || "Roles retrieving error");
        }
    }

    public async checkUserPermission(req: IRequest, res: Response): Promise<Response> {
        try {
            const { plan_uuid } = req.auth as IAuth;
            const { user_uuid } = req.body;

            const user: any = await User.findOne({
                where: { uuid: user_uuid },
                attributes: ['first_name', 'last_name', 'role_uuid'],
                include: [
                    {
                        model: Role,
                        as: 'role_data',
                        required: false,
                        attributes: ["name", "description"],
                        include: [
                            {
                                model: RoleFeature,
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
                        model: CustomRole,
                        as: 'custom_role_data',
                        required: false,
                        attributes: ["name", "permission", "description"]
                    }
                ],
                raw: true
            });

            if (!user) {
                return super.sendError(res, 'User not found');
            }

            let permission = (user["custom_role_data.permission"] ?? user["role_data.plan_role_feature.permission"]);


            if (!permission) {
                return super.sendError(res, 'Permission not assigned to this user');
            }

            return super.sendSuccess(
                res,
                "Roles permission retrieved successfully",
                permission,
                200
            );

        } catch (error: any) {
            console.error('checkUserPermission error:', error);
            return super.sendError(res, error.message || "Error while retrieving permissions");
        }
    }

}
