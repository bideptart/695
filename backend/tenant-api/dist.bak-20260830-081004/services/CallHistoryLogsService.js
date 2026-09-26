"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.summaryLogs = summaryLogs;
// call-history.service.ts  (or similar)
const sequelize_1 = require("sequelize");
const index_1 = require("../utils/index");
async function summaryLogs(CallHistoryModel, company_uuid) {
    const { startOfDay, endOfDay } = (0, index_1.getTodayDateRange)();
    const { afterTomorrowStart, afterTomorrowEnd } = (0, index_1.getAfterTomorrowDateRange)();
    const specs = {
        total: { direction: { [sequelize_1.Op.in]: ['Inbound', 'Outbound'] }, accountcode: company_uuid },
        inbound: { direction: 'Inbound', bridge_uuid: { [sequelize_1.Op.ne]: '' }, is_voicemail: 0, accountcode: company_uuid },
        outbound: { direction: 'Outbound', accountcode: company_uuid },
        missed: { direction: 'Inbound', bridge_uuid: '', is_voicemail: 0, accountcode: company_uuid },
        voicemail: { is_voicemail: 1, accountcode: company_uuid },
        recording: { is_voicemail: 0, recording_file: { [sequelize_1.Op.and]: [{ [sequelize_1.Op.ne]: null }, { [sequelize_1.Op.ne]: "" }] }, accountcode: company_uuid },
        // today_* tiles
        today_inbound: {
            direction: 'Inbound',
            start_stamp: { [sequelize_1.Op.between]: [startOfDay, endOfDay] },
            accountcode: company_uuid
        },
        today_outbound: {
            direction: 'Outbound',
            start_stamp: { [sequelize_1.Op.between]: [startOfDay, endOfDay] },
            accountcode: company_uuid
        },
        // renew_* : used here just as an example
        // renew_plan: {
        //     direction: 'Inbound',
        //     plan_expiration_date: { [Op.between]: [afterTomorrowStart, afterTomorrowEnd] },
        // },
    };
    const results = await Promise.all(Object.values(specs).map((where) => CallHistoryModel.count({ where })));
    const logs = Object.keys(specs).map((key, idx) => {
        const base = { key, count: results[idx] };
        if (key.startsWith('today_')) {
            return Object.assign(Object.assign({}, base), { date: startOfDay.toISOString().slice(0, 10) });
        }
        if (key.startsWith('renew_')) {
            return Object.assign(Object.assign({}, base), { date: afterTomorrowStart.toISOString().slice(0, 10) });
        }
        return base;
    });
    return { logs, specs };
}
//# sourceMappingURL=CallHistoryLogsService.js.map