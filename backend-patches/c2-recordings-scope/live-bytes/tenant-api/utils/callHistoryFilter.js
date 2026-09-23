"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ownCallsOnly = exports.resolveCallLogScope = exports.filterCallHistory = exports.filterCallHistoryByRole = void 0;
exports.filterDate = filterDate;
const sequelize_1 = require("sequelize");
const filterCallHistoryByRole = (query, authUser, uuid = true, req) => {
    const memberExtension = authUser.extension;
    const roleId = authUser === null || authUser === void 0 ? void 0 : authUser.roles;
    query.where = query.where || {};
    // Role ADMIN or AGENT
    if (roleId === "AGENT") {
        query.where.accountcode = authUser.parent_uuid;
        query.where[sequelize_1.Op.or] = [
            (0, sequelize_1.literal)(`FIND_IN_SET(${memberExtension}, members)`),
            {
                extension: memberExtension
            },
            {
                destination_number: memberExtension
            },
            {
                forward_value: memberExtension
            },
        ];
    }
    // UUID count logic
    if (uuid) {
        query.attributes = query.attributes || [];
        query.attributes.push([(0, sequelize_1.fn)("COUNT", (0, sequelize_1.col)("sipcall_id")), "count"]);
        query.group = ["sipcall_id"];
    }
    return query;
};
exports.filterCallHistoryByRole = filterCallHistoryByRole;
const filterCallHistory = (filters, type) => {
    const where = {};
    if (filters && filters.length > 0) {
        const numberFilter = ['begin_with', 'is_equal', 'is_not_equal'];
        const numberFields = ['name', 'did_number'];
        filters.forEach((filter) => {
            const { key: field, value: fieldValueRaw } = filter;
            let fieldValue = fieldValueRaw;
            if (numberFields.includes(field)) {
                if (!fieldValue.includes('+') && numberFilter.includes(field)) {
                    fieldValue = '+' + fieldValue.replace(/\s+/g, "");
                }
                else {
                    // fieldValue = fieldValue.replace(/\s+/g, "");
                }
            }
            switch (field) {
                // case 'member':
                //   where[Sequelize.fn('FIND_IN_SET', fieldValue, Sequelize.col('members'))] = {
                //     [Op.gt]: 0,
                //   };
                //   break;
                case 'name':
                    if (!isNaN(Number(fieldValue))) {
                        where[sequelize_1.Op.or] = [{
                                caller_id_number: {
                                    [sequelize_1.Op.like]: `%${fieldValue}%`
                                }
                            },
                            {
                                destination_number: {
                                    [sequelize_1.Op.like]: `%${fieldValue}%`
                                }
                            },
                        ];
                    }
                    else {
                        where.contact_name = fieldValue;
                    }
                    break;
                case 'did_number':
                    where[sequelize_1.Op.or] = [{
                            caller_id_number: fieldValue
                        },
                        {
                            caller_destination: fieldValue
                        },
                        {
                            destination_number: fieldValue
                        },
                    ];
                    break;
                case 'status':
                    where.status = fieldValue;
                    break;
                case 'department':
                    where.forward_type = 'DEPARTMENT';
                    where.forward_value = fieldValue;
                    break;
                case 'by_voicemail':
                    where.forward_type = 'VOICEMAIL';
                    break;
                case 'by_voicemail_department':
                    where.forward_type = 'VOICEMAILGROUP';
                    break;
                // case 'extension':
                //   if (type === 'Outbound') {
                //     where.extension = { [Op.in]: fieldValue };
                //   } else {
                //     where[Op.or] = [
                //       ...fieldValue.map((value: string) => ({
                //         [Sequelize.fn('FIND_IN_SET', value, Sequelize.col('members'))]: { [Op.gt]: 0 },
                //       })),
                //       { extension: { [Op.in]: fieldValue } },
                //       { forward_value: { [Op.in]: fieldValue } },
                //       { destination_number: { [Op.in]: fieldValue } },
                //     ];
                //   }
                //   break;
                case 'ivr':
                    where.forward_type = 'IVR';
                    where.forward_value = fieldValue;
                    break;
                // case 'direction':
                //   where.direction = fieldValue;
                //   break;
                // case 'date': {
                //   const { dateType, from, to } = fieldValue;
                //   const dateField = 'start_stamp';
                //   Object.assign(where, filterDate(dateType, from, to, dateField));
                //   break;
                // }
                case 'duration':
                    const duration = fieldValue.split('-').map((d) => Math.ceil(Number(d) * 60));
                    if (duration.length >= 2) {
                        where.billsec = {
                            [sequelize_1.Op.between]: duration
                        };
                    }
                    else {
                        where.billsec = {
                            [sequelize_1.Op.gte]: duration[0]
                        };
                    }
                    break;
                case 'contact_uuid':
                    where.contact_uuid = fieldValue;
                    break;
                default:
                    break;
            }
        });
    }
    return where;
};
exports.filterCallHistory = filterCallHistory;
function filterDate(dateType, from, to, dateField) {
    const whereClause = {};
    switch (dateType) {
        case 'Today': {
            const todayStart = new Date(new Date().setHours(0, 0, 0, 0));
            const todayEnd = new Date(new Date().setHours(23, 59, 59, 999));
            whereClause[dateField] = { [sequelize_1.Op.between]: [todayStart, todayEnd] };
            break;
        }
        case 'Yesterday': {
            const yesterdayStart = new Date(new Date().setDate(new Date().getDate() - 1));
            yesterdayStart.setHours(0, 0, 0, 0);
            const yesterdayEnd = new Date(new Date().setDate(new Date().getDate() - 1));
            yesterdayEnd.setHours(23, 59, 59, 999);
            whereClause[dateField] = { [sequelize_1.Op.between]: [yesterdayStart, yesterdayEnd] };
            break;
        }
        default: {
            if (from && to) {
                const fromDate = new Date(from);
                const toDate = new Date(to);
                toDate.setHours(23, 59, 59, 999); // End of the day
                whereClause[dateField] = { [sequelize_1.Op.between]: [fromDate, toDate] };
            }
            break;
        }
    }
    return whereClause;
}
const resolveCallLogScope = (permission, authUser) => {
    var _a, _b, _c, _d, _e, _f;
    const reports = (_a = permission === null || permission === void 0 ? void 0 : permission.plan_features) === null || _a === void 0 ? void 0 : _a.reports;
    const callReportPermission = (_d = (_c = (_b = reports === null || reports === void 0 ? void 0 : reports.access) === null || _b === void 0 ? void 0 : _b.CALL_LOG) === null || _c === void 0 ? void 0 : _c.call_report_permission) !== null && _d !== void 0 ? _d : (_e = reports === null || reports === void 0 ? void 0 : reports.action) === null || _e === void 0 ? void 0 : _e.call_report_permission;
    const role = String((_f = authUser === null || authUser === void 0 ? void 0 : authUser.roles) !== null && _f !== void 0 ? _f : "").trim().toUpperCase();
    /* The account owner always sees the whole company. Anchored on the role and
       not on the permission blob, so a missing or malformed one cannot lock an
       administrator out of their own reports. */
    if (role === "ADMIN")
        return "all";
    /* An agent is never widened past their own calls, whatever the JSON says. */
    if (role === "AGENT")
        return "own";
    return (callReportPermission === null || callReportPermission === void 0 ? void 0 : callReportPermission.all) === true ? "all" : "own";
};
exports.resolveCallLogScope = resolveCallLogScope;
/* The row filter for scope "own".

   `members` is a comma-separated extension list, so FIND_IN_SET is the
   membership test. It goes through fn() rather than a template literal: the
   previous `literal(\`FIND_IN_SET(${extension}, members)\`)` interpolated a
   request-supplied value straight into SQL, and produced a syntax error
   outright whenever the extension was blank. */
const ownCallsOnly = (extensionRaw) => {
    const extension = String(extensionRaw !== null && extensionRaw !== void 0 ? extensionRaw : "").trim();
    /* No extension on the account means "own calls" is the empty set. Without
       this guard `{ extension: "" }` matched every row whose extension column
       is also blank - which is every inbound and every internal call. */
    if (!extension)
        return [(0, sequelize_1.literal)("1 = 0")];
    return [
        sequelize_1.Sequelize.where((0, sequelize_1.fn)("FIND_IN_SET", extension, (0, sequelize_1.col)("members")), { [sequelize_1.Op.gt]: 0 }),
        { extension },
        { destination_number: extension },
        { forward_value: extension },
    ];
};
exports.ownCallsOnly = ownCallsOnly;
//# sourceMappingURL=callHistoryFilter.js.map