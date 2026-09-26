"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.companySummaryLogs = companySummaryLogs;
exports.billingSummaryLogs = billingSummaryLogs;
exports.didSummaryLogs = didSummaryLogs;
// call-history.service.ts  (or similar)
const sequelize_1 = require("sequelize");
const index_1 = require("../utils/index");
function companySummaryLogs(CompanyModel_1) {
    return __awaiter(this, arguments, void 0, function* (CompanyModel, log_key = null, planObj = null, customPlanObj = null, org_id) {
        const { startOfDay, endOfDay } = (0, index_1.getTodayDateRange)();
        const { afterTomorrowStart, afterTomorrowEnd } = (0, index_1.getAfterTomorrowDateRange)();
        const specs = Object.assign(Object.assign(Object.assign({ total: {}, active_plan: { plan_status: 'ACTIVE' }, inactive_plan: { plan_status: 'INACTIVE' }, expired_plan: { plan_status: 'EXPIRED' }, trial_plan: { is_trial: 1 }, monthly_plan: { plan_duration: 1, is_trial: 'N' }, yearly_plan: { plan_duration: 12, is_trial: 'N' }, registration_pending: { payment_verified: false, free_did: false, email_verified: false } }, planObj), customPlanObj), { today_new_companies: {
                plan_status: 'ACTIVE',
                created_at: { [sequelize_1.Op.between]: [startOfDay, endOfDay] },
            }, today_expired_companies: {
                plan_status: 'EXPIRED',
                created_at: { [sequelize_1.Op.between]: [startOfDay, endOfDay] },
            }, expired_companies: {
                plan_status: 'EXPIRED',
            }, today_trial_plan: {
                is_trial: 'Y',
                created_at: { [sequelize_1.Op.between]: [startOfDay, endOfDay] },
            }, upcoming_renew_plan: {
                plan_status: 'ACTIVE',
                plan_expiration_date: { [sequelize_1.Op.between]: [afterTomorrowStart, afterTomorrowEnd] },
            } });
        // const results = await Promise.all(
        //     Object.values(specs).map((where) => CompanyModel.count({ where }))
        // );
        const results = yield Promise.all(Object.values(specs).map((where) => CompanyModel.count({
            where: Object.assign({ website_uuid: org_id }, where)
        })));
        const logs = Object.keys(specs).map((key, idx) => {
            const base = { key, count: results[idx] };
            // if (key.startsWith('today_')) {
            //     return { ...base, date: startOfDay.toISOString().slice(0, 10) };
            // }
            if (key === 'upcoming_renew_plan') {
                return Object.assign(Object.assign({}, base), { date: afterTomorrowStart.toISOString().slice(0, 10) });
            }
            return base;
        });
        return { logs, specs };
        // Merge filters + log_key filter
        // const finalWhere = {
        //     ...(where ?? {}),
        //     ...(log_key && countSpecs[log_key as keyof typeof countSpecs] ? countSpecs[log_key as keyof typeof countSpecs] : {}),
        // };
    });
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
function billingSummaryLogs(BillingModel, companyIds) {
    return __awaiter(this, void 0, void 0, function* () {
        const { startOfDay, endOfDay } = (0, index_1.getTodayDateRange)();
        const { afterTomorrowStart, afterTomorrowEnd } = (0, index_1.getAfterTomorrowDateRange)();
        const companyFilter = companyIds && companyIds.length > 0
            ? { company_uuid: { [sequelize_1.Op.in]: companyIds } }
            : {};
        const billingSpecs = {
            total: {},
            completed: { status: 'Completed' },
            failed: { status: 'Pending', response_text: { [sequelize_1.Op.ne]: null } },
            purchased_plan: { plan_uuid: { [sequelize_1.Op.ne]: null }, type: 'Plan Payment' },
            renew_plan: { type: 'Plan Renew' },
            renew_did: { type: 'DID Renew' },
            topup: { type: 'Account Refill' },
            today_transaction: {
                status: 'Completed',
                paid_date: { [sequelize_1.Op.between]: [startOfDay, endOfDay] },
            },
            today_topup: {
                type: 'Account Refill',
                paid_date: { [sequelize_1.Op.between]: [startOfDay, endOfDay] },
            },
            today_did_buy: {
                type: 'DID Charges',
                paid_date: { [sequelize_1.Op.between]: [startOfDay, endOfDay] },
            },
            today_renew_plan: {
                type: 'Plan Renew',
                paid_date: { [sequelize_1.Op.between]: [startOfDay, endOfDay] },
            },
        };
        const rawResults = yield Promise.all(Object.values(billingSpecs).map((where) => __awaiter(this, void 0, void 0, function* () {
            // Merge company filter into each query
            const finalWhere = Object.assign(Object.assign({}, companyFilter), where);
            const [count, sum] = yield Promise.all([
                BillingModel.count({ where: finalWhere }),
                BillingModel.sum('total_amount', { where: finalWhere }),
            ]);
            return { count, sum: sum !== null && sum !== void 0 ? sum : 0 };
        })));
        /* build logs array with date for today_* and renew_* keys */
        const logs = Object.keys(billingSpecs).map((key, idx) => {
            const base = Object.assign({ key }, rawResults[idx]);
            if (key.startsWith('today_')) {
                return Object.assign(Object.assign({}, base), { date: startOfDay.toISOString().slice(0, 10) });
            }
            if (key.startsWith('renew_')) {
                return Object.assign(Object.assign({}, base), { date: afterTomorrowStart.toISOString().slice(0, 10) });
            }
            return base;
        });
        return { logs, specs: billingSpecs };
    });
}
function didSummaryLogs(DIDNumberModel, companyIds) {
    return __awaiter(this, void 0, void 0, function* () {
        const { startOfDay, endOfDay } = (0, index_1.getTodayDateRange)();
        const { afterTomorrowStart, afterTomorrowEnd } = (0, index_1.getAfterTomorrowDateRange)();
        const companyFilter = companyIds && companyIds.length > 0
            ? { company_uuid: { [sequelize_1.Op.in]: companyIds } }
            : {};
        const didCountSpecs = {
            total: {},
            today_buy: {
                buy_date: { [sequelize_1.Op.between]: [startOfDay, endOfDay] },
            },
            today_free_did_buy: {
                buy_date: { [sequelize_1.Op.between]: [startOfDay, endOfDay] },
                type: 'F',
            },
            today_did_cost: 'SUM',
            upcoming_renew_did: {
                renewal_date: { [sequelize_1.Op.between]: [afterTomorrowStart, afterTomorrowEnd] },
            },
            today_renew_did: {
                renewal_date: { [sequelize_1.Op.between]: [startOfDay, endOfDay] },
            },
        };
        const didResults = yield Promise.all(Object.entries(didCountSpecs).map(([key, where]) => {
            if (key === 'today_did_cost') {
                return DIDNumberModel.sum('monthly_cost', {
                    where: Object.assign(Object.assign({}, companyFilter), { buy_date: { [sequelize_1.Op.between]: [startOfDay, endOfDay] }, type: 'F' }),
                });
            }
            else {
                return DIDNumberModel.count({
                    where: Object.assign(Object.assign({}, companyFilter), where),
                });
            }
        }));
        const logs = Object.keys(didCountSpecs).map((key, idx) => {
            var _a;
            const base = { key };
            if (key === 'today_did_cost') {
                return Object.assign(Object.assign({}, base), { count: (_a = didResults[idx]) !== null && _a !== void 0 ? _a : 0 });
            }
            if (key === 'upcoming_renew_did') {
                return Object.assign(Object.assign({}, base), { count: didResults[idx], date: afterTomorrowStart.toISOString().slice(0, 10) });
            }
            return Object.assign(Object.assign({}, base), { count: didResults[idx] });
        });
        return { logs, specs: didCountSpecs };
    });
}
