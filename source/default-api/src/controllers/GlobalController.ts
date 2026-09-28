import BaseController from "./BaseController";
import { Response } from "express";
import CommonHelper from "@/helpers/CommonHelper";
import { IGlobalSearchItem, IGlobalSearchRequest } from "@/interfaces/IGlobal";
import { IRequest } from "@/interfaces/IRequest";
import Card from "@/models/Card";
import Company from "@/models/Company";
import Plan from "@/models/Plan";
import QueueModel from "@/models/QueueModel";
import User from "@/models/User";
import API_RESPONSE from "@/responses/globalResponse";
import { CampaignApiService } from "@/services/CampaignApiService";
import { TenantApiService } from "@/services/TenantApiService";
import { VideoApiService } from "@/services/VideoApiService";
import { Op, Sequelize } from "sequelize";

export default class GlobalController extends BaseController {
    public search = async (req: IRequest, res: Response) => {
        try {
            const response = await this.globalSearch(req.body, req.auth!);
            return this.sendSuccess(res, API_RESPONSE.SUCCESS, response, 200);
        } catch (error: any) {
            return this.sendError(
                res,
                error?.message || "Global search failed",
                null,
                422,
            );
        }
    };

    private async globalSearch(requestData: IGlobalSearchRequest, userData: any) {
        const q = this.normalizeSearchText(requestData?.searchText);
        if (!q || q.length < 2) {
            throw new Error("Search must be at least 2 characters");
        }

        const responseLimit = Math.min(Number(requestData?.limit) || 20, 50);
        const perSourceLimit = Math.min(Math.max(responseLimit, 2), 5);

        const searchRequestObj = {
            searchText: q,
            company_uuid: userData?.company_uuid,
            db_name: userData?.db_name,
            limit: perSourceLimit,
            userData,
        };

        const searchQueryResult = await this.runAllSearch(searchRequestObj);
        const normalized = this.normalizeResults(searchQueryResult);
        const finalResults = this.rankAndLimit(normalized, q, responseLimit);

        return {
            query: q,
            total: finalResults.length,
            results: finalResults,
        };
    }

    private normalizeResults({
        users = [],
        plans = [],
        queue = [],
        company = [],
        card = [],
        campaign = [],
        meeting = [],
        ivr = [],
        department = [],
        group = [],
    }: {
        users?: any[];
        plans?: any[];
        queue?: any[];
        company?: any[];
        card?: any[];
        campaign?: any[];
        meeting?: any[];
        ivr?: any[];
        department?: any[];
        group?: any[];
    }): IGlobalSearchItem[] {
        const result: IGlobalSearchItem[] = [];

        if (Array.isArray(users) && users.length) {
            result.push(
                ...users.map((u: any) => ({
                    type: "user",
                    id: String(u.uuid),
                    title: `${u.first_name || ""} ${u.last_name || ""}`.trim(),
                    subtitle: u.email || u.phone || "",
                    raw: u,
                })),
            );
        }

        if (Array.isArray(plans) && plans.length) {
            result.push(
                ...plans.map((u: any) => ({
                    type: "plan",
                    id: String(u.uuid),
                    title: u.plan_name || "",
                    raw: u,
                })),
            );
        }

        if (Array.isArray(queue) && queue.length) {
            result.push(
                ...queue.map((u: any) => ({
                    type: "queue",
                    id: String(u.uuid),
                    title: u.name || "",
                    subtitle: u.extension || "",
                    raw: u,
                })),
            );
        }

        if (Array.isArray(company) && company.length) {
            result.push(
                ...company.map((u: any) => ({
                    type: "company",
                    id: String(u.uuid),
                    title: u.name || "",
                    subtitle: u.db_name || "",
                    raw: u,
                })),
            );
        }

        if (Array.isArray(card) && card.length) {
            result.push(
                ...card.map((u: any) => ({
                    type: "card",
                    id: String(u.uuid),
                    title: u.last4 ? `Card ending ${u.last4}` : u.brand || "Card",
                    subtitle: u.brand || "",
                    raw: u,
                })),
            );
        }

        if (Array.isArray(campaign) && campaign.length) {
            result.push(
                ...campaign.map((u: any) => ({
                    type: "campaign",
                    id: String(u.campaignId || u.uuid || u._id || u.id),
                    title: u.name || "",
                    subtitle: u.campaignStatus || u.campaignType || "",
                    raw: u,
                })),
            );
        }

        if (Array.isArray(meeting) && meeting.length) {
            result.push(
                ...meeting.map((u: any) => ({
                    type: "meeting",
                    id: String(u.meetingId || u.uuid || u._id || u.id),
                    title: u.name || "",
                    subtitle: u.hostName || u.meetingType || "",
                    raw: u,
                })),
            );
        }

        if (Array.isArray(ivr) && ivr.length) {
            result.push(
                ...ivr.map((u: any) => ({
                    type: "ivr",
                    id: String(u.uuid || u._id || u.id),
                    title: u.name || "",
                    subtitle: u.extension || "",
                    raw: u,
                })),
            );
        }

        if (Array.isArray(department) && department.length) {
            result.push(
                ...department.map((u: any) => ({
                    type: "department",
                    id: String(u.uuid || u._id || u.id),
                    title: u.name || "",
                    subtitle: u.extension || u.description || "",
                    raw: u,
                })),
            );
        }

        if (Array.isArray(group) && group.length) {
            result.push(
                ...group.map((u: any) => ({
                    type: "group",
                    id: String(u.uuid || u.groupId || u._id || u.id),
                    title: u.name || "",
                    subtitle: `${u.leadCount ?? ""}`.trim(),
                    raw: u,
                })),
            );
        }

        return result.filter((item) => item.title);
    }

