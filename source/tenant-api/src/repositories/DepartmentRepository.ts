import getSequelizeInstance from "@/config/database";
import { HttpException } from "@/exceptions/HttpException";
import { User } from "@/globalRequest";
import { Department } from "@/models/DepartmentModel";
import { literal, Op, QueryTypes } from "sequelize";

export class DepartmentRepository {

    static list = async (tenantDbName, request, authUser): Promise<any> => {
        try {
            const sequelizeInstance = getSequelizeInstance(tenantDbName);
            // Initialize the CallsHistory model
            const DepartmentModel = Department(sequelizeInstance);

            const { limit = 100, page = 1, sort, filter = [], search = null } = request;

            const offset = (page - 1) * limit;
            const andConditions: any[] = [];

            if (authUser?.roles !== 'ADMIN') {
                andConditions.push({
                    [Op.or]: [
                        { created_by: authUser.userUuid },
                        literal(`JSON_CONTAINS(members, JSON_OBJECT('user_uuid', '${authUser.userUuid}'))`),
                        literal(`JSON_EXTRACT(manager, '$.user_uuid') = '${authUser.userUuid}'`)
                    ]
                });
            }

            if (filter.length) {
                filter.forEach(({ key, value }: { key: string, value: string }): void => {
                    if (key === 'name') {
                        andConditions.push({
                            [key]: { [Op.like]: `%${value}%` }
                        });
                    } else {
                        andConditions.push({
                            [key]: value
                        });
                    }
                });
            }

            const searchText = typeof search === "string" ? search.trim() : "";
            if (searchText) {
                andConditions.push({
                    [Op.or]: [
                        { name: { [Op.like]: `%${searchText}%` } },
                        { extension: { [Op.like]: `%${searchText}%` } },
                    ]
                });
            }

            const where: any = andConditions.length ? { [Op.and]: andConditions } : {};

            const queryObject: any = { where, attributes: ['uuid', 'created_by', 'manager', 'members', 'forward_call_actions', 'name', 'description', 'extension', 'site', 'created_at'], limit, offset, order: [[sort?.key ?? "created_at", sort?.desc ?? "desc"]] };

            const { count, rows } = await DepartmentModel.findAndCountAll(queryObject);
            const totalPages = Math.ceil(count / limit);

            return {
                limit,
                currentPage: page,
                totalItems: count,
                totalPages,
                rows,
            };
        } catch (error) {
            console.error("Error fetching users:", error);
            throw new Error(`Failed to fetch info. ${error?.message}`);
        }
    }

    static departmentInvolvement = async (tenantDbName, request, authUser): Promise<any> => {
        try {
            const sequelizeInstance = getSequelizeInstance(tenantDbName);
            // Initialize the CallsHistory model
            const DepartmentModel = Department(sequelizeInstance);

            const { limit = 100, page = 1, sort, filter = [] } = request;

            const offset = (page - 1) * limit;
            let where: any = {}
            if (authUser?.roles !== 'ADMIN') {
                where = {
                    created_by: authUser.userUuid
                };

            }

            if (filter.length) {
                filter.forEach(({ key, value }: { key: string, value: string }): void => {
                    if (key === 'name') {
                        where[key] = { [Op.like]: `%${value}%` }
                    } else {
                        where[key] = value
                    }
                })
            }

            const queryObject: any = { where, attributes: ['uuid', 'manager', 'name', 'description', 'extension', 'site'], limit, offset, order: [[sort?.key ?? "created_at", sort?.desc ?? "desc"]] };

            const { count, rows } = await DepartmentModel.findAndCountAll(queryObject);
            const totalPages = Math.ceil(count / limit);

            return {
                limit,
                currentPage: page,
                totalItems: count,
                totalPages,
                rows,
            };
        } catch (error) {
            console.error("Error fetching users:", error);
            throw new Error(`Failed to fetch info. ${error?.message}`);
        }
    }

