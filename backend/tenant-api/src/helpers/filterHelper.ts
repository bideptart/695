import { getTodayDateRange } from '@/utils';
import { log } from 'console';
import {
    Op,
    WhereOptions,
    fn,
    col,
    where as seqWhere,
    literal,
    Includeable,
} from 'sequelize';


type SearchFilter = {
    key: string;
    value: string | string[];
    filter_type?: string;
};


/**  Build date conditions equivalent to filterDate() in PHP  */
function buildDateCondition(
    field: string,
    value: { from: string; to: string },
    filterType?: string,
): WhereOptions {


    const { startOfDay, endOfDay } = getTodayDateRange();

    switch (filterType) {
        case 'Today':

            return {
                [field]: {
                    [Op.gte]: startOfDay,
                    [Op.lte]: endOfDay,

                },
            };

        case 'Yesterday':
            const fromDate = new Date(value.from);
            const start = new Date(fromDate.setHours(0, 0, 0, 0));
            const end = new Date(fromDate.setHours(23, 59, 59, 999));
            return {
                [field]: {
                    [Op.gte]: start,
                    [Op.lte]: end,
                },
            };

        default:
            const from = new Date(new Date(value.from).setHours(0, 0, 0, 0));
            const to = new Date(new Date(value.to).setHours(23, 59, 59, 999));
            return {
                [field]: {
                    [Op.gte]: from,
                    [Op.lte]: to,
                },
            };
    }

}


/**  Core translator of the PHP common_filter()  */
export function applyCommonFilter(
    where: WhereOptions,
    include: Includeable[],
    filters: SearchFilter[],
): void {
    filters.forEach(({ key, value, filter_type }) => {
        let val: any = value;

        if (typeof val === 'string') {
            val = val.trim();
        }

        const numberFields = ['phone', 'did_number', 'caller_id_number', 'caller_destination', 'destination_number'];

        // prefix '+' for number fields
        if (
            typeof val === 'string' &&
            numberFields.includes(key) &&
            !val.startsWith('+')
        ) {
            val = '+' + val;
        }

        switch (key) {
            case 'user_name':
                (where as Record<string, any>)[Op.and.toString()] ??= [];
                ((where as Record<string, any>)[Op.and.toString()] ??= []).push(
                    seqWhere(fn('concat', col('first_name'), ' ', col('last_name')), {
                        [Op.like]: `${val}%`,
                    }),
                );
                break;

            case 'extensions':
                (where as Record<string, any>)[key] = { [Op.like]: `${val}%` };
                break;

            case 'destination_name':
                (where as Record<string, any>)[key] = { [Op.like]: `%${val}%` };
                break;

            case 'phone':
                (where as Record<string, any>)[key] = { [Op.like]: `${val}%` };
                break;

            case 'date':
                Object.assign(where, buildDateCondition('start_stamp', val, filter_type));
                break;

            case 'status':
                if (val === 'VOICEMAIL') {
                    (where as Record<string, any>)['is_voicemail'] = true;
                } else {
                    (where as Record<string, any>)[key] = val;
                }

                break;
            case 'direction':
                if (val === 'voicemail') {
                    (where as Record<string, any>)['is_voicemail'] = true;
                } else if (val === 'missed') {
                    (where as Record<string, any>)[key] = 'inbound';
                    (where as Record<string, any>)['bridge_uuid'] = '';
                    (where as Record<string, any>)['is_voicemail'] = false;
                    (where as Record<string, any>)['duration'] = 0;

                } else {
                    (where as Record<string, any>)[key] = val;
                }
                break;



            default:
                (where as Record<string, any>)[key] = { [Op.like]: `%${val}%` };
        }
    });
}