    private rankAndLimit(data: IGlobalSearchItem[], searchText: string, limit: number) {
        const query = searchText.toLowerCase();

        const score = (item: IGlobalSearchItem) => {
            let s = 0;
            const title = String(item.title || "").toLowerCase();
            const subtitle = String(item.subtitle || "").toLowerCase();

            if (title.startsWith(query)) s += 50;
            if (title.includes(query)) s += 30;
            if (subtitle.includes(query)) s += 10;

            if (item.type === "user") s += 5;
            if (item.type === "plan") s += 5;
            if (item.type === "card") s += 3;
            if (item.type === "company") s += 3;

            return s;
        };

        return data
            .map((d) => ({ ...d, score: score(d) }))
            .filter((d) => d.score > 0)
            .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
            .slice(0, limit);
    }

    private async runAllSearch(searchRequestObj: any) {
        const settled = await Promise.allSettled([
            this.searchUsers(searchRequestObj),
            this.searchPlan(searchRequestObj),
            this.searchQueue(searchRequestObj),
            this.searchCompany(searchRequestObj),
            this.searchCard(searchRequestObj),
            this.searchCampaign(searchRequestObj),
            this.searchMeetings(searchRequestObj),
            this.searchIVR(searchRequestObj),
            this.searchDepartment(searchRequestObj),
            this.searchLeadGroup(searchRequestObj),
        ]);

        const getValue = (index: number) =>
            settled[index].status === "fulfilled" ? settled[index].value : [];

        return {
            users: getValue(0),
            plans: getValue(1),
            queue: getValue(2),
            company: getValue(3),
            card: getValue(4),
            campaign: getValue(5),
            meeting: getValue(6),
            ivr: getValue(7),
            department: getValue(8),
            group: getValue(9),
        };
    }

    private async searchUsers(searchRequestObj: any) {
        const { searchText, company_uuid, limit } = searchRequestObj;
        const likeValue = `%${searchText}%`;

        return User.findAll({
            where: {
                company_uuid,
                status: "ACTIVE",
                [Op.or]: [
                    { first_name: { [Op.like]: likeValue } },
                    { last_name: { [Op.like]: likeValue } },
                    { email: { [Op.like]: likeValue } },
                    { phone: { [Op.like]: likeValue } },
                    Sequelize.where(
                        Sequelize.fn(
                            "concat",
                            Sequelize.col("first_name"),
                            " ",
                            Sequelize.col("last_name"),
                        ),
                        { [Op.like]: likeValue },
                    ),
                ],
            },
            attributes: ["uuid", "first_name", "last_name", "email", "phone"],
            limit,
        });
    }

    private async searchCompany(searchRequestObj: any) {
        const { searchText, company_uuid, limit } = searchRequestObj;
        const likeValue = `%${searchText}%`;

        return Company.findAll({
            where: {
                uuid: company_uuid,
                [Op.or]: [{ name: { [Op.like]: likeValue } }],
            },
            attributes: ["uuid", "name", "db_name"],
            limit,
        });
    }