    static upsert = async (tenantDbName, request, authUser): Promise<any> => {
        try {
            const sequelizeInstance = getSequelizeInstance(tenantDbName);
            const DepartmentModel = Department(sequelizeInstance);

            const { uuid = null, name, members, manager, description, caller_id, extension, timeout, forward_call_actions, site } = request;
            const trimmedName = typeof name === "string" ? name.trim() : name;
            const extensionValue = extension === null || extension === undefined
                ? null
                : String(extension).trim() || null;

            if (!trimmedName) {
                throw new HttpException(422, "Please provide department name!");
            }

            const nameWhere: any = { name: trimmedName };

            if (uuid) {
                nameWhere.uuid = { [Op.ne]: uuid };
            }

            const nameExist = await DepartmentModel.findOne({
                where: nameWhere,
                attributes: ["uuid"],
            });

            if (nameExist) {
                throw new HttpException(422, "Department name already exists. Please choose a different name.");
            }

            if (extensionValue) {
                const extensionWhere: any = { extension: extensionValue };

                if (uuid) {
                    extensionWhere.uuid = { [Op.ne]: uuid };
                }

                const extensionExist = await DepartmentModel.findOne({
                    where: extensionWhere,
                    attributes: ["uuid"],
                });

                if (extensionExist) {
                    throw new HttpException(422, "This extension is already in use. Please choose a different one.");
                }
            }

            let model = null;
            if (uuid) {
                await DepartmentModel.update({ name: trimmedName, members, manager, description, forward_call_actions, caller_id, extension: extensionValue, site }, { where: { uuid } });
                model = await DepartmentModel.findOne({
                    where: {
                        uuid
                    }
                })
            } else {
                model = await DepartmentModel.create({ name: trimmedName, members, manager, created_by: authUser?.userUuid ?? "", description, forward_call_actions, caller_id, extension: extensionValue, site });
            }
            return model;
        } catch (error) {
            if (error.name === "SequelizeUniqueConstraintError") {
                // Handle Sequelize unique constraint errors
                const uniqueField = error.errors?.[0]?.path; // Field causing the error
                const errorMessage = uniqueField
                    ? `${uniqueField} must be unique.`
                    : "A unique constraint error occurred.";
                throw new HttpException(422, errorMessage);
            }
            if (error instanceof HttpException) {
                throw error;
            }
            console.error("Error fetching users:", error);
            throw new HttpException(422, `Failed to fetch info. ${error?.message}`);
        }
    }

    static remove = async (tenantDbName, uuid): Promise<any> => {
        try {
            const sequelizeInstance = getSequelizeInstance(tenantDbName);
            // Initialize the CallsHistory model
            const handlingModel = Department(sequelizeInstance);

            let response = await handlingModel.destroy({
                where: { uuid },
            });
            return response;
        } catch (error) {
            console.error("Error fetching users:", error);
            throw new Error(`Failed to fetch info. ${error?.message}`);
        }
    }

    static info = async (tenantDbName, uuid): Promise<any> => {
        try {
            const sequelizeInstance = getSequelizeInstance(tenantDbName);
            // Initialize the CallsHistory model
            const DepartmentModel = Department(sequelizeInstance);

            let response = await DepartmentModel.findOne({ where: { uuid } });
            return { response };
        } catch (error) {
            console.error("Error fetching users:", error);
            throw new Error(`Failed to fetch info. ${error?.message}`);
        }
    }

