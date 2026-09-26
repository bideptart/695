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
const BaseController_1 = __importDefault(require("./BaseController"));
const Card_1 = __importDefault(require("../models/Card"));
const Company_1 = __importDefault(require("../models/Company"));
const Plan_1 = __importDefault(require("../models/Plan"));
const QueueModel_1 = __importDefault(require("../models/QueueModel"));
const User_1 = __importDefault(require("../models/User"));
const globalResponse_1 = __importDefault(require("../responses/globalResponse"));
const CampaignApiService_1 = require("../services/CampaignApiService");
const TenantApiService_1 = require("../services/TenantApiService");
const VideoApiService_1 = require("../services/VideoApiService");
const sequelize_1 = require("sequelize");
class GlobalController extends BaseController_1.default {
    constructor() {
        super(...arguments);
        this.search = (req, res) => __awaiter(this, void 0, void 0, function* () {
            try {
                const response = yield this.globalSearch(req.body, req.auth);
                return this.sendSuccess(res, globalResponse_1.default.SUCCESS, response, 200);
            }
            catch (error) {
                return this.sendError(res, (error === null || error === void 0 ? void 0 : error.message) || "Global search failed", null, 422);
            }
        });
    }
    globalSearch(requestData, userData) {
        return __awaiter(this, void 0, void 0, function* () {
            const q = this.normalizeSearchText(requestData === null || requestData === void 0 ? void 0 : requestData.searchText);
            if (!q || q.length < 2) {
                throw new Error("Search must be at least 2 characters");
            }
            const responseLimit = Math.min(Number(requestData === null || requestData === void 0 ? void 0 : requestData.limit) || 20, 50);
            const perSourceLimit = Math.min(Math.max(responseLimit, 2), 5);
            const searchRequestObj = {
                searchText: q,
                company_uuid: userData === null || userData === void 0 ? void 0 : userData.company_uuid,
                db_name: userData === null || userData === void 0 ? void 0 : userData.db_name,
                limit: perSourceLimit,
                userData,
            };
            const searchQueryResult = yield this.runAllSearch(searchRequestObj);
            const normalized = this.normalizeResults(searchQueryResult);
            const finalResults = this.rankAndLimit(normalized, q, responseLimit);
            return {
                query: q,
                total: finalResults.length,
                results: finalResults,
            };
        });
    }
    normalizeResults({ users = [], plans = [], queue = [], company = [], card = [], campaign = [], meeting = [], ivr = [], department = [], group = [], }) {
        const result = [];
        if (Array.isArray(users) && users.length) {
            result.push(...users.map((u) => ({
                type: "user",
                id: String(u.uuid),
                title: `${u.first_name || ""} ${u.last_name || ""}`.trim(),
                subtitle: u.email || u.phone || "",
                raw: u,
            })));
        }
        if (Array.isArray(plans) && plans.length) {
            result.push(...plans.map((u) => ({
                type: "plan",
                id: String(u.uuid),
                title: u.plan_name || "",
                raw: u,
            })));
        }
        if (Array.isArray(queue) && queue.length) {
            result.push(...queue.map((u) => ({
                type: "queue",
                id: String(u.uuid),
                title: u.name || "",
                subtitle: u.extension || "",
                raw: u,
            })));
        }
        if (Array.isArray(company) && company.length) {
            result.push(...company.map((u) => ({
                type: "company",
                id: String(u.uuid),
                title: u.name || "",
                subtitle: u.db_name || "",
                raw: u,
            })));
        }
        if (Array.isArray(card) && card.length) {
            result.push(...card.map((u) => ({
                type: "card",
                id: String(u.uuid),
                title: u.last4 ? `Card ending ${u.last4}` : u.brand || "Card",
                subtitle: u.brand || "",
                raw: u,
            })));
        }
        if (Array.isArray(campaign) && campaign.length) {
            result.push(...campaign.map((u) => ({
                type: "campaign",
                id: String(u.campaignId || u.uuid || u._id || u.id),
                title: u.name || "",
                subtitle: u.campaignStatus || u.campaignType || "",
                raw: u,
            })));
        }
        if (Array.isArray(meeting) && meeting.length) {
            result.push(...meeting.map((u) => ({
                type: "meeting",
                id: String(u.meetingId || u.uuid || u._id || u.id),
                title: u.name || "",
                subtitle: u.hostName || u.meetingType || "",
                raw: u,
            })));
        }
        if (Array.isArray(ivr) && ivr.length) {
            result.push(...ivr.map((u) => ({
                type: "ivr",
                id: String(u.uuid || u._id || u.id),
                title: u.name || "",
                subtitle: u.extension || "",
                raw: u,
            })));
        }
        if (Array.isArray(department) && department.length) {
            result.push(...department.map((u) => ({
                type: "department",
                id: String(u.uuid || u._id || u.id),
                title: u.name || "",
                subtitle: u.extension || u.description || "",
                raw: u,
            })));
        }
        if (Array.isArray(group) && group.length) {
            result.push(...group.map((u) => {
                var _a;
                return ({
                    type: "group",
                    id: String(u.uuid || u.groupId || u._id || u.id),
                    title: u.name || "",
                    subtitle: `${(_a = u.leadCount) !== null && _a !== void 0 ? _a : ""}`.trim(),
                    raw: u,
                });
            }));
        }
        return result.filter((item) => item.title);
    }
    rankAndLimit(data, searchText, limit) {
        const query = searchText.toLowerCase();
        const score = (item) => {
            let s = 0;
            const title = String(item.title || "").toLowerCase();
            const subtitle = String(item.subtitle || "").toLowerCase();
            if (title.startsWith(query))
                s += 50;
            if (title.includes(query))
                s += 30;
            if (subtitle.includes(query))
                s += 10;
            if (item.type === "user")
                s += 5;
            if (item.type === "plan")
                s += 5;
            if (item.type === "card")
                s += 3;
            if (item.type === "company")
                s += 3;
            return s;
        };
        return data
            .map((d) => (Object.assign(Object.assign({}, d), { score: score(d) })))
            .filter((d) => d.score > 0)
            .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
            .slice(0, limit);
    }
    runAllSearch(searchRequestObj) {
        return __awaiter(this, void 0, void 0, function* () {
            const settled = yield Promise.allSettled([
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
            const getValue = (index) => settled[index].status === "fulfilled" ? settled[index].value : [];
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
        });
    }
    searchUsers(searchRequestObj) {
        return __awaiter(this, void 0, void 0, function* () {
            const { searchText, company_uuid, limit } = searchRequestObj;
            const likeValue = `%${searchText}%`;
            return User_1.default.findAll({
                where: {
                    company_uuid,
                    status: "ACTIVE",
                    [sequelize_1.Op.or]: [
                        { first_name: { [sequelize_1.Op.like]: likeValue } },
                        { last_name: { [sequelize_1.Op.like]: likeValue } },
                        { email: { [sequelize_1.Op.like]: likeValue } },
                        { phone: { [sequelize_1.Op.like]: likeValue } },
                        sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn("concat", sequelize_1.Sequelize.col("first_name"), " ", sequelize_1.Sequelize.col("last_name")), { [sequelize_1.Op.like]: likeValue }),
                    ],
                },
                attributes: ["uuid", "first_name", "last_name", "email", "phone"],
                limit,
            });
        });
    }
    searchCompany(searchRequestObj) {
        return __awaiter(this, void 0, void 0, function* () {
            const { searchText, company_uuid, limit } = searchRequestObj;
            const likeValue = `%${searchText}%`;
            return Company_1.default.findAll({
                where: {
                    uuid: company_uuid,
                    [sequelize_1.Op.or]: [{ name: { [sequelize_1.Op.like]: likeValue } }],
                },
                attributes: ["uuid", "name", "db_name"],
                limit,
            });
        });
    }
    searchPlan(searchRequestObj) {
        return __awaiter(this, void 0, void 0, function* () {
            const { searchText, limit } = searchRequestObj;
            const likeValue = `%${searchText}%`;
            return Plan_1.default.findAll({
                where: {
                    status: "A",
                    [sequelize_1.Op.or]: [
                        { plan_name: { [sequelize_1.Op.like]: likeValue } },
                        { description: { [sequelize_1.Op.like]: likeValue } },
                    ],
                },
                attributes: ["uuid", "plan_name", "features"],
                limit,
            });
        });
    }
    searchQueue(searchRequestObj) {
        return __awaiter(this, void 0, void 0, function* () {
            const { searchText, company_uuid, limit } = searchRequestObj;
            const escapedSearchText = String(searchText || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            const regex = new RegExp(escapedSearchText, "i");
            const rows = yield QueueModel_1.default.find({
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
            return rows.map((queue) => (Object.assign(Object.assign({}, queue), { uuid: String((queue === null || queue === void 0 ? void 0 : queue._id) || "") })));
        });
    }
    searchCard(searchRequestObj) {
        return __awaiter(this, void 0, void 0, function* () {
            const { searchText, company_uuid, limit } = searchRequestObj;
            const likeValue = `%${searchText}%`;
            return Card_1.default.findAll({
                where: {
                    company_uuid,
                    [sequelize_1.Op.or]: [
                        sequelize_1.Sequelize.where(sequelize_1.Sequelize.cast(sequelize_1.Sequelize.col("last4"), "CHAR"), { [sequelize_1.Op.like]: likeValue }),
                        { brand: { [sequelize_1.Op.like]: likeValue } },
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
        });
    }
    searchCampaign(searchRequestObj) {
        return __awaiter(this, void 0, void 0, function* () {
            const { searchText, limit, userData } = searchRequestObj;
            try {
                const campaignApiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("list", "POST", {
                    page: 1,
                    limit,
                    search: searchText,
                }, userData);
                return this.extractRows(campaignApiResponse === null || campaignApiResponse === void 0 ? void 0 : campaignApiResponse.data);
            }
            catch (error) {
                return [];
            }
        });
    }
    searchMeetings(searchRequestObj) {
        return __awaiter(this, void 0, void 0, function* () {
            const { searchText, limit, userData } = searchRequestObj;
            try {
                const videoApiResponse = yield VideoApiService_1.VideoApiService.callVideoApi("meeting/listing", "POST", {
                    page: 1,
                    limit,
                    search: searchText,
                }, userData);
                return this.extractRows(videoApiResponse === null || videoApiResponse === void 0 ? void 0 : videoApiResponse.data);
            }
            catch (error) {
                return [];
            }
        });
    }
    searchIVR(searchRequestObj) {
        return __awaiter(this, void 0, void 0, function* () {
            const { searchText, db_name, limit, userData } = searchRequestObj;
            if (!db_name)
                return [];
            try {
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "ivr/listing", "POST", {
                    page: 1,
                    limit,
                    search: searchText,
                }, userData);
                return this.extractRows(tenantApiResponse === null || tenantApiResponse === void 0 ? void 0 : tenantApiResponse.data);
            }
            catch (error) {
                return [];
            }
        });
    }
    searchDepartment(searchRequestObj) {
        return __awaiter(this, void 0, void 0, function* () {
            const { searchText, db_name, limit, userData } = searchRequestObj;
            if (!db_name)
                return [];
            try {
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "department/listing", "POST", {
                    page: 1,
                    limit,
                    search: searchText,
                }, userData);
                return this.extractRows(tenantApiResponse === null || tenantApiResponse === void 0 ? void 0 : tenantApiResponse.data);
            }
            catch (error) {
                return [];
            }
        });
    }
    searchLeadGroup(searchRequestObj) {
        return __awaiter(this, void 0, void 0, function* () {
            const { searchText, limit, userData } = searchRequestObj;
            try {
                const campaignApiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("group/list", "POST", {
                    page: 1,
                    limit,
                    search: searchText,
                }, userData);
                return this.extractRows(campaignApiResponse === null || campaignApiResponse === void 0 ? void 0 : campaignApiResponse.data);
            }
            catch (error) {
                return [];
            }
        });
    }
    extractRows(payload) {
        var _a, _b, _c, _d;
        if (Array.isArray(payload))
            return payload;
        if (Array.isArray((_b = (_a = payload === null || payload === void 0 ? void 0 : payload.data) === null || _a === void 0 ? void 0 : _a.result) === null || _b === void 0 ? void 0 : _b.rows))
            return payload.data.result.rows;
        if (Array.isArray((_c = payload === null || payload === void 0 ? void 0 : payload.data) === null || _c === void 0 ? void 0 : _c.result))
            return payload.data.result;
        if (Array.isArray((_d = payload === null || payload === void 0 ? void 0 : payload.result) === null || _d === void 0 ? void 0 : _d.rows))
            return payload.result.rows;
        if (Array.isArray(payload === null || payload === void 0 ? void 0 : payload.result))
            return payload.result;
        if (Array.isArray(payload === null || payload === void 0 ? void 0 : payload.rows))
            return payload.rows;
        return [];
    }
    normalizeSearchText(searchText) {
        const normalizedValue = String(searchText || "").trim().replace(/^\++/, "");
        return normalizedValue;
    }
}
exports.default = GlobalController;