    private async searchPlan(searchRequestObj: any) {
        const { searchText, limit } = searchRequestObj;
        const likeValue = `%${searchText}%`;

        return Plan.findAll({
            where: {
                status: "A",
                [Op.or]: [
                    { plan_name: { [Op.like]: likeValue } },
                    { description: { [Op.like]: likeValue } },
                ],
            },
            attributes: ["uuid", "plan_name", "features"],
            limit,
        });
    }

    private async searchQueue(searchRequestObj: any) {
        const { searchText, company_uuid, limit } = searchRequestObj;
        const escapedSearchText = String(searchText || "").replace(
            /[.*+?^${}()|[\]\\]/g,
            "\\$&",
        );
        const regex = new RegExp(escapedSearchText, "i");

        const rows = await QueueModel.find({
            company_uuid,
            $or: [
                { name: regex },
                { extension: regex },
                { type: regex },
            ],
        })
            .select("_id name extension manager members domain type script_type")
            .limit(limit)
            .lean();

        return rows.map((queue: any) => ({
            ...queue,
            uuid: String(queue?._id || ""),
        }));
    }

    private async searchCard(searchRequestObj: any) {
        const { searchText, company_uuid, limit } = searchRequestObj;
        const likeValue = `%${searchText}%`;

        return Card.findAll({
            where: {
                company_uuid,
                [Op.or]: [
                    Sequelize.where(
                        Sequelize.cast(Sequelize.col("last4"), "CHAR"),
                        { [Op.like]: likeValue },
                    ),
                    { brand: { [Op.like]: likeValue } },
                ],
            },
            attributes: [
                "uuid",
                "last4",
                "exp_month",
                "exp_year",
                "brand",
                "is_primary",
            ],
            limit,
        });
    }

    private async searchCampaign(searchRequestObj: any) {
        const { searchText, limit, userData } = searchRequestObj;

        try {
            const campaignApiResponse = await CampaignApiService.callCampaignApi(
                "list",
                "POST",
                {
                    page: 1,
                    limit,
                    search: searchText,
                },
                userData,
            );

            return this.extractRows(campaignApiResponse?.data);
        } catch (error) {
            return [];
        }
    }

    private async searchMeetings(searchRequestObj: any) {
        const { searchText, limit, userData } = searchRequestObj;

        try {
            const videoApiResponse = await VideoApiService.callVideoApi(
                "meeting/listing",
                "POST",
                {
                    page: 1,
                    limit,
                    search: searchText,
                },
                userData,
            );

            return this.extractRows(videoApiResponse?.data);
        } catch (error) {
            return [];
        }
    }

    private async searchIVR(searchRequestObj: any) {
        const { searchText, db_name, limit, userData } = searchRequestObj;
        if (!db_name) return [];

        try {
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                "ivr/listing",
                "POST",
                {
                    page: 1,
                    limit,
                    search: searchText,
                },
                userData,
            );

            return this.extractRows(tenantApiResponse?.data);
        } catch (error) {
            return [];
        }
    }

    private async searchDepartment(searchRequestObj: any) {
        const { searchText, db_name, limit, userData } = searchRequestObj;
        if (!db_name) return [];

        try {
            const tenantApiResponse = await TenantApiService.callTenantApi(
                db_name,
                "department/listing",
                "POST",
                {
                    page: 1,
                    limit,
                    search: searchText,
                },
                userData,
            );

            return this.extractRows(tenantApiResponse?.data);
        } catch (error) {
            return [];
        }
    }

    private async searchLeadGroup(searchRequestObj: any) {
        const { searchText, limit, userData } = searchRequestObj;

        try {
            const campaignApiResponse = await CampaignApiService.callCampaignApi(
                "group/list",
                "POST",
                {
                    page: 1,
                    limit,
                    search: searchText,
                },
                userData,
            );

            return this.extractRows(campaignApiResponse?.data);
        } catch (error) {
            return [];
        }
    }

    private extractRows(payload: any): any[] {
        if (Array.isArray(payload)) return payload;
        if (Array.isArray(payload?.data?.result?.rows)) return payload.data.result.rows;
        if (Array.isArray(payload?.data?.result)) return payload.data.result;
        if (Array.isArray(payload?.result?.rows)) return payload.result.rows;
        if (Array.isArray(payload?.result)) return payload.result;
        if (Array.isArray(payload?.rows)) return payload.rows;
        return [];
    }

    private normalizeSearchText(searchText: string) {
        const normalizedValue = String(searchText || "").trim().replace(/^\++/, "");
        return normalizedValue;
    }
}
