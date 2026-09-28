// call-history.service.ts  (or similar)
import { Op, fn, col, literal, WhereOptions } from 'sequelize';
import { getTodayDateRange, getAfterTomorrowDateRange } from '@/utils/index';
import { ModelCtor, Model } from 'sequelize';
import { log } from 'console';
import { custom } from 'joi';


export async function companySummaryLogs(CompanyModel: ModelCtor<Model>, log_key: string | null = null, 
    planObj: any = null, customPlanObj: any = null, org_id: string ): Promise<{ logs: any[]; specs: Record<string, WhereOptions> }> {
    const { startOfDay, endOfDay } = getTodayDateRange();
    const { afterTomorrowStart, afterTomorrowEnd } = getAfterTomorrowDateRange();

    const specs: Record<string, WhereOptions> = {
        total: {},
        active_plan: { plan_status: 'ACTIVE' },
        inactive_plan: { plan_status: 'INACTIVE' },
        expired_plan: { plan_status: 'EXPIRED' },
        trial_plan: { is_trial: 1 },
        monthly_plan: { plan_duration: 1, is_trial: 'N' },
        yearly_plan: { plan_duration: 12, is_trial: 'N' },
        registration_pending: { payment_verified: false, free_did: false, email_verified: false },
        ...planObj,
        ...customPlanObj,
        today_new_companies: {
            plan_status: 'ACTIVE',
            created_at: { [Op.between]: [startOfDay, endOfDay] },
        },
        today_expired_companies: {
            plan_status: 'EXPIRED',
            created_at: { [Op.between]: [startOfDay, endOfDay] },
        },
        expired_companies: {
            plan_status: 'EXPIRED',
        },
        today_trial_plan: {
            is_trial: 'Y',
            created_at: { [Op.between]: [startOfDay, endOfDay] },
        },
        upcoming_renew_plan: {
            plan_status: 'ACTIVE',
            plan_expiration_date: { [Op.between]: [afterTomorrowStart, afterTomorrowEnd] },
        },
        // today_renew_plan: {
        //     plan_status: 'ACTIVE',
        //     plan_expiration_date: { [Op.between]: [startOfDay, endOfDay] },
        // },
    };


    // const results = await Promise.all(
    //     Object.values(specs).map((where) => CompanyModel.count({ where }))
    // );

    const results = await Promise.all(
    Object.values(specs).map((where) =>
        CompanyModel.count({
            where: {
                website_uuid: org_id,   // ✅ global filter
                ...where
            }
        })
    )
);

    const logs = Object.keys(specs).map((key, idx) => {
        const base = { key, count: results[idx] };
        // if (key.startsWith('today_')) {
        //     return { ...base, date: startOfDay.toISOString().slice(0, 10) };
        // }
        if (key === 'upcoming_renew_plan') {
            return { ...base, date: afterTomorrowStart.toISOString().slice(0, 10) };
        }
        return base;
    });


    return { logs, specs };

    // Merge filters + log_key filter
    // const finalWhere = {
    //     ...(where ?? {}),
    //     ...(log_key && countSpecs[log_key as keyof typeof countSpecs] ? countSpecs[log_key as keyof typeof countSpecs] : {}),
    // };
}

// export async function billingSummaryLogs(BillingModel: ModelCtor<Model>): Promise<{ logs: any[]; specs: Record<string, WhereOptions> }> {
//     const { startOfDay, endOfDay } = getTodayDateRange();

//     const billingSpecs: Record<string, any> = {
//         total: {},
//         completed: { status: 'Completed' },
//         failed: { status: 'Pending', 'response_text': { [Op.ne]: null } },
//         purchased_plan: { plan_uuid: { [Op.ne]: null }, type: 'Plan Payment' },
//         renew_plan: { type: 'Plan Renew' },
//         renew_did: { type: 'DID Renew' },
//         topup: { type: 'TOPUP' },
//         today_transaction: {
//             status: 'Completed',
//             paid_date: { [Op.between]: [startOfDay, endOfDay] },
//         },
//         today_topup: {
//             type: 'TOPUP',
//             paid_date: { [Op.between]: [startOfDay, endOfDay] },
//         },
//         today_did_buy: {
//             type: 'DID Charges',
//             paid_date: { [Op.between]: [startOfDay, endOfDay] },
//         },
//         today_renew_plan: {
//             type: 'Plan Renew',
//             paid_date: { [Op.between]: [startOfDay, endOfDay] },
//         },

//     };

