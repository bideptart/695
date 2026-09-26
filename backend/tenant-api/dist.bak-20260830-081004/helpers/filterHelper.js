"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.applyCommonFilter = applyCommonFilter;
const utils_1 = require("../utils");
const sequelize_1 = require("sequelize");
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
/**  Core translator of the PHP common_filter()  */
function applyCommonFilter(where, include, filters) {
    filters.forEach(({ key, value, filter_type }) => {
        var _a, _b;
        var _c, _d, _e, _f;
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
                (_a = (_c = where)[_d = sequelize_1.Op.and.toString()]) !== null && _a !== void 0 ? _a : (_c[_d] = []);
                ((_b = (_e = where)[_f = sequelize_1.Op.and.toString()]) !== null && _b !== void 0 ? _b : (_e[_f] = [])).push((0, sequelize_1.where)((0, sequelize_1.fn)('concat', (0, sequelize_1.col)('first_name'), ' ', (0, sequelize_1.col)('last_name')), {
                    [sequelize_1.Op.like]: `${val}%`,
                }));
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
                Object.assign(where, buildDateCondition('start_stamp', val, filter_type));
                break;
            case 'status':
                if (val === 'VOICEMAIL') {
                    where['is_voicemail'] = true;
                }
                else {
                    where[key] = val;
                }
                break;
            case 'direction':
                if (val === 'voicemail') {
                    where['is_voicemail'] = true;
                }
                else if (val === 'missed') {
                    where[key] = 'inbound';
                    where['bridge_uuid'] = '';
                    where['is_voicemail'] = false;
                    where['duration'] = 0;
                }
                else {
                    where[key] = val;
                }
                break;
            default:
                where[key] = { [sequelize_1.Op.like]: `%${val}%` };
        }
    });
}
//# sourceMappingURL=filterHelper.js.map