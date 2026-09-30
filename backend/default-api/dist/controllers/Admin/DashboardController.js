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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const BaseController_1 = __importDefault(require("../BaseController"));
const User_1 = __importDefault(require("../../models/User"));
const sequelize_1 = require("sequelize");
const MeetingController_1 = require("./MeetingController");
const Billing_1 = __importDefault(require("../../models/Billing"));
const TenantController_1 = __importDefault(require("./TenantController"));
const DIDNumber_1 = __importDefault(require("../../models/DIDNumber"));
const Company_1 = __importDefault(require("../../models/Company"));
const console_1 = require("console");
const Organisation_1 = __importDefault(require("../../models/Admin/Organisation"));
class DashboardController extends BaseController_1.default {
    constructor() {
        super();
        this.dashboard = this.dashboard.bind(this);
    }
    dashboard(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const meetingController = new MeetingController_1.MeetingController();
            const company_uuid = req.body.company_uuid;
            const year = new Date().getFullYear();
            const startOfYear = new Date(year, 0, 1);
            const endOfYear = new Date(year, 11, 31, 23, 59, 59);
            const { org_id } = req === null || req === void 0 ? void 0 : req.auth;
            if (!org_id) {
                return this.sendError(res, "organisation headers missing");
            }
            const org = yield Organisation_1.default.findOne({
                where: { uuid: org_id },
                attributes: ['source_name'],
                raw: true
            });
            if (!org) {
                return this.sendError(res, "invalid organisation id");
            }
            const companies = yield Company_1.default.findAll({
                where: { website_uuid: org_id },
                attributes: ['uuid']
            });
            const companyUuids = companies.map(c => c.get('uuid'));
            if (company_uuid && !companyUuids.includes(company_uuid)) {
                return this.sendError(res, "invalid company id");
            }
            const userGraph = yield this.userGraph(startOfYear, endOfYear, company_uuid, companyUuids);
            const companyGraph = yield this.companyGraph(startOfYear, endOfYear, company_uuid, companyUuids);
            const billingGraph = yield this.billingGraph(startOfYear, endOfYear, company_uuid, companyUuids);
            const didNumberGraph = yield this.didNumberGraph(startOfYear, endOfYear, company_uuid, companyUuids);
            const meetingGraph = yield meetingController.dashboard(req, res);
            const tenantController = new TenantController_1.default();
            let callGraph = yield tenantController.callGraph(req, res);
            (0, console_1.log)("CALL GRAPH DASHBORAD API RESPONSEE.....", callGraph);
            if (!callGraph || !Array.isArray(callGraph === null || callGraph === void 0 ? void 0 : callGraph.data)) {
                callGraph = this.getDefaultCallGraph(year);
            }
            const result = {
                userGraph: {
                    title: `Yearly Users Summary for ${year}`,
                    data: userGraph,
                },
                companyGraph: {
                    title: `Yearly Company Summary for ${year}`,
                    data: companyGraph,
                },
                billingGraph: {
                    title: `Yearly Billings Summary for ${year}`,
                    data: billingGraph,
                },
                didNumberGraph: {
                    title: `Yearly DID Number Summary for ${year}`,
                    data: didNumberGraph,
                },
                meetingGraph,
                callGraph,
            };
            return this.sendSuccess(res, "Success", result);
        });
    }
    userGraph(startOfYear, endOfYear, company_uuid, companyIds) {
        return __awaiter(this, void 0, void 0, function* () {
            const users = yield User_1.default.findAll({
                where: {
                    created_at: {
                        [sequelize_1.Op.between]: [startOfYear, endOfYear]
                    },
                    company_uuid: company_uuid
                        ? company_uuid
                        : {
                            [sequelize_1.Op.in]: companyIds
                        }
                },
                attributes: ['created_at', 'status', 'first_name']
            });
            const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
                "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
            const monthlyData = Array.from({ length: 12 }, (_, i) => ({
                label: monthNames[i],
                total: 0,
                new: 0,
                inactive: 0,
                active: 0,
                expired: 0
            }));
            users.forEach(user => {
                const month = new Date(user.created_at).getMonth(); // 0-11
                monthlyData[month].total += 1;
                if (user.status == 'EXPIRED') {
                    monthlyData[month]["expired"] += 1;
                }
                else if (user.status == 'ACTIVE') {
                    monthlyData[month]["active"] += 1;
                }
                else if (user.status == 'INACTIVE') {
                    monthlyData[month]["inactive"] += 1;
                }
                else if (user.status == 'PENDING') {
                    monthlyData[month]["new"] += 1;
                }
            });
            return monthlyData;
        });
    }
    companyGraph(startOfYear, endOfYear, company_uuid, companyIds) {
        return __awaiter(this, void 0, void 0, function* () {
            const companies = yield Company_1.default.findAll({
                where: {
                    created_at: {
                        [sequelize_1.Op.between]: [startOfYear, endOfYear]
                    },
                    uuid: company_uuid
                        ? company_uuid
                        : {
                            [sequelize_1.Op.in]: companyIds
                        }
                },
                attributes: ['created_at', 'plan_status', 'name']
            });
            const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
                "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
            const monthlyData = Array.from({ length: 12 }, (_, i) => ({
                label: monthNames[i],
                total: 0,
                // new: 0,
                // inactive: 0,
                active: 0,
                expired: 0
            }));
            companies.forEach(company => {
                const month = new Date(company.created_at).getMonth(); // 0-11
                monthlyData[month].total += 1;
                if (company.plan_status == 'EXPIRED') {
                    monthlyData[month]["expired"] += 1;
                }
                else if (company.plan_status == 'ACTIVE') {
                    monthlyData[month]["active"] += 1;
                }
                //  else if (company.plan_status == 'INACTIVE') { monthlyData[month]["inactive"] += 1; }
                //  else if (company.plan_status == 'PENDING') { monthlyData[month]["new"] += 1; }
            });
            return monthlyData;
        });
    }
    billingGraph(startOfYear, endOfYear, company_uuid, companyIds) {
        return __awaiter(this, void 0, void 0, function* () {
            const billings = yield Billing_1.default.findAll({
                where: {
                    created_at: {
                        [sequelize_1.Op.between]: [startOfYear, endOfYear]
                    },
                    company_uuid: company_uuid
                        ? company_uuid
                        : {
                            [sequelize_1.Op.in]: companyIds
                        }
                },
                attributes: ['created_at', 'type', 'amount', 'status']
            });
            const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
                "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
            const monthlyData = Array.from({ length: 12 }, (_, i) => ({
                label: monthNames[i],
                total: 0,
                account_refill: 0,
                did: 0,
                monthly_charges: 0,
                topup: 0,
                license: 0,
                plan_renew: 0,
                did_renew: 0,
                plan_purchase: 0,
                storage_purchase: 0,
                failed_payment: 0
            }));
            billings.forEach((billing) => {
                if (!billing.created_at)
                    return;
                const month = new Date(billing.created_at).getMonth();
                const amount = Number(billing.amount) || 0;
                monthlyData[month].total += amount;
                if (billing.type === 'Account Refill') {
                    monthlyData[month].account_refill += amount;
                }
                else if (billing.type === 'DID Charges') {
                    monthlyData[month].did += amount;
                }
                else if (billing.type === 'Monthly Charge') {
                    monthlyData[month].monthly_charges += amount;
                }
                else if (billing.type === 'TOPUP') {
                    monthlyData[month].topup += amount;
                }
                else if (billing.type === 'License Purchase') {
                    monthlyData[month].license += amount;
                }
                else if (billing.type === 'Plan Renew') {
                    monthlyData[month].plan_renew += amount;
                }
                else if (billing.type === 'DID Renew') {
                    monthlyData[month].did_renew += amount;
                }
                else if (billing.type === 'Plan Payment') {
                    monthlyData[month].plan_purchase += amount;
                }
                else if (billing.type === 'Storage Payment') {
                    monthlyData[month].storage_purchase += amount;
                }
                if (billing.status === 'Failed') {
                    monthlyData[month].failed_payment += amount;
                }
            });
            return monthlyData;
        });
    }
    didNumberGraph(startOfYear, endOfYear, company_uuid, companyIds) {
        return __awaiter(this, void 0, void 0, function* () {
            const didnumbers = yield DIDNumber_1.default.findAll({
                where: {
                    created_at: {
                        [sequelize_1.Op.between]: [startOfYear, endOfYear]
                    },
                    company_uuid: company_uuid
                        ? company_uuid
                        : {
                            [sequelize_1.Op.in]: companyIds
                        }
                },
                attributes: [
                    'created_at',
                    'buy_date',
                    'user_uuid',
                    'deleted_at',
                ]
            });
            const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
                "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
            const monthlyData = Array.from({ length: 12 }, (_, i) => ({
                label: monthNames[i],
                buy_count: 0,
                total: 0,
                purchase: 0,
                release: 0,
                deactivate: 0
            }));
            didnumbers.forEach((didnumber) => {
                if (!didnumber.created_at)
                    return;
                const month = new Date(didnumber.created_at).getMonth();
                monthlyData[month].total += 1;
                if (didnumber.buy_date) {
                    const buyMonth = new Date(didnumber.buy_date).getMonth();
                    monthlyData[buyMonth]["buy_count"] += 1;
                }
                if (didnumber.user_uuid !== null && didnumber.user_uuid !== "") {
                    monthlyData[month].purchase += 1;
                }
                if (didnumber.deleted_at !== null) {
                    monthlyData[month].release += 1;
                }
                if (didnumber.deleted_at !== null) {
                    monthlyData[month].deactivate += 1;
                }
            });
            return monthlyData;
        });
    }
    getDefaultCallGraph(year) {
        return {
            title: `Yearly Call Summary for ${year}`,
            data: [
                "Jan", "Feb", "Mar", "Apr", "May", "Jun",
                "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"
            ].map((month) => ({
                label: month,
                total: 0,
                inbound: 0,
                outbound: 0,
            })),
        };
    }
}
exports.default = DashboardController;
