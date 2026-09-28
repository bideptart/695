import { Request, Response } from "express";
import BaseController from "../BaseController";
import { IAuth, IRequest } from "@/interfaces/IRequest";
import User from "@/models/User";
import { Op } from "sequelize";
import { IUser } from "@/interfaces/IUser";
import { MeetingController } from "./MeetingController";
import Billing from "@/models/Billing";
import { IBilling } from "@/interfaces/IBilling";
import TenantController from "./TenantController";
import DIDNumber from "@/models/DIDNumber";
import { IDid } from "@/interfaces/IDID";
import Company from "@/models/Company";
import { ICompany } from "@/interfaces/ICompany";
import { log } from "console";
import WebsiteSettings from "@/models/Admin/Organisation";

export default class DashboardController extends BaseController {
    constructor() {
        super();
        this.dashboard = this.dashboard.bind(this);
    }


    public async dashboard(req: IRequest, res: Response): Promise<any> {

        const meetingController = new MeetingController();
        const company_uuid = req.body.company_uuid as string | undefined;
        const year = new Date().getFullYear();
        const startOfYear = new Date(year, 0, 1);
        const endOfYear = new Date(year, 11, 31, 23, 59, 59);

        const { org_id } = req?.auth as IAuth;

        if (!org_id) {
            return this.sendError(res, "organisation headers missing")
        }
        const org = await WebsiteSettings.findOne({
            where: { uuid: org_id },
            attributes: ['source_name'],
            raw: true
        });
        if (!org) {
            return this.sendError(res, "invalid organisation id");
        }

        const companies = await Company.findAll({
            where: { website_uuid: org_id },
            attributes: ['uuid']
        });

        const companyUuids = companies.map(c => c.get('uuid'));

        if (company_uuid && !companyUuids.includes(company_uuid)) {
            return this.sendError(res, "invalid company id");
        }

        const userGraph = await this.userGraph(startOfYear, endOfYear, company_uuid, companyUuids);
        const companyGraph = await this.companyGraph(startOfYear, endOfYear, company_uuid, companyUuids);
        const billingGraph = await this.billingGraph(startOfYear, endOfYear, company_uuid, companyUuids);
        const didNumberGraph = await this.didNumberGraph(startOfYear, endOfYear, company_uuid, companyUuids);

        const meetingGraph = await meetingController.dashboard(req, res);

        const tenantController = new TenantController();
        let callGraph = await tenantController.callGraph(req, res);
        log("CALL GRAPH DASHBORAD API RESPONSEE.....", callGraph);
        if (!callGraph || !Array.isArray(callGraph?.data)) {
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

    }

    public async userGraph(startOfYear: Date, endOfYear: Date, company_uuid?: string | undefined, companyIds?: string[]) {
        const users: Array<IUser> = await User.findAll({
            where: {
                created_at: {
                    [Op.between]: [startOfYear, endOfYear]
                },
                company_uuid: company_uuid
                    ? company_uuid
                    : {
                        [Op.in]: companyIds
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
            if (user.status == 'EXPIRED') { monthlyData[month]["expired"] += 1; }
            else if (user.status == 'ACTIVE') { monthlyData[month]["active"] += 1; }
            else if (user.status == 'INACTIVE') { monthlyData[month]["inactive"] += 1; }
            else if (user.status == 'PENDING') { monthlyData[month]["new"] += 1; }
        });

        return monthlyData
    }

    public async companyGraph(startOfYear: Date, endOfYear: Date, company_uuid?: string | undefined, companyIds?: string[]) {
        const companies: Array<ICompany> = await Company.findAll({
            where: {
                created_at: {
                    [Op.between]: [startOfYear, endOfYear]
                },
                uuid: company_uuid
                    ? company_uuid
                    : {
                        [Op.in]: companyIds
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
            if (company.plan_status == 'EXPIRED') { monthlyData[month]["expired"] += 1; }
            else if (company.plan_status == 'ACTIVE') { monthlyData[month]["active"] += 1; }
            //  else if (company.plan_status == 'INACTIVE') { monthlyData[month]["inactive"] += 1; }
            //  else if (company.plan_status == 'PENDING') { monthlyData[month]["new"] += 1; }
        });

        return monthlyData
    }

    public async billingGraph(startOfYear: Date, endOfYear: Date, company_uuid?: string, companyIds?: string[]) {
        const billings: Array<IBilling> = await Billing.findAll({
            where: {
                created_at: {
                    [Op.between]: [startOfYear, endOfYear]
                },
                company_uuid: company_uuid
                    ? company_uuid
                    : {
                        [Op.in]: companyIds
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
            if (!billing.created_at) return;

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
    }

    public async didNumberGraph(startOfYear: Date, endOfYear: Date, company_uuid?: string, companyIds?: string[]) {
        const didnumbers: Array<IDid> = await DIDNumber.findAll({
            where: {
                created_at: {
                    [Op.between]: [startOfYear, endOfYear]
                },
                company_uuid: company_uuid
                    ? company_uuid
                    : {
                        [Op.in]: companyIds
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
            if (!didnumber.created_at) return;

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
    }

    private getDefaultCallGraph(year: number) {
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