    static roleBasedDepartment = async (tenantDbName, user: User): Promise<any> => {
        try {
            const sequelizeInstance = getSequelizeInstance(tenantDbName);
            // Initialize the CallsHistory model
            const DepartmentModel = Department(sequelizeInstance);
            let response: any;
            if (user?.roles === 'MANAGER') {
                response = await DepartmentModel.findAll({
                    where: literal(`JSON_EXTRACT(manager, '$.user_uuid') = '${user?.userUuid}'`),
                    attributes: ['uuid', 'name', 'site', 'members']
                });
            } else if (user?.roles === 'ADMIN') {
                response = await DepartmentModel.findAll({
                    attributes: ['uuid', 'name', 'site', 'members']
                });

            } else if (user?.userUuid) {
                /*MCM_OWN_GROUPS_V1 any other role read no groups at all, so a person's own group was missing from
                  their own row. They get the groups they are a member of, with their own member entry only:
                  no other member, manager or setting of the group leaves the server. */
                const own = String(user.userUuid);
                /* A group inside the person's own reach (a sub-admin's managed groups, a supervisor's groups: the
                   same reach every report uses, helpers/reportScope.js) is sent with all its members - they are
                   people this person may already see. Loaded lazily: without that helper only own entries go out. */
                let reach: string[] = [];
                try {
                    const scope = await require("../helpers/reportScope").resolveReportScope(tenantDbName, user, {});
                    if (scope && scope.level === "group") reach = (scope.group_uuids || []).map(String);
                } catch {
                    reach = [];
                }
                const rows: any[] = await DepartmentModel.findAll({
                    where: literal(`(JSON_SEARCH(members, 'one', ${sequelizeInstance.escape(own)}, NULL, '$[*].user_uuid') IS NOT NULL${reach.length ? ` OR uuid IN (${reach.map((g) => sequelizeInstance.escape(g)).join(", ")})` : ""})`),
                    attributes: ['uuid', 'name', 'site', 'members']
                });
                response = rows.map((d: any) => {
                    const members = Array.isArray(d.get('members')) ? d.get('members') : [];
                    const all = reach.includes(String(d.get('uuid')));
                    return { uuid: d.get('uuid'), name: d.get('name'), site: d.get('site'), members: all ? members : members.filter((m: any) => m && String(m.user_uuid) === own && m.is_deleted !== true) };
                });
            }
            return response;
        } catch (error) {
            console.error("Error fetching users:", error);
            throw new Error(`Failed to fetch info. ${error?.message}`);
        }
    }

    static setDeleteMemberStatusGroup = async (tenantDbName: string, request: any, uuid: string): Promise<boolean> => {
        try {
            const { extension, logged_user_extension, logged_user_name } = request;
            if (!extension) {
                throw new HttpException(422, `Please provide extension!`);
            }

            const extensionValue = String(extension);
            const newExtension = logged_user_extension ? String(logged_user_extension) : null;
            const newName = logged_user_name ?? null;
            const shouldUpdateValue = !!newExtension;
            const shouldUpdateName = !!newName;
            const sequelize = getSequelizeInstance(tenantDbName);

            /**
             * Fetch only relevant departments (FAST JSON SEARCH)
             */
            const departments: any[] = await sequelize.query(
                `
                SELECT uuid, members, manager, forward_call_actions
                FROM ring_groups
                WHERE 
                    JSON_SEARCH(members, 'one', :uuid, NULL, '$[*].user_uuid') IS NOT NULL
                    OR JSON_EXTRACT(manager, '$.user_uuid') = :uuid
                `,
                {
                    replacements: { uuid },
                    type: QueryTypes.SELECT
                }
            );

            /**
             * Safe JSON Parser
             */
            const safeParse = (data: any) => {
                if (!data) return null;
                if (typeof data === "object") return data;

                try {
                    return JSON.parse(data);
                } catch {
                    return null;
                }
            };

            const DepartmentModel = Department(sequelize);

            for (const dept of departments) {
                const updatePayload: any = {};
                let changed = false;

                /**
                 * MEMBERS UPDATE
                 */
                const members = Array.isArray(dept.members) ? dept.members : safeParse(dept.members) || [];
                const filteredMembers = members.filter((m: any) => m.user_uuid !== uuid);

                if (filteredMembers.length !== members.length) {
                    updatePayload.members = filteredMembers.map((m: any) => ({
                        ...m,
                        is_deleted: false
                    }));
                    changed = true;
                }

                /**
                 * MANAGER UPDATE
                 */
                const manager = safeParse(dept.manager);
                if (manager?.user_uuid === uuid) {
                    updatePayload.manager = null;
                    changed = true;
                }

                /**
                 * FORWARD CALL ACTIONS UPDATE
                 */
                let actions = safeParse(dept.forward_call_actions);
                let actionsChanged = false;

                if (actions) {
                    /**
                     * FAILOVER
                     */
                    const failover = actions?.call_handling?.failover;
                    if (failover && String(failover.value) === extensionValue) {
                        if (shouldUpdateValue && failover.value !== newExtension) {
                            failover.value = newExtension;
                            actionsChanged = true;
                        }
                        if (shouldUpdateName) {
                            if (failover.name !== newName) {
                                failover.name = newName;
                                actionsChanged = true;
                            }
                            if (failover.label !== newName) {
                                failover.label = newName;
                                actionsChanged = true;
                            }
                        }
                    }

                    /**
                     * HOLIDAYS
                     */
                    const holidays = actions?.operational_hours?.holidays;
                    if (Array.isArray(holidays)) {
                        for (const h of holidays) {
                            if (String(h?.value) === extensionValue) {
                                if (shouldUpdateValue) {
                                    h.value = newExtension;
                                    actionsChanged = true;
                                }
                                if (shouldUpdateName) {
                                    h.name = newName;
                                    actionsChanged = true;
                                }
                            }
                        }
                    }

                    /**
                     * CLOSED HOUR ACTION
                     */
                    const closed = actions?.operational_hours?.closed_hour_action;
                    if (closed && String(closed.value) === extensionValue) {
                        if (shouldUpdateValue) {
                            closed.value = newExtension;
                            actionsChanged = true;
                        }
                        if (shouldUpdateName) {
                            closed.value_label = newName;
                            actionsChanged = true;
                        }
                    }
                }

                if (actionsChanged) {
                    updatePayload.forward_call_actions = actions;
                    changed = true;
                }

                /**
                 * UPDATE ONLY IF SOMETHING CHANGED
                 */
                if (changed) {
                    await DepartmentModel.update(
                        updatePayload,
                        { where: { uuid: dept.uuid } }
                    );
                }
            }

            return true;
        } catch (error: any) {
            console.error("Error updating departments:", error);
            throw new Error(`Failed to update department info. ${error?.message}`);
        }
    };

