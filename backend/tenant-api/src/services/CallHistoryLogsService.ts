// call-history.service.ts  (or similar)
import { Op, fn, col, literal, WhereOptions } from 'sequelize';
import { getTodayDateRange, getAfterTomorrowDateRange } from '@/utils/index';

export async function summaryLogs(CallHistoryModel, company_uuid: string): Promise<{ logs: any[]; specs: {} }> {
    const { startOfDay, endOfDay } = getTodayDateRange();
    const { afterTomorrowStart, afterTomorrowEnd } = getAfterTomorrowDateRange();

    const specs: Record<string, WhereOptions> = {
        total: { direction: { [Op.in]: ['Inbound', 'Outbound'] }, accountcode: company_uuid },
        inbound: { direction: 'Inbound', bridge_uuid: { [Op.ne]: '' }, is_voicemail: 0, accountcode: company_uuid },
        outbound: { direction: 'Outbound', accountcode: company_uuid },
        missed: { direction: 'Inbound', bridge_uuid: '', is_voicemail: 0, accountcode: company_uuid },
        voicemail: { is_voicemail: 1, accountcode: company_uuid },
        recording: { is_voicemail: 0, recording_file: { [Op.and]: [{ [Op.ne]: null }, { [Op.ne]: "" }] }, accountcode: company_uuid },



        // today_* tiles
        today_inbound: {
            direction: 'Inbound',
            start_stamp: { [Op.between]: [startOfDay, endOfDay] },
            accountcode: company_uuid
        },
        today_outbound: {
            direction: 'Outbound',
            start_stamp: { [Op.between]: [startOfDay, endOfDay] },
            accountcode: company_uuid
        },

        // renew_* : used here just as an example
        // renew_plan: {
        //     direction: 'Inbound',
        //     plan_expiration_date: { [Op.between]: [afterTomorrowStart, afterTomorrowEnd] },
        // },
    };

    const results = await Promise.all(
        Object.values(specs).map((where) => CallHistoryModel.count({ where }))
    );

    const logs = Object.keys(specs).map((key, idx) => {
        const base = { key, count: results[idx] };
        if (key.startsWith('today_')) {
            return { ...base, date: startOfDay.toISOString().slice(0, 10) };
        }
        if (key.startsWith('renew_')) {
            return { ...base, date: afterTomorrowStart.toISOString().slice(0, 10) };
        }
        return base;
    });
    return { logs, specs };
}
