"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
var _a;
Object.defineProperty(exports, "__esModule", { value: true });
exports.DepartmentRepository = void 0;
const database_1 = __importDefault(require("../config/database"));
const HttpException_1 = require("../exceptions/HttpException");
const DepartmentModel_1 = require("../models/DepartmentModel");
const sequelize_1 = require("sequelize");
class DepartmentRepository {
}
exports.DepartmentRepository = DepartmentRepository;
_a = DepartmentRepository;
DepartmentRepository.list = async (tenantDbName, request, authUser) => {
    var _b, _c;
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        // Initialize the CallsHistory model
        const DepartmentModel = (0, DepartmentModel_1.Department)(sequelizeInstance);
        const { limit = 100, page = 1, sort, filter = [], search = null } = request;
        const offset = (page - 1) * limit;
        const andConditions = [];
        if ((authUser === null || authUser === void 0 ? void 0 : authUser.roles) !== 'ADMIN') {
            andConditions.push({
                [sequelize_1.Op.or]: [
                    { created_by: authUser.userUuid },
                    (0, sequelize_1.literal)(`JSON_CONTAINS(members, JSON_OBJECT('user_uuid', '${authUser.userUuid}'))`),
                    (0, sequelize_1.literal)(`JSON_EXTRACT(manager, '$.user_uuid') = '${authUser.userUuid}'`)
                ]
            });
        }
        if (filter.length) {
            filter.forEach(({ key, value }) => {
                if (key === 'name') {
                    andConditions.push({
                        [key]: { [sequelize_1.Op.like]: `%${value}%` }
                    });
                }
                else {
                    andConditions.push({
                        [key]: value
                    });
                }
            });
        }
        const searchText = typeof search === "string" ? search.trim() : "";
        if (searchText) {
            andConditions.push({
                [sequelize_1.Op.or]: [
                    { name: { [sequelize_1.Op.like]: `%${searchText}%` } },
                    { extension: { [sequelize_1.Op.like]: `%${searchText}%` } },
                ]
            });
        }
        const where = andConditions.length ? { [sequelize_1.Op.and]: andConditions } : {};
        const queryObject = { where, attributes: ['uuid', 'created_by', 'manager', 'members', 'forward_call_actions', 'name', 'description', 'extension', 'site', 'created_at'], limit, offset, order: [[(_b = sort === null || sort === void 0 ? void 0 : sort.key) !== null && _b !== void 0 ? _b : "created_at", (_c = sort === null || sort === void 0 ? void 0 : sort.desc) !== null && _c !== void 0 ? _c : "desc"]] };
        const { count, rows } = await DepartmentModel.findAndCountAll(queryObject);
        const totalPages = Math.ceil(count / limit);
        return {
            limit,
            currentPage: page,
            totalItems: count,
            totalPages,
            rows,
        };
    }
    catch (error) {
        console.error("Error fetching users:", error);
        throw new Error(`Failed to fetch info. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
DepartmentRepository.departmentInvolvement = async (tenantDbName, request, authUser) => {
    var _b, _c;
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        // Initialize the CallsHistory model
        const DepartmentModel = (0, DepartmentModel_1.Department)(sequelizeInstance);
        const { limit = 100, page = 1, sort, filter = [] } = request;
        const offset = (page - 1) * limit;
        let where = {};
        if ((authUser === null || authUser === void 0 ? void 0 : authUser.roles) !== 'ADMIN') {
            where = {
                created_by: authUser.userUuid
            };
        }
        if (filter.length) {
            filter.forEach(({ key, value }) => {
                if (key === 'name') {
                    where[key] = { [sequelize_1.Op.like]: `%${value}%` };
                }
                else {
                    where[key] = value;
                }
            });
        }
        const queryObject = { where, attributes: ['uuid', 'manager', 'name', 'description', 'extension', 'site'], limit, offset, order: [[(_b = sort === null || sort === void 0 ? void 0 : sort.key) !== null && _b !== void 0 ? _b : "created_at", (_c = sort === null || sort === void 0 ? void 0 : sort.desc) !== null && _c !== void 0 ? _c : "desc"]] };
        const { count, rows } = await DepartmentModel.findAndCountAll(queryObject);
        const totalPages = Math.ceil(count / limit);
        return {
            limit,
            currentPage: page,
            totalItems: count,
            totalPages,
            rows,
        };
    }
    catch (error) {
        console.error("Error fetching users:", error);
        throw new Error(`Failed to fetch info. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
DepartmentRepository.upsert = async (tenantDbName, request, authUser) => {
    var _b, _c, _d;
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        const DepartmentModel = (0, DepartmentModel_1.Department)(sequelizeInstance);
        const { uuid = null, name, members, manager, description, caller_id, extension, timeout, forward_call_actions, site } = request;
        const trimmedName = typeof name === "string" ? name.trim() : name;
        const extensionValue = extension === null || extension === undefined
            ? null
            : String(extension).trim() || null;
        if (!trimmedName) {
            throw new HttpException_1.HttpException(422, "Please provide department name!");
        }
        const nameWhere = { name: trimmedName };
        if (uuid) {
            nameWhere.uuid = { [sequelize_1.Op.ne]: uuid };
        }
        const nameExist = await DepartmentModel.findOne({
            where: nameWhere,
            attributes: ["uuid"],
        });
        if (nameExist) {
            throw new HttpException_1.HttpException(422, "Department name already exists. Please choose a different name.");
        }
        if (extensionValue) {
            const extensionWhere = { extension: extensionValue };
            if (uuid) {
                extensionWhere.uuid = { [sequelize_1.Op.ne]: uuid };
            }
            const extensionExist = await DepartmentModel.findOne({
                where: extensionWhere,
                attributes: ["uuid"],
            });
            if (extensionExist) {
                throw new HttpException_1.HttpException(422, "This extension is already in use. Please choose a different one.");
            }
        }
        let model = null;
        if (uuid) {
            await DepartmentModel.update({ name: trimmedName, members, manager, description, forward_call_actions, caller_id, extension: extensionValue, site }, { where: { uuid } });
            model = await DepartmentModel.findOne({
                where: {
                    uuid
                }
            });
        }
        else {
            model = await DepartmentModel.create({ name: trimmedName, members, manager, created_by: (_b = authUser === null || authUser === void 0 ? void 0 : authUser.userUuid) !== null && _b !== void 0 ? _b : "", description, forward_call_actions, caller_id, extension: extensionValue, site });
        }
        return model;
    }
    catch (error) {
        if (error.name === "SequelizeUniqueConstraintError") {
            // Handle Sequelize unique constraint errors
            const uniqueField = (_d = (_c = error.errors) === null || _c === void 0 ? void 0 : _c[0]) === null || _d === void 0 ? void 0 : _d.path; // Field causing the error
            const errorMessage = uniqueField
                ? `${uniqueField} must be unique.`
                : "A unique constraint error occurred.";
            throw new HttpException_1.HttpException(422, errorMessage);
        }
        if (error instanceof HttpException_1.HttpException) {
            throw error;
        }
        console.error("Error fetching users:", error);
        throw new HttpException_1.HttpException(422, `Failed to fetch info. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
DepartmentRepository.remove = async (tenantDbName, uuid) => {
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        // Initialize the CallsHistory model
        const handlingModel = (0, DepartmentModel_1.Department)(sequelizeInstance);
        let response = await handlingModel.destroy({
            where: { uuid },
        });
        return response;
    }
    catch (error) {
        console.error("Error fetching users:", error);
        throw new Error(`Failed to fetch info. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
DepartmentRepository.info = async (tenantDbName, uuid) => {
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        // Initialize the CallsHistory model
        const DepartmentModel = (0, DepartmentModel_1.Department)(sequelizeInstance);
        let response = await DepartmentModel.findOne({ where: { uuid } });
        return { response };
    }
    catch (error) {
        console.error("Error fetching users:", error);
        throw new Error(`Failed to fetch info. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
DepartmentRepository.roleBasedDepartment = async (tenantDbName, user) => {
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        // Initialize the CallsHistory model
        const DepartmentModel = (0, DepartmentModel_1.Department)(sequelizeInstance);
        let response;
        if ((user === null || user === void 0 ? void 0 : user.roles) === 'MANAGER') {
            response = await DepartmentModel.findAll({
                where: (0, sequelize_1.literal)(`JSON_EXTRACT(manager, '$.user_uuid') = '${user === null || user === void 0 ? void 0 : user.userUuid}'`),
                attributes: ['uuid', 'name', 'site', 'members']
            });
        }
        else if ((user === null || user === void 0 ? void 0 : user.roles) === 'ADMIN') {
            response = await DepartmentModel.findAll({
                attributes: ['uuid', 'name', 'site', 'members']
            });
        }
        else if (user === null || user === void 0 ? void 0 : user.userUuid) {
            /*MCM_OWN_GROUPS_V1 any other role read no groups at all, so a person's own group was missing from
              their own row. They get the groups they are a member of, with their own member entry only:
              no other member, manager or setting of the group leaves the server. */
            const own = String(user.userUuid);
            /* A group inside the person's own reach (a sub-admin's managed groups, a supervisor's groups: the
               same reach every report uses, helpers/reportScope.js) is sent with all its members - they are
               people this person may already see. Loaded lazily: without that helper only own entries go out. */
            let reach = [];
            try {
                const scope = await require("../helpers/reportScope").resolveReportScope(tenantDbName, user, {});
                if (scope && scope.level === "group")
                    reach = (scope.group_uuids || []).map(String);
            }
            catch (_b) {
                reach = [];
            }
            const rows = await DepartmentModel.findAll({
                where: (0, sequelize_1.literal)(`(JSON_SEARCH(members, 'one', ${sequelizeInstance.escape(own)}, NULL, '$[*].user_uuid') IS NOT NULL${reach.length ? ` OR uuid IN (${reach.map((g) => sequelizeInstance.escape(g)).join(", ")})` : ""})`),
                attributes: ['uuid', 'name', 'site', 'members']
            });
            response = rows.map((d) => {
                const members = Array.isArray(d.get('members')) ? d.get('members') : [];
                const all = reach.includes(String(d.get('uuid')));
                return { uuid: d.get('uuid'), name: d.get('name'), site: d.get('site'), members: all ? members : members.filter((m) => m && String(m.user_uuid) === own && m.is_deleted !== true) };
            });
        }
        return response;
    }
    catch (error) {
        console.error("Error fetching users:", error);
        throw new Error(`Failed to fetch info. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
DepartmentRepository.setDeleteMemberStatusGroup = async (tenantDbName, request, uuid) => {
    var _b, _c, _d;
    try {
        const { extension, logged_user_extension, logged_user_name } = request;
        if (!extension) {
            throw new HttpException_1.HttpException(422, `Please provide extension!`);
        }
        const extensionValue = String(extension);
        const newExtension = logged_user_extension ? String(logged_user_extension) : null;
        const newName = logged_user_name !== null && logged_user_name !== void 0 ? logged_user_name : null;
        const shouldUpdateValue = !!newExtension;
        const shouldUpdateName = !!newName;
        const sequelize = (0, database_1.default)(tenantDbName);
        /**
         * Fetch only relevant departments (FAST JSON SEARCH)
         */
        const departments = await sequelize.query(`
                SELECT uuid, members, manager, forward_call_actions
                FROM ring_groups
                WHERE 
                    JSON_SEARCH(members, 'one', :uuid, NULL, '$[*].user_uuid') IS NOT NULL
                    OR JSON_EXTRACT(manager, '$.user_uuid') = :uuid
                `, {
            replacements: { uuid },
            type: sequelize_1.QueryTypes.SELECT
        });
        /**
         * Safe JSON Parser
         */
        const safeParse = (data) => {
            if (!data)
                return null;
            if (typeof data === "object")
                return data;
            try {
                return JSON.parse(data);
            }
            catch (_b) {
                return null;
            }
        };
        const DepartmentModel = (0, DepartmentModel_1.Department)(sequelize);
        for (const dept of departments) {
            const updatePayload = {};
            let changed = false;
            /**
             * MEMBERS UPDATE
             */
            const members = Array.isArray(dept.members) ? dept.members : safeParse(dept.members) || [];
            const filteredMembers = members.filter((m) => m.user_uuid !== uuid);
            if (filteredMembers.length !== members.length) {
                updatePayload.members = filteredMembers.map((m) => (Object.assign(Object.assign({}, m), { is_deleted: false })));
                changed = true;
            }
            /**
             * MANAGER UPDATE
             */
            const manager = safeParse(dept.manager);
            if ((manager === null || manager === void 0 ? void 0 : manager.user_uuid) === uuid) {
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
                const failover = (_b = actions === null || actions === void 0 ? void 0 : actions.call_handling) === null || _b === void 0 ? void 0 : _b.failover;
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
                const holidays = (_c = actions === null || actions === void 0 ? void 0 : actions.operational_hours) === null || _c === void 0 ? void 0 : _c.holidays;
                if (Array.isArray(holidays)) {
                    for (const h of holidays) {
                        if (String(h === null || h === void 0 ? void 0 : h.value) === extensionValue) {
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
                const closed = (_d = actions === null || actions === void 0 ? void 0 : actions.operational_hours) === null || _d === void 0 ? void 0 : _d.closed_hour_action;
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
                await DepartmentModel.update(updatePayload, { where: { uuid: dept.uuid } });
            }
        }
        return true;
    }
    catch (error) {
        console.error("Error updating departments:", error);
        throw new Error(`Failed to update department info. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
DepartmentRepository.profileUpdateCall = async (tenantDbName, requestData) => {
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        // Initialize the CallsHistory model
        const DepartmentModel = (0, DepartmentModel_1.Department)(sequelizeInstance);
        const departments = await DepartmentModel.findAll({
            where: (0, sequelize_1.literal)(`JSON_CONTAINS(members, '{"user_uuid": "${requestData === null || requestData === void 0 ? void 0 : requestData.user_uuid}"}')`),
            attributes: ['uuid', 'name', 'site', 'members', 'manager']
        });
        let updatedMembers = [];
        for (let department of departments) {
            let managerObj = department === null || department === void 0 ? void 0 : department.manager;
            // let managerObj = JSON.parse(department?.manager);
            if (managerObj) {
                if ((managerObj === null || managerObj === void 0 ? void 0 : managerObj.user_uuid) === (requestData === null || requestData === void 0 ? void 0 : requestData.user_uuid)) {
                    managerObj.label = `${requestData === null || requestData === void 0 ? void 0 : requestData.first_name} ${requestData === null || requestData === void 0 ? void 0 : requestData.last_name}`;
                    managerObj.role = requestData === null || requestData === void 0 ? void 0 : requestData.role;
                    await DepartmentModel.update({
                        manager: managerObj
                    }, {
                        where: { uuid: department === null || department === void 0 ? void 0 : department.uuid }
                    });
                }
            }
            let departmentMembers = department.members;
            // let departmentMembers: any = JSON.parse(department.members);
            if (departmentMembers.length > 0) {
                for (let departmentMember of departmentMembers) {
                    if ((departmentMember === null || departmentMember === void 0 ? void 0 : departmentMember.user_uuid) === (requestData === null || requestData === void 0 ? void 0 : requestData.user_uuid)) {
                        if ((requestData === null || requestData === void 0 ? void 0 : requestData.first_name) || (requestData === null || requestData === void 0 ? void 0 : requestData.last_name)) {
                            departmentMember.label = `${requestData === null || requestData === void 0 ? void 0 : requestData.first_name} ${requestData === null || requestData === void 0 ? void 0 : requestData.last_name}`;
                            departmentMember.role = requestData === null || requestData === void 0 ? void 0 : requestData.role;
                        }
                    }
                }
            }
            if (departmentMembers.length > 0) {
                await DepartmentModel.update({
                    members: departmentMembers
                }, {
                    where: { uuid: department.uuid }
                });
            }
        }
        return true;
    }
    catch (error) {
        console.error("Error fetching users:", error);
        throw new Error(`Failed to fetch info. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
//# sourceMappingURL=DepartmentRepository.js.map