    static profileUpdateCall = async (tenantDbName, requestData: any): Promise<any> => {
        try {
            const sequelizeInstance = getSequelizeInstance(tenantDbName);
            // Initialize the CallsHistory model
            const DepartmentModel = Department(sequelizeInstance);

            const departments: any = await DepartmentModel.findAll({
                where: literal(`JSON_CONTAINS(members, '{"user_uuid": "${requestData?.user_uuid}"}')`),
                attributes: ['uuid', 'name', 'site', 'members', 'manager']
            });

            let updatedMembers: any = [];

            for (let department of departments) {
                let managerObj = department?.manager;
                // let managerObj = JSON.parse(department?.manager);

                if (managerObj) {
                    if (managerObj?.user_uuid === requestData?.user_uuid) {
                        managerObj.label = `${requestData?.first_name} ${requestData?.last_name}`;
                        managerObj.role = requestData?.role;

                        await DepartmentModel.update(
                            {
                                manager: managerObj
                            },
                            {
                                where: { uuid: department?.uuid }
                            }
                        )
                    }
                }

                let departmentMembers: any = department.members;
                // let departmentMembers: any = JSON.parse(department.members);

                if (departmentMembers.length > 0) {
                    for (let departmentMember of departmentMembers) {
                        if (departmentMember?.user_uuid === requestData?.user_uuid) {
                            if (requestData?.first_name || requestData?.last_name) {
                                departmentMember.label = `${requestData?.first_name} ${requestData?.last_name}`
                                departmentMember.role = requestData?.role
                            }
                        }
                    }
                }

                if (departmentMembers.length > 0) {
                    await DepartmentModel.update(
                        {
                            members: departmentMembers
                        },
                        {
                            where: { uuid: department.uuid }
                        }
                    )
                }
            }
            return true;
        } catch (error) {
            console.error("Error fetching users:", error);
            throw new Error(`Failed to fetch info. ${error?.message}`);
        }
    }
}