//     // 2️⃣  Run all counts & sums in parallel
//     const rawResults = await Promise.all(
//         Object.values(billingSpecs).map(async (where) => {
//             const [count, sum] = await Promise.all([
//                 BillingModel.count({ where }),
//                 BillingModel.sum('total_amount', { where }),
//             ]);
//             return { count, sum: sum ?? 0 };
//         })
//     );

//     const { afterTomorrowStart, afterTomorrowEnd } = getAfterTomorrowDateRange();

//     /* build logs array with date for today_* keys */
//     const logs = Object.keys(billingSpecs).map((key, idx) => {
//         const base = { key, ...rawResults[idx] };
//         // if (key.startsWith('today_')) {
//         //     return { ...base, date: startOfDay.toISOString().slice(0, 10) };
//         // } else 
//         if (key.startsWith('renew_')) {
//             return { ...base, date: afterTomorrowStart.toISOString().slice(0, 10) };
//         }
//         return base;
//     });
//     return { logs, specs: billingSpecs };
// }


// export async function didSummaryLogs(DIDNumberModel: ModelCtor<Model>): Promise<{ logs: any[]; specs: {} }> {
//     const { startOfDay, endOfDay } = getTodayDateRange();
//     const { afterTomorrowStart, afterTomorrowEnd } = getAfterTomorrowDateRange();


//     const didCountSpecs = {
//         total: {},
//         today_buy: {
//             buy_date: { [Op.between]: [startOfDay, endOfDay] },
//         },
//         today_free_did_buy: {
//             buy_date: { [Op.between]: [startOfDay, endOfDay] },
//             type: 'F',
//         },
//         today_did_cost: 'SUM', // Flag to handle differently

//         upcoming_renew_did: {
//             renewal_date: { [Op.between]: [afterTomorrowStart, afterTomorrowEnd] },
//         },
//         today_renew_did: {
//             renewal_date: { [Op.between]: [startOfDay, endOfDay] },
//         },
//     };

//     const didResults = await Promise.all(
//         Object.entries(didCountSpecs).map(([key, where]) => {
//             if (key === 'today_did_cost') {
//                 return DIDNumberModel.sum('monthly_cost', {
//                     where: {
//                         buy_date: { [Op.between]: [startOfDay, endOfDay] },
//                         type: 'F',
//                     },
//                 });
//             } else {
//                 return DIDNumberModel.count({ where: where as WhereOptions });
//             }
//         })
//     );

//     // const logs = Object.keys(didCountSpecs).reduce((acc: Record<string, number>, key, i) => {
//     //     acc[key] = didResults[i] ?? 0;
//     //     return acc;
//     // }, {} as Record<string, number>);

//     const logs = Object.keys(didCountSpecs).map((key, idx) => {
//         const base = { key };
//         // special SUM tile
//         if (key === 'today_did_cost') {
//             //sum
//             return { ...base, count: didResults[idx] ?? 0 };
//             return { ...base, sum: didResults[idx] ?? 0, date: startOfDay.toISOString().slice(0, 10) };
//         }

//         // tiles that use today's range
//         // if (key.startsWith('today_')) {
//         //     return { ...base, count: didResults[idx], date: startOfDay.toISOString().slice(0, 10) };
//         // }
//         if (key === 'upcoming_renew_did') {
//             return { ...base, count: didResults[idx], date: afterTomorrowStart.toISOString().slice(0, 10) };
//         }

//         // default tiles
//         return { ...base, count: didResults[idx] };
//     });

//     return { logs, specs: didCountSpecs };


//     /* ---------- log_key ➜ extra table filter ---------- */
//     const logFilters: Record<string, WhereOptions> = {
//         total: {},
//         today_buy: { buy_date: { [Op.between]: [startOfDay, endOfDay] } },
//         today_free_did_buy: {
//             buy_date: { [Op.between]: [startOfDay, endOfDay] },
//             type: 'F',
//         },
//         today_did_cost: {               // same condition as cost
//             buy_date: { [Op.between]: [startOfDay, endOfDay] },
//             type: 'F',
//         },
//         renew_did: {
//             renewal_date: { [Op.between]: [afterTomorrowStart, afterTomorrowEnd] },
//         },
//         today_renew_did: {
//             renewal_date: { [Op.between]: [startOfDay, endOfDay] },
//         },
//     };

//     // const finalWhere = {
//     //     ...where,
//     //     ...(log_key && logFilters[log_key] ? logFilters[log_key] : {}),
//     // };

// }


export async function billingSummaryLogs(
    BillingModel: ModelCtor<Model>,
    companyIds?: string[]
): Promise<{ logs: any[]; specs: Record<string, WhereOptions> }> {

    const { startOfDay, endOfDay } = getTodayDateRange();
    const { afterTomorrowStart, afterTomorrowEnd } = getAfterTomorrowDateRange();

    const companyFilter = companyIds && companyIds.length > 0
        ? { company_uuid: { [Op.in]: companyIds } }
        : {};

    const billingSpecs: Record<string, any> = {
        total: {},
        completed: { status: 'Completed' },
        failed: { status: 'Pending', response_text: { [Op.ne]: null } },
        purchased_plan: { plan_uuid: { [Op.ne]: null }, type: 'Plan Payment' },
        renew_plan: { type: 'Plan Renew' },
        renew_did: { type: 'DID Renew' },
        topup: { type: 'Account Refill' },
        today_transaction: {
            status: 'Completed',
            paid_date: { [Op.between]: [startOfDay, endOfDay] },
        },
        today_topup: {
            type: 'Account Refill',
            paid_date: { [Op.between]: [startOfDay, endOfDay] },
        },
        today_did_buy: {
            type: 'DID Charges',
            paid_date: { [Op.between]: [startOfDay, endOfDay] },
        },
        today_renew_plan: {
            type: 'Plan Renew',
            paid_date: { [Op.between]: [startOfDay, endOfDay] },
        },
    };

    const rawResults = await Promise.all(
        Object.values(billingSpecs).map(async (where) => {
            // Merge company filter into each query
            const finalWhere = { ...companyFilter, ...where };
            const [count, sum] = await Promise.all([
                BillingModel.count({ where: finalWhere }),
                BillingModel.sum('total_amount', { where: finalWhere }),
            ]);
            return { count, sum: sum ?? 0 };
        })
    );

    /* build logs array with date for today_* and renew_* keys */
    const logs = Object.keys(billingSpecs).map((key, idx) => {
        const base = { key, ...rawResults[idx] };

        if (key.startsWith('today_')) {
            return { ...base, date: startOfDay.toISOString().slice(0, 10) };
        }

        if (key.startsWith('renew_')) {
            return { ...base, date: afterTomorrowStart.toISOString().slice(0, 10) };
        }

        return base;
    });

    return { logs, specs: billingSpecs };
}

export async function didSummaryLogs(
    DIDNumberModel: ModelCtor<Model>,
    companyIds?: string[]
): Promise<{ logs: any[]; specs: {} }> {

    const { startOfDay, endOfDay } = getTodayDateRange();
    const { afterTomorrowStart, afterTomorrowEnd } = getAfterTomorrowDateRange();

   const companyFilter = companyIds && companyIds.length > 0
        ? { company_uuid: { [Op.in]: companyIds } }
        : {};

    const didCountSpecs = {
        total: {},

        today_buy: {
            buy_date: { [Op.between]: [startOfDay, endOfDay] },
        },

        today_free_did_buy: {
            buy_date: { [Op.between]: [startOfDay, endOfDay] },
            type: 'F',
        },

        today_did_cost: 'SUM',

        upcoming_renew_did: {
            renewal_date: { [Op.between]: [afterTomorrowStart, afterTomorrowEnd] },
        },

        today_renew_did: {
            renewal_date: { [Op.between]: [startOfDay, endOfDay] },
        },
    };

    const didResults = await Promise.all(
        Object.entries(didCountSpecs).map(([key, where]) => {

            if (key === 'today_did_cost') {
                return DIDNumberModel.sum('monthly_cost', {
                    where: {
                        ...companyFilter, 
                        buy_date: { [Op.between]: [startOfDay, endOfDay] },
                        type: 'F',
                    },
                });
            } else {
                return DIDNumberModel.count({
                    where: {
                        ...companyFilter, 
                        ...(where as WhereOptions),
                    },
                });
            }
        })
    );

    const logs = Object.keys(didCountSpecs).map((key, idx) => {
        const base = { key };

        if (key === 'today_did_cost') {
            return { ...base, count: didResults[idx] ?? 0 };
        }

        if (key === 'upcoming_renew_did') {
            return {
                ...base,
                count: didResults[idx],
                date: afterTomorrowStart.toISOString().slice(0, 10),
            };
        }

        return { ...base, count: didResults[idx] };
    });

    return { logs, specs: didCountSpecs };
}
