import { Op, fn, col, literal, Sequelize } from "sequelize";
import { Request } from "express";

export const filterCallHistoryByRole = (query: any, authUser: any, uuid: boolean = true, req?: Request) => {
    const memberExtension = authUser.extension;
    const roleId = authUser?.roles;

    query.where = query.where || {};

    // Role ADMIN or AGENT
    if (roleId === "AGENT") {
        query.where.accountcode = authUser.parent_uuid;
        query.where[Op.or] = [
            literal(`FIND_IN_SET(${memberExtension}, members)`),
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
        query.attributes.push([fn("COUNT", col("sipcall_id")), "count"]);
        query.group = ["sipcall_id"];
    }

    return query;
};

export const filterCallHistory = (filters: any[], type: string) => {
    const where: any = {};

    if (filters && filters.length > 0) {
        const numberFilter = ['begin_with', 'is_equal', 'is_not_equal'];
        const numberFields = ['name', 'did_number'];

        filters.forEach((filter) => {
            const {
                key: field,
                value: fieldValueRaw
            } = filter;
            let fieldValue = fieldValueRaw;

            if (numberFields.includes(field)) {
                if (!fieldValue.includes('+') && numberFilter.includes(field)) {
                    fieldValue = '+' + fieldValue.replace(/\s+/g, "");
                } else {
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
                        where[Op.or] = [{
                            caller_id_number: {
                                [Op.like]: `%${fieldValue}%`
                            }
                        },
                        {
                            destination_number: {
                                [Op.like]: `%${fieldValue}%`
                            }
                        },
                        ];
                    } else {
                        where.contact_name = fieldValue;
                    }
                    break;

                case 'did_number':
                    where[Op.or] = [{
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
                    const duration = fieldValue.split('-').map((d: string) => Math.ceil(Number(d) * 60));
                    if (duration.length >= 2) {
                        where.billsec = {
                            [Op.between]: duration
                        };
                    } else {
                        where.billsec = {
                            [Op.gte]: duration[0]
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

export function filterDate(dateType: string, from: string | undefined, to: string | undefined, dateField: string) {
    const whereClause: any = {};

    switch (dateType) {
        case 'Today': {
            const todayStart = new Date(new Date().setHours(0, 0, 0, 0));
            const todayEnd = new Date(new Date().setHours(23, 59, 59, 999));
            whereClause[dateField] = { [Op.between]: [todayStart, todayEnd] };
            break;
        }
        case 'Yesterday': {
            const yesterdayStart = new Date(new Date().setDate(new Date().getDate() - 1));
            yesterdayStart.setHours(0, 0, 0, 0);
            const yesterdayEnd = new Date(new Date().setDate(new Date().getDate() - 1));
            yesterdayEnd.setHours(23, 59, 59, 999);
            whereClause[dateField] = { [Op.between]: [yesterdayStart, yesterdayEnd] };
            break;
        }
        default: {
            if (from && to) {
                const fromDate = new Date(from);
                const toDate = new Date(to);
                toDate.setHours(23, 59, 59, 999); // End of the day
                whereClause[dateField] = { [Op.between]: [fromDate, toDate] };
            }
            break;
        }
    }

    return whereClause;
}

/* ------------------------------------------------------------------------
   Call-log visibility (who may see whose calls in the report screens).

   `call_report_permission` ({ all, team, himself }) is stored at two different
   paths depending on where the role came from:

     built-in roles  ->  plan_features.reports.access.CALL_LOG.call_report_permission
     custom roles    ->  plan_features.reports.action.call_report_permission

   Only the first was ever read. A custom-role holder therefore resolved to
   `undefined` here, matched none of the branches at the call site, and fell
   through with NO row filter at all - i.e. the entire tenant's call history.
   Read both shapes.

   The role-name tests that used to sit at the call site ("Agent",
   "InvitedAgent", "AgencyStaff") never matched anything: users.role only ever
   holds ADMIN / MANAGER / SUB-ADMIN / AGENT, so roles are compared upper-cased.

   `team` is deliberately treated as "own": there is no team membership on
   call_history to filter by yet, so honouring it would mean applying no filter.
   Narrower is the safe direction. An absent or unrecognised permission resolves
   to "own" for the same reason - a report that shows too little is a bug, one
   that shows another user's calls is a disclosure.
   ------------------------------------------------------------------------ */

export type CallLogScope = "all" | "own";

export const resolveCallLogScope = (permission: any, authUser: any): CallLogScope => {
    const reports = permission?.plan_features?.reports;
    const callReportPermission =
        reports?.access?.CALL_LOG?.call_report_permission ??
        reports?.action?.call_report_permission;

    const role = String(authUser?.roles ?? "").trim().toUpperCase();

    /* The account owner always sees the whole company. Anchored on the role and
       not on the permission blob, so a missing or malformed one cannot lock an
       administrator out of their own reports. */
    if (role === "ADMIN") return "all";

    /* An agent is never widened past their own calls, whatever the JSON says. */
    if (role === "AGENT") return "own";

    return callReportPermission?.all === true ? "all" : "own";
};

/* The row filter for scope "own".

   `members` is a comma-separated extension list, so FIND_IN_SET is the
   membership test. It goes through fn() rather than a template literal: the
   previous `literal(\`FIND_IN_SET(${extension}, members)\`)` interpolated a
   request-supplied value straight into SQL, and produced a syntax error
   outright whenever the extension was blank. */
export const ownCallsOnly = (extensionRaw: any): any[] => {
    const extension = String(extensionRaw ?? "").trim();

    /* No extension on the account means "own calls" is the empty set. Without
       this guard `{ extension: "" }` matched every row whose extension column
       is also blank - which is every inbound and every internal call. */
    if (!extension) return [literal("1 = 0")];

    return [
        Sequelize.where(fn("FIND_IN_SET", extension, col("members")), { [Op.gt]: 0 }),
        { extension },
        { destination_number: extension },
        { forward_value: extension },
    ];
};
