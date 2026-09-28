import {
    Op,
    WhereOptions,
    fn,
    col,
    where as seqWhere,
    literal,
    Includeable,
} from 'sequelize';
import Plan from '@/models/Plan';   // adjust path
import User from '@/models/User'; // for the `manager` relation
import Company from '@/models/Company'; // for the `manager` relation
import { getTodayDateRange } from '@/utils';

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

function ensureCompanyInclude(include: Includeable[]): any {
    // If we've already defined the include earlier (for attributes),
    // just reuse it; otherwise create it.
    let compInc = include.find(
        (i: any) => i?.as === 'company_details'
    ) as any;


    if (!compInc) {
        compInc = {
            model: Company,
            as: 'company_details',
            attributes: ['name'],   // keep whatever attrs you need
            required: true          // inner join so the filter makes sense
        };
        include.push(compInc);

    }

    // Make sure `where` exists
    if (!compInc.where) compInc.where = {};

    return compInc;
}

/**  Core translator of the PHP common_filter()  */
export function applyCommonFilter(
    where: any,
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
                where[Op.and] = [
                    seqWhere(
                        fn('concat', col('first_name'), ' ', col('last_name')),
                        { [Op.like]: `${val}%` }
                    )
                ];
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
                Object.assign(where, buildDateCondition('created_at', val, filter_type));
                break;

            case 'manager':
                include.push({
                    model: User,
                    as: 'manager',
                    where: seqWhere(
                        fn('concat', col('manager.firstname'), ' ', col('manager.lastname')),
                        { [Op.like]: `${val}%` },
                    ),
                    required: true,
                });
                break;
            case 'company_name':                      // or "company_details.name"
                const companyInclude = include.find(
                    (i: any) => i.as === 'company_details'
                ) as any;

                if (companyInclude) {
                    companyInclude.required = true;
                    companyInclude.where = {
                        ...companyInclude.where,
                        name: {
                            [Op.like]: `%${value}%`,
                        },
                    };
                }
                else {
                    const compInc = ensureCompanyInclude(include);
                    compInc.where.name = {
                        [Op.like]: `%${value}%`,
                    };
                }
                break;

            case 'plan_name':
                const companyInclude2 = include.find(
                    (i: any) => i.as === 'plan'
                ) as any;

                if (companyInclude2) {
                    companyInclude2.required = true;
                    companyInclude2.where = {
                        ...companyInclude2.where,
                        plan_name: {
                            [Op.like]: `%${value}%`,
                        },
                    };
                }

                break
            default:
                (where as Record<string, any>)[key] = { [Op.like]: `%${val}%` };

        }
    });
}

export function applyDateFilter(filterType: string, field: string, value: { from: string; to: string }): WhereOptions {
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
