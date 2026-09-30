"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.applyCommonFilter = applyCommonFilter;
exports.applyDateFilter = applyDateFilter;
const sequelize_1 = require("sequelize");
const User_1 = __importDefault(require("../models/User")); // for the `manager` relation
const Company_1 = __importDefault(require("../models/Company")); // for the `manager` relation
const utils_1 = require("../utils");
/**  Build date conditions equivalent to filterDate() in PHP  */
function buildDateCondition(field, value, filterType) {
    const { startOfDay, endOfDay } = (0, utils_1.getTodayDateRange)();
    switch (filterType) {
        case 'Today':
            return {
                [field]: {
                    [sequelize_1.Op.gte]: startOfDay,
                    [sequelize_1.Op.lte]: endOfDay,
                },
            };
        case 'Yesterday':
            const fromDate = new Date(value.from);
            const start = new Date(fromDate.setHours(0, 0, 0, 0));
            const end = new Date(fromDate.setHours(23, 59, 59, 999));
            return {
                [field]: {
                    [sequelize_1.Op.gte]: start,
                    [sequelize_1.Op.lte]: end,
                },
            };
        default:
            const from = new Date(new Date(value.from).setHours(0, 0, 0, 0));
            const to = new Date(new Date(value.to).setHours(23, 59, 59, 999));
            return {
                [field]: {
                    [sequelize_1.Op.gte]: from,
                    [sequelize_1.Op.lte]: to,
                },
            };
    }
}
function ensureCompanyInclude(include) {
    // If we've already defined the include earlier (for attributes),
    // just reuse it; otherwise create it.
    let compInc = include.find((i) => (i === null || i === void 0 ? void 0 : i.as) === 'company_details');
    if (!compInc) {
        compInc = {
            model: Company_1.default,
            as: 'company_details',
            attributes: ['name'], // keep whatever attrs you need
            required: true // inner join so the filter makes sense
        };
        include.push(compInc);
    }
    // Make sure `where` exists
    if (!compInc.where)
        compInc.where = {};
    return compInc;
}
/**  Core translator of the PHP common_filter()  */
function applyCommonFilter(where, include, filters) {
    filters.forEach(({ key, value, filter_type }) => {
        let val = value;
        if (typeof val === 'string') {
            val = val.trim();
        }
        const numberFields = ['phone', 'did_number', 'caller_id_number', 'caller_destination', 'destination_number'];
        // prefix '+' for number fields
        if (typeof val === 'string' &&
            numberFields.includes(key) &&
            !val.startsWith('+')) {
            val = '+' + val;
        }
        switch (key) {
            case 'user_name':
                where[sequelize_1.Op.and] = [
                    (0, sequelize_1.where)((0, sequelize_1.fn)('concat', (0, sequelize_1.col)('first_name'), ' ', (0, sequelize_1.col)('last_name')), { [sequelize_1.Op.like]: `${val}%` })
                ];
                break;
            case 'extensions':
                where[key] = { [sequelize_1.Op.like]: `${val}%` };
                break;
            case 'destination_name':
                where[key] = { [sequelize_1.Op.like]: `%${val}%` };
                break;
            case 'phone':
                where[key] = { [sequelize_1.Op.like]: `${val}%` };
                break;
            case 'date':
                Object.assign(where, buildDateCondition('created_at', val, filter_type));
                break;
            case 'manager':
                include.push({
                    model: User_1.default,
                    as: 'manager',
                    where: (0, sequelize_1.where)((0, sequelize_1.fn)('concat', (0, sequelize_1.col)('manager.firstname'), ' ', (0, sequelize_1.col)('manager.lastname')), { [sequelize_1.Op.like]: `${val}%` }),
                    required: true,
                });
                break;
            case 'company_name': // or "company_details.name"
                const companyInclude = include.find((i) => i.as === 'company_details');
                if (companyInclude) {
                    companyInclude.required = true;
                    companyInclude.where = Object.assign(Object.assign({}, companyInclude.where), { name: {
                            [sequelize_1.Op.like]: `%${value}%`,
                        } });
                }
                else {
                    const compInc = ensureCompanyInclude(include);
                    compInc.where.name = {
                        [sequelize_1.Op.like]: `%${value}%`,
                    };
                }
                break;
            case 'plan_name':
                const companyInclude2 = include.find((i) => i.as === 'plan');
                if (companyInclude2) {
                    companyInclude2.required = true;
                    companyInclude2.where = Object.assign(Object.assign({}, companyInclude2.where), { plan_name: {
                            [sequelize_1.Op.like]: `%${value}%`,
                        } });
                }
                break;
            default:
                where[key] = { [sequelize_1.Op.like]: `%${val}%` };
        }
    });
}
function applyDateFilter(filterType, field, value) {
    const { startOfDay, endOfDay } = (0, utils_1.getTodayDateRange)();
    switch (filterType) {
        case 'Today':
            return {
                [field]: {
                    [sequelize_1.Op.gte]: startOfDay,
                    [sequelize_1.Op.lte]: endOfDay,
                },
            };
        case 'Yesterday':
            const fromDate = new Date(value.from);
            const start = new Date(fromDate.setHours(0, 0, 0, 0));
            const end = new Date(fromDate.setHours(23, 59, 59, 999));
            return {
                [field]: {
                    [sequelize_1.Op.gte]: start,
                    [sequelize_1.Op.lte]: end,
                },
            };
        default:
            const from = new Date(new Date(value.from).setHours(0, 0, 0, 0));
            const to = new Date(new Date(value.to).setHours(23, 59, 59, 999));
            return {
                [field]: {
                    [sequelize_1.Op.gte]: from,
                    [sequelize_1.Op.lte]: to,
                },
            };
    }
}
