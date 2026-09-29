{
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || function (mod) {
    if (mod && mod.__esModule) return mod;
    var result = {};
    if (mod != null) for (var k in mod) if (k !== "default" && Object.prototype.hasOwnProperty.call(mod, k)) __createBinding(result, mod, k);
    __setModuleDefault(result, mod);
    return result;
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.LeadRepository = void 0;
const HttpException_1 = __webpack_require__(/*! @/utils/HttpException */ "./src/utils/HttpException.ts");
const mongoose_1 = __importStar(__webpack_require__(/*! mongoose */ "mongoose"));
const BaseTenantRepository_1 = __webpack_require__(/*! ./BaseTenantRepository */ "./src/repositories/BaseTenantRepository.ts");
const csv_parser_1 = __importDefault(__webpack_require__(/*! csv-parser */ "csv-parser"));
const xlsx_1 = __importDefault(__webpack_require__(/*! xlsx */ "xlsx"));
const fs = __importStar(__webpack_require__(/*! fs */ "fs"));
const stream_1 = __webpack_require__(/*! stream */ "stream");
const path_1 = __importDefault(__webpack_require__(/*! path */ "path"));
const CommonHelper_1 = __importDefault(__webpack_require__(/*! @/helpers/CommonHelper */ "./src/helpers/CommonHelper.ts"));
const queues_1 = __webpack_require__(/*! @/queues */ "./src/queues/index.ts");
const jobOptions_1 = __webpack_require__(/*! @/queues/jobOptions */ "./src/queues/jobOptions.ts");
const redis_1 = __webpack_require__(/*! @/config/redis */ "./src/config/redis.ts");
const CRMApiService_1 = __webpack_require__(/*! @/services/CRMApiService */ "./src/services/CRMApiService.ts");
const DatabaseManager_1 = __importDefault(__webpack_require__(/*! @/config/DatabaseManager */ "./src/config/DatabaseManager.ts"));
const NatsController_1 = __webpack_require__(/*! @/nats/NatsController */ "./src/nats/NatsController.ts");
/* helpers/SkillRouting (tsc output of campaign-api 6171476, inlined: the bundle has no module for it) */
const SkillRouting_1 = (() => {
    const exports = {};
/**
 * Skill routing for outbound campaigns: the pure rules, with no database in
 * them, so they can be proven on their own and inlined into the production
 * bundle unchanged.
 *
 * Two layers, the way every reference product with skills works:
 *
 *   1. The TEAM layer. A campaign carries `settings.routing` in exactly the
 *      shape a queue does (one requirement row per category, a bar in stars,
 *      an order). The campaign save copies it onto the campaign's own queue,
 *      so the queue's agent service evaluates it with no change of its own.
 *
 *   2. The RECORD layer. A lead may name ONE skill (a `skill` column on the
 *      upload, a skill or language name, resolved to `required_skill_id` at
 *      import). In preview a person only sees leads they can take; in
 *      progressive and predictive the dialer only places a call when a free,
 *      on-duty member holds the skill, and the answered call carries the
 *      skill to the queue script so the picker requires it on top of the
 *      team rows. A lead with an owner always goes to its owner, skill or not.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.skillMatchFilter = exports.skillMatchFromWebhook = exports.SKILL_MATCH_VALUES = exports.skillCoverage = exports.waitingForSkill = exports.leadIsCovered = exports.dialableSkillClause = exports.coverableSkillIds = exports.unknownSkillMessage = exports.resolveSkillName = exports.skillCatalogueIndex = exports.uploadHeadersAccepted = exports.SKILL_COLUMN = exports.previewSkillClause = exports.skillAlternatives = exports.heldSkillIds = exports.barForSkill = exports.withCampaignRouting = exports.EMPTY_ROUTING = exports.normaliseRouting = exports.clampStars = exports.clean = void 0;
const RELAX_TO = ["never", "one_star", "drop", "one_star_then_drop", "ladder"];
const MAX_ROWS = 10;
const clean = (value) => String(value ?? "").trim();
exports.clean = clean;
const lower = (value) => (0, exports.clean)(value).toLowerCase();
const uniqueIds = (values) => {
    const out = [];
    for (const value of Array.isArray(values) ? values : []) {
        const id = (0, exports.clean)(value);
        if (id && !out.includes(id))
            out.push(id);
    }
    return out;
};
function clampStars(value, fallback = 1) {
    const n = Math.round(Number(value));
    return Number.isFinite(n) && n >= 1 && n <= 5 ? n : fallback;
}
exports.clampStars = clampStars;
/* ------------------------------------------------------------------ */
/* Team layer: the campaign's requirement rows                          */
/* ------------------------------------------------------------------ */
function normaliseRow(input) {
    const skill_ids = uniqueIds(input?.skill_ids ?? input?.skills);
    if (!skill_ids.length)
        return null;
    const relaxTo = lower(input?.relax?.to);
    return {
        category_id: (0, exports.clean)(input?.category_id),
        category_name: (0, exports.clean)(input?.category_name).slice(0, 50),
        skill_ids,
        min_stars: clampStars(input?.min_stars, 1),
        match: upperMatch(input?.match, "ANY"),
        weight: clampStars(input?.weight, 1),
        relax: {
            after_seconds: Math.max(0, Math.min(3600, Math.round(Number(input?.relax?.after_seconds)) || 0)),
            to: RELAX_TO.includes(relaxTo) ? relaxTo : "never",
        },
    };
}
function upperMatch(value, fallback) {
    const v = (0, exports.clean)(value).toUpperCase();
    return v === "ALL" || v === "ANY" ? v : fallback;
}
/**
 * The routing block as stored: rows first, and the flat copy
 * (required_skills / min_stars / evaluation) an older picker reads, derived
 * from the rows when the caller did not send it. Null when nothing is asked.
 */
function normaliseRouting(input) {
    if (!input || typeof input !== "object")
        return null;
    const requirements = (Array.isArray(input.requirements) ? input.requirements : [])
        .map(normaliseRow)
        .filter((row) => Boolean(row))
        .slice(0, MAX_ROWS);
    const flat = uniqueIds(input.required_skills);
    const required_skills = flat.length ? flat : uniqueIds(requirements.flatMap((row) => row.skill_ids));
    if (!required_skills.length && !requirements.length)
        return null;
    const lowestRowBar = requirements.length ? Math.min(...requirements.map((row) => row.min_stars)) : 1;
    const order = lower(input.order) === "fair" ? "fair" : "best_first";
    return {
        required_skills,
        min_stars: clampStars(input.min_stars, lowestRowBar),
        evaluation: upperMatch(input.evaluation, "ALL"),
        requirements,
        order,
    };
}
exports.normaliseRouting = normaliseRouting;
/** What the campaign's queue stores when nothing is asked for. */
exports.EMPTY_ROUTING = {
    required_skills: [],
    min_stars: 1,
    evaluation: "ALL",
    requirements: [],
    order: "best_first",
};
/**
 * The campaign queue's settings with the campaign's routing mirrored onto
 * them. `routingInput` undefined means the caller did not send the block
 * (an older website): the queue keeps whatever it had. Anything else is the
 * new truth; keys the queue alone owns (priority) are kept.
 */
function withCampaignRouting(queueSettings, routingInput) {
    const base = queueSettings && typeof queueSettings === "object" ? queueSettings : {};
    if (routingInput === undefined)
        return base;
    const existing = base.routing && typeof base.routing === "object" ? base.routing : {};
    const routing = normaliseRouting(routingInput) || exports.EMPTY_ROUTING;
    return { ...base, routing: { ...existing, ...routing } };
}
exports.withCampaignRouting = withCampaignRouting;
/* ------------------------------------------------------------------ */
/* Record layer: the bar a lead's skill is held to                       */
/* ------------------------------------------------------------------ */
/**
 * The stars a person needs on one skill for this campaign: the bar of the
 * row that names the skill (the lowest, when several do), else the flat
 * minimum when the flat list names it, else one star.
 */
function barForSkill(routing, skillId) {
    const id = (0, exports.clean)(skillId);
    if (!id || !routing)
        return 1;
    const bars = (routing.requirements || []).filter((row) => row.skill_ids.includes(id)).map((row) => clampStars(row.min_stars, 1));
    if (bars.length)
        return Math.min(...bars);
    if ((routing.required_skills || []).includes(id))
        return clampStars(routing.min_stars, 1);
    return 1;
}
exports.barForSkill = barForSkill;
/** The skills, of those rated, this person holds at the campaign's bar. */
function heldSkillIds(rated, routing) {
    const out = [];
    for (const entry of Array.isArray(rated) ? rated : []) {
        const id = (0, exports.clean)(entry?.skill_id);
        if (!id)
            continue;
        if ((Number(entry?.stars) || 0) >= barForSkill(routing, id) && !out.includes(id))
            out.push(id);
    }
    return out;
}
exports.heldSkillIds = heldSkillIds;
/**
 * "Names no skill, or one of these": spelled out as three alternatives -
 * `null` (which also matches a lead made before the field existed), the
 * empty string, and the held set - rather than one `$in: [null, ...]`, so
 * the clause reads the same to the database and to a reviewer.
 */
function skillAlternatives(skillIds) {
    const ids = uniqueIds(skillIds);
    const out = [{ required_skill_id: null }, { required_skill_id: "" }];
    if (ids.length)
        out.push({ required_skill_id: { $in: ids } });
    return out;
}
exports.skillAlternatives = skillAlternatives;
/**
 * Preview: the leads this person may be handed. Leads that name no skill,
 * leads whose skill they hold at the bar, and - before any skill - leads
 * that are theirs already (assigned to them, or owned by their extension).
 */
function previewSkillClause(input) {
    const or = skillAlternatives(input.heldSkillIds);
    const userUuid = (0, exports.clean)(input.userUuid);
    if (userUuid)
        or.push({ assignedTo: userUuid });
    const extension = (0, exports.clean)(input.extension);
    if (extension)
        or.push({ ownerExtension: extension });
    return { $or: or };
}
exports.previewSkillClause = previewSkillClause;
/* ------------------------------------------------------------------ */
/* Import: the skill column                                              */
/* ------------------------------------------------------------------ */
exports.SKILL_COLUMN = "skill";
/** The upload's headers are the fixed list, with or without a trailing `skill`. */
function uploadHeadersAccepted(headers, allowed) {
    const list = Array.isArray(headers) ? headers.map((h) => String(h)) : [];
    const sameStart = list.length >= allowed.length && allowed.every((column, i) => list[i] === column);
    if (!sameStart)
        return false;
    if (list.length === allowed.length)
        return true;
    return list.length === allowed.length + 1 && list[allowed.length] === exports.SKILL_COLUMN;
}
exports.uploadHeadersAccepted = uploadHeadersAccepted;
/**
 * Name -> skill, case-insensitive. A language skill's code ("es") counts
 * too, so a list that says "es" and one that says "Spanish" both resolve.
 */
function skillCatalogueIndex(skills) {
    const index = new Map();
    for (const skill of Array.isArray(skills) ? skills : []) {
        const skill_id = (0, exports.clean)(skill?._id);
        const name = (0, exports.clean)(skill?.name);
        if (!skill_id || !name)
            continue;
        const ref = { skill_id, name };
        index.set(name.toLowerCase(), ref);
        const code = lower(skill?.code);
        if (code && !index.has(code))
            index.set(code, ref);
    }
    return index;
}
exports.skillCatalogueIndex = skillCatalogueIndex;
function resolveSkillName(index, raw) {
    const key = lower(raw);
    if (!key)
        return null;
    return index.get(key) || null;
}
exports.resolveSkillName = resolveSkillName;
function unknownSkillMessage(name, rowNumber) {
    return `Unknown skill "${(0, exports.clean)(name)}" in row ${rowNumber}`;
}
exports.unknownSkillMessage = unknownSkillMessage;
/** Skills some idle member holds at the bar right now. */
function coverableSkillIds(agents, skillsByMember, routing) {
    const out = new Set();
    for (const agent of Array.isArray(agents) ? agents : []) {
        if ((0, exports.clean)(agent?.duty) !== "idle")
            continue;
        const userUuid = (0, exports.clean)(agent?.userUuid);
        if (!userUuid)
            continue;
        for (const id of heldSkillIds(skillsByMember?.get(userUuid), routing))
            out.add(id);
    }
    return out;
}
exports.coverableSkillIds = coverableSkillIds;
/** The claim query's clause: leads naming no skill, or one somebody free holds. */
function dialableSkillClause(coverable) {
    return { $or: skillAlternatives(Array.from(coverable)) };
}
exports.dialableSkillClause = dialableSkillClause;
/** The same rule for one lead already in hand. */
function leadIsCovered(lead, coverable) {
    const id = (0, exports.clean)(lead?.required_skill_id);
    return !id || coverable.has(id);
}
exports.leadIsCovered = leadIsCovered;
/** For the board: the skills whose leads are waiting because nobody free holds them. */
function waitingForSkill(groups, coverable) {
    return (Array.isArray(groups) ? groups : [])
        .map((group) => ({ skill_id: (0, exports.clean)(group?.skill_id), name: (0, exports.clean)(group?.name), leads: Number(group?.leads) || 0 }))
        .filter((group) => group.skill_id && group.leads > 0 && !coverable.has(group.skill_id))
        .sort((a, b) => b.leads - a.leads || a.name.localeCompare(b.name));
}
exports.waitingForSkill = waitingForSkill;
/* ------------------------------------------------------------------ */
/* The coverage report                                                    */
/* ------------------------------------------------------------------ */
/**
 * Per skill named by an open lead: how many leads, how many team members
 * hold it at the bar; and the leads nobody on the team can take at all.
 */
function skillCoverage(groups, memberSkills, routing) {
    const holders = new Map();
    for (const rated of memberSkills ? memberSkills.values() : []) {
        for (const id of heldSkillIds(rated, routing))
            holders.set(id, (holders.get(id) || 0) + 1);
    }
    const leads_by_skill = [];
    let uncoverable = 0;
    for (const group of Array.isArray(groups) ? groups : []) {
        const skill_id = (0, exports.clean)(group?.skill_id);
        const leads = Number(group?.leads) || 0;
        if (!skill_id || leads <= 0)
            continue;
        const members_holding = holders.get(skill_id) || 0;
        if (!members_holding)
            uncoverable += leads;
        leads_by_skill.push({ skill_id, name: (0, exports.clean)(group?.name) || skill_id, leads, members_holding });
    }
    leads_by_skill.sort((a, b) => b.leads - a.leads || a.name.localeCompare(b.name));
    return { leads_by_skill, uncoverable };
}
exports.skillCoverage = skillCoverage;
exports.SKILL_MATCH_VALUES = ["matched", "relaxed", "none"];
const truthy = (value) => value === true || ["true", "1", "yes"].includes(lower(value));
/**
 * What the queue's routing record says about the lead's skill on this call:
 * "matched" when the caller's skill was held at the bar, "relaxed" when the
 * requirement had been set aside, waived or dropped before a person was
 * found, "none" when the record names no caller skill. Null when the
 * report carries no record at all (a call that never reached the queue, or
 * an event manager that does not forward the stamps yet), so an earlier
 * verdict is never overwritten by silence.
 *
 * Accepts the record as `routing` / `call_flow` (object or JSON text, the
 * shape cdr-ingest stores) or as the flat channel variables
 * (cc_route_caller_skill, cc_route_waived, cc_route_caller_waived,
 * cc_route_dropped).
 */
function skillMatchFromWebhook(payload) {
    if (!payload || typeof payload !== "object")
        return null;
    let record = payload.routing ?? payload.routing_record ?? payload.call_flow ?? null;
    if (typeof record === "string") {
        try {
            record = JSON.parse(record);
        }
        catch {
            record = null;
        }
    }
    if (record && typeof record === "object") {
        const caller = Array.isArray(record.caller) ? record.caller.filter((s) => (0, exports.clean)(s)) : [];
        if (!caller.length)
            return "none";
        return truthy(record.caller_waived) || truthy(record.waived) || truthy(record.dropped) ? "relaxed" : "matched";
    }
    if (payload.cc_route_caller_skill !== undefined || payload.cc_route_polls !== undefined) {
        const caller = String(payload.cc_route_caller_skill ?? "").split("|").filter((s) => (0, exports.clean)(s));
        if (!caller.length)
            return "none";
        return truthy(payload.cc_route_caller_waived) || truthy(payload.cc_route_waived) || truthy(payload.cc_route_dropped) ? "relaxed" : "matched";
    }
    return null;
}
exports.skillMatchFromWebhook = skillMatchFromWebhook;
/** The call log's filter clause for filters[{key: "skill_match", value}]. Empty for an unknown value. */
function skillMatchFilter(value) {
    const want = lower(value) === "no_skill" ? "none" : lower(value);
    if (want === "none")
        return { required_skill_id: { $in: [null, ""] } };
    if (want === "matched" || want === "relaxed")
        return { required_skill_id: { $nin: [null, ""] }, skillMatch: want };
    return {};
}
exports.skillMatchFilter = skillMatchFilter;

    return exports;
})();
class LeadRepository extends BaseTenantRepository_1.BaseTenantRepository {
    static UPLOAD_NAME_MAX_LENGTH = 50;
    static EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    static escapeRegex(value) {
        return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
    static sanitizeUploadName(value) {
        return String(value ?? "")
            .trim()
            .slice(0, LeadRepository.UPLOAD_NAME_MAX_LENGTH);
    }
    static sanitizeUploadEmail(value) {
        const normalizedEmail = String(value ?? "").trim();
        return LeadRepository.EMAIL_REGEX.test(normalizedEmail) ? normalizedEmail : "";
    }
    static normalizeUploadedLeadRow(row, phone) {
        return {
            firstName: LeadRepository.sanitizeUploadName(row?.firstName),
            lastName: LeadRepository.sanitizeUploadName(row?.lastName),
            email: LeadRepository.sanitizeUploadEmail(row?.email),
            phone,
            /* The optional skill column, resolved to a skill id later in the
               batch; and the file's line number, for the error that names it. */
            skill: LeadRepository.sanitizeUploadName(row?.skill),
            rowNumber: Number(row?.__row) || null,
            /* MCM_LEAD_FIELDS (7): every other column of the file, kept as text so the agent sees it on the call. */
            fields: Object.fromEntries(Object.entries(row || {}).filter(([k]) => k && !["firstName", "lastName", "email", "phone", "skill", "company", "__row"].includes(k)).slice(0, 20).map(([k, v]) => [String(k).trim().slice(0, 40), String(v ?? "").trim().slice(0, 200)]).filter(([k, v]) => k && v)),
        };
    }
    static normalizeGroupObjectIds(groupIds = []) {
        return Array.from(new Set((groupIds || [])
            .map((id) => String(id))
            .filter((id) => mongoose_1.default.Types.ObjectId.isValid(id)))).map((id) => new mongoose_1.Types.ObjectId(id));
    }
    static buildGroupMetaFilter(groupIds = []) {
        const normalizedGroupIds = this.normalizeGroupObjectIds(groupIds);
        if (!normalizedGroupIds.length) {
            return {};
        }
        return { groupMeta: { $in: normalizedGroupIds } };
    }
    static extractGroupIds(groupMeta = []) {
        return Array.from(new Set((groupMeta || [])
            .filter(Boolean)
            .map((id) => String(id))
            .filter((id) => mongoose_1.default.Types.ObjectId.isValid(id))));
    }
    static buildGroupAuditUser(userData) {
        return {
            user_uuid: userData?.user_uuid ? String(userData.user_uuid) : null,
            company_uuid: userData?.company_uuid ? String(userData.company_uuid) : null,
            name: userData?.username ? String(userData.username) : null,
            extension: userData?.extension ? String(userData.extension) : null,
        };
    }
    static async syncGroupLeadCounts(ContactModel, contactGroupModel, companyUuid, groupIds, updatedBy) {
        const uniqueGroupIds = Array.from(new Set((groupIds || [])
            .map((id) => String(id))
            .filter((id) => mongoose_1.default.Types.ObjectId.isValid(id))));
        if (!uniqueGroupIds.length)
            return;
        const updates = await Promise.all(uniqueGroupIds.map(async (groupId) => {
            const groupObjectId = new mongoose_1.Types.ObjectId(groupId);
            const actualContactCount = await ContactModel.countDocuments({
                companyId: companyUuid,
                deletedAt: null,
                ...this.buildGroupMetaFilter([groupObjectId]),
            });
            const updateSet = { contactCount: actualContactCount };
            if (updatedBy) {
                updateSet.updatedBy = updatedBy;
            }
            return {
                updateOne: {
                    filter: { _id: groupObjectId },
                    update: { $set: updateSet },
                },
            };
        }));
        if (updates.length) {
            await contactGroupModel.bulkWrite(updates);
        }
    }
    static async leadList(requestData, userData) {
        try {
            const page = Number(requestData?.page) || 1;
            const limit = Number(requestData?.limit) || 25;
            const search = requestData?.search?.toString()?.trim() || "";
            const groupId = requestData?.groupId;
            const skip = (page - 1) * limit;
            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactModel = tenantDB.models.contact;
            const contactGroupModel = tenantDB.models.contact_group;
            const contactGroupCollectionName = contactGroupModel.collection.name;
            // 1. Precise Match Stage
            const matchStage = {
                companyId: String(userData?.company_uuid),
                deletedAt: null,
            };
            // Use a more targeted search if possible; $or with many regex can be slow
            if (search) {
                matchStage.$or = [
                    { "name.first": { $regex: search, $options: "i" } },
                    { "name.middle": { $regex: search, $options: "i" } },
                    { "name.last": { $regex: search, $options: "i" } },
                    { "contact.email": { $regex: search, $options: "i" } },
                    { "contact.phone": { $regex: search, $options: "i" } },
                ];
            }
            // Group based filter
            if (groupId) {
                const groupMetaFilter = this.buildGroupMetaFilter([groupId]);
                if (Object.keys(groupMetaFilter).length) {
                    matchStage.$and = [...(matchStage.$and || []), groupMetaFilter];
                }
            }
            // Optimized Pipeline
            const pipeline = [
                { $match: matchStage },
                {
                    $lookup: {
                        from: contactGroupCollectionName,
                        localField: "groupMeta",
                        foreignField: "_id",
                        as: "groups"
                    }
                },
                {
                    $facet: {
                        rows: [
                            { $sort: { created_at: -1 } },
                            { $skip: skip },
                            { $limit: limit },
                            // Project only necessary fields for the list to save memory
                            {
                                $project: {
                                    _id: 1,
                                    firstName: "$name.first",
                                    middleName: "$name.middle",
                                    lastName: "$name.last",
                                    email: "$contact.email",
                                    phone: "$contact.phone",
                                    company_uuid: "$companyId",
                                    groupId: "$groupMeta",
                                    title: "$profile.title",
                                    company: "$profile.company",
                                    website: "$profile.webpage",
                                    address: 1,
                                    socialMedia: "$social",
                                    fetchContactWhichCrm: "$crm.fetchContactWhichCrm",
                                    pushContactWhichCrm: "$crm.pushContactWhichCrm",
                                    createdAt: 1,
                                }
                            }
                        ],
                        total: [{ $count: "count" }],
                    },
                },
                {
                    $project: {
                        rows: 1,
                        total: { $ifNull: [{ $arrayElemAt: ["$total.count", 0] }, 0] },
                    },
                },
            ];
            // 3. Execution
            const [result] = await ContactModel.aggregate(pipeline);
            const rows = result?.rows || [];
            const total = result?.total || 0;
            return {
                rows,
                total,
                page,
                limit,
                totalPages: total > 0 ? Math.ceil(total / limit) : 0,
            };
        }
        catch (error) {
            if (error instanceof HttpException_1.HttpException)
                throw error;
            if (error instanceof Error) {
                throw new HttpException_1.HttpException(422, `${error.message}`);
            }
            throw new HttpException_1.HttpException(500, "Internal Server Error");
        }
    }
    static async updateLead(requestData, userData) {
        try {
            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactModel = tenantDB.models.contact;
            const contactGroupModel = tenantDB.models.contact_group;
            const isContactExist = await ContactModel.findOne({
                _id: new mongoose_1.default.Types.ObjectId(requestData.leadId),
                companyId: String(userData?.company_uuid),
                deletedAt: null,
            });
            if (!isContactExist) {
                throw Error(`contact lead ID does not exist.`);
            }
            const previousGroupIds = this.extractGroupIds(isContactExist?.groupMeta || []);
            const newGroupIds = (requestData?.groupId || [])
                .map(id => id.toString())
                .filter((id) => mongoose_1.default.Types.ObjectId.isValid(id));
            const updatedGroupIds = Array.from(new Set([...newGroupIds]));
            let phone = requestData.phone;
            if (phone) {
                const validated = await CommonHelper_1.default.sanitizePhoneNumber(phone, 1);
                if (validated?.message !== "Valid")
                    throw new Error("Invalid phone");
                phone = `+${validated.phoneNumber}`;
            }
            const updatePayload = {
                "name.first": requestData?.firstName,
                "name.middle": requestData?.middleName,
                "name.last": requestData?.lastName,
                "contact.email": requestData?.email,
                "contact.phone": phone,
                groupMeta: updatedGroupIds.map((id) => new mongoose_1.Types.ObjectId(id)),
                "profile.company": requestData?.company,
                "profile.webpage": requestData?.website,
                "profile.title": requestData?.title,
                "social.twitter": requestData?.twitter,
                "social.facebook": requestData?.facebook,
                "social.linkedin": requestData?.linkedin,
                "address.street": requestData?.street,
                "address.city": requestData?.city,
                "address.state": requestData?.state,
                "address.zipcode": requestData?.zipcode,
                "address.country": requestData?.country,
                "meta.updatedBy": [String(userData?.user_uuid)],
            };
            Object.keys(updatePayload).forEach(key => (updatePayload[key] === undefined || updatePayload[key] === null || Array.isArray(updatePayload[key]) && updatePayload[key].length === 0) &&
                delete updatePayload[key]);
            await ContactModel.findOneAndUpdate({
                _id: new mongoose_1.default.Types.ObjectId(requestData.leadId),
                companyId: String(userData?.company_uuid),
                deletedAt: null,
            }, { $set: updatePayload }, { returnDocument: "after" });
            await this.syncGroupLeadCounts(ContactModel, contactGroupModel, String(userData.company_uuid), [...previousGroupIds, ...updatedGroupIds]);
            return true;
        }
        catch (error) {
            throw new HttpException_1.HttpException(422, error.message);
        }
    }
    static async deleteLead(requestData, userData) {
        try {
            if (!requestData) {
                throw new HttpException_1.HttpException(422, `No data received.`);
            }
            if (!mongoose_1.Types.ObjectId.isValid(requestData?.leadId) && requestData?.leadId) {
                throw new HttpException_1.HttpException(422, `The provided contact ID is invalid.`);
            }
            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactModel = tenantDB.models.contact;
            const contactGroupModel = tenantDB.models.contact_group;
            if (requestData?.leadId && requestData?.leadId !== '') {
                const contactExists = await ContactModel.exists({
                    _id: requestData?.leadId,
                    companyId: String(userData.company_uuid),
                    deletedAt: null,
                });
                if (!contactExists) {
                    throw new HttpException_1.HttpException(404, `Lead does not exist.`);
                }
            }
            const deletedLead = await ContactModel.findOneAndUpdate({
                _id: new mongoose_1.Types.ObjectId(String(requestData?.leadId)),
                companyId: String(userData.company_uuid),
                deletedAt: null,
            }, {
                $set: { deletedAt: new Date() },
            }, { returnDocument: "after" });
            if (!deletedLead) {
                throw new HttpException_1.HttpException(404, 'Lead not found');
            }
            // Update lead count in group
            const groupIds = this.extractGroupIds(deletedLead.groupMeta || []);
            if (Array.isArray(groupIds) && groupIds.length > 0) {
                await this.syncGroupLeadCounts(ContactModel, contactGroupModel, String(userData.company_uuid), groupIds, this.buildGroupAuditUser(userData));
            }
        }
        catch (error) {
            throw new HttpException_1.HttpException(422, error.message);
        }
        return { messages: "Lead deleted successfully." };
    }
    static async addLeadCsvXlsx(requestData, userData) {
        const file = requestData.file;
        const groupId = requestData.body.groupId;
        const countryPrefix = requestData.body.countryPrefix;
        const strictCountryCode = CommonHelper_1.default.parseBooleanUploadOption(requestData.body.strictCountryCode);
        if (!file)
            throw new HttpException_1.HttpException(422, "File is required");
        const allowedColumns = ["firstName", "lastName", "email", "phone"];
        // ---------------- CHECK EXTENSION ----------------
        const name = file.originalname.toLowerCase();
        const isCSV = name.endsWith(".csv");
        const isXLSX = name.endsWith(".xlsx") || name.endsWith(".xls");
        if (!isCSV && !isXLSX) {
            throw new HttpException_1.HttpException(422, "Only CSV and XLSX formats are supported");
        }
        // Convert buffer properly
        const buffer = file.buffer?.data
            ? Buffer.from(file.buffer.data)
            : Buffer.from(file.buffer);
        // ---------------- VALIDATE FILE BEFORE QUEUE ----------------
        if (isCSV) {
            // Validate CSV headers
            await new Promise((resolve, reject) => {
                const stream = stream_1.Readable.from(buffer);
                stream
                    .pipe((0, csv_parser_1.default)())
                    .on("headers", (headers) => {
                    const isValid = (0, SkillRouting_1.uploadHeadersAccepted)(headers, allowedColumns);
                    if (!isValid) {
                        return reject(new HttpException_1.HttpException(422, `Invalid headers. Allowed: ${allowedColumns.join(", ")}, optionally followed by ${SkillRouting_1.SKILL_COLUMN}`));
                    }
                    resolve(true);
                })
                    .on("error", () => reject(new HttpException_1.HttpException(422, "CSV Parsing Error")));
            });
        }
        if (isXLSX) {
            try {
                const workbook = xlsx_1.default.read(buffer, { type: "buffer" });
                const sheetName = workbook.SheetNames?.[0];
                if (!sheetName) {
                    throw new HttpException_1.HttpException(422, "XLSX file has no sheets");
                }
                const sheet = workbook.Sheets[sheetName];
                const rows = xlsx_1.default.utils.sheet_to_json(sheet, { defval: "" });
                if (!rows.length) {
                    throw new HttpException_1.HttpException(422, "XLSX file contains no data");
                }
                const headers = Object.keys(rows[0]);
                const isValid = (0, SkillRouting_1.uploadHeadersAccepted)(headers, allowedColumns);
                if (!isValid) {
                    throw new HttpException_1.HttpException(422, `Invalid headers. Allowed: ${allowedColumns.join(", ")}, optionally followed by ${SkillRouting_1.SKILL_COLUMN}`);
                }
            }
            catch {
                throw new HttpException_1.HttpException(422, "XLSX Parsing Error");
            }
        }
        // ---------------- SAVE TMP FILE ----------------
        const tmpDir = path_1.default.join(__dirname, "../tmp");
        if (!fs.existsSync(tmpDir)) {
            fs.mkdirSync(tmpDir, { recursive: true });
        }
        const tempPath = path_1.default.join(tmpDir, `${Date.now()}_${file.originalname}`);
        fs.writeFileSync(tempPath, buffer);
        // ---------------- ADD TO QUEUE ----------------
        let queueData = {
            filePath: tempPath,
            userData,
            groupId,
            countryPrefix,
            strictCountryCode
        };
        if (redis_1.isRedisEnabled && queues_1.Queues.LEAD) {
            await queues_1.Queues.LEAD.add("process", queueData, jobOptions_1.defaultJobOptions);
            return {
                message: "File is being processed in background",
            };
        }
        const processSummary = await this.processLeadFile(queueData);
        return {
            message: "File processed without Redis queue because REDIS_ENABLED=false",
            result: processSummary,
        };
    }
    static async processLeadFile({ filePath, userData, groupId, countryPrefix, strictCountryCode }) {
        let buffer;
        /* errors: the rows refused by name (an unknown skill), for the screen; capped so a bad file cannot flood the socket. */
        const leadSuccessionObj = { success: 0, fail: 0, duplicate: 0, errors: [] };
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const UserSessionModel = mainDB.models.user_session;
        const notifyLeadProcessCompletion = async () => {
            try {
                let socketIdArr = [];
                const userSession = await UserSessionModel.findOne({
                    userUuid: userData?.user_uuid,
                    extension: userData?.extension,
                });
                socketIdArr = socketIdArr.concat(userSession?.socketId || []);
                await NatsController_1.NatsController.publishEvent("socket.emitSocketId", {
                    socketId: socketIdArr,
                    emitter: "lead-process-response",
                    payload: leadSuccessionObj,
                });
            }
            catch (error) {
                console.error("Lead process notification failed:", error?.message || error);
            }
        };
        try {
            // ---------------- READ FILE ----------------
            try {
                buffer = fs.readFileSync(filePath);
            }
            catch {
                console.error("Failed to read file:", filePath);
                await notifyLeadProcessCompletion();
                return leadSuccessionObj;
            }
            const BATCH_SIZE = 10;
            const CRM_CALL_DELAY_MS = 500;
            const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
            let isFirstCRMCall = true;
            const fileName = filePath.toLowerCase();
            const isCSV = fileName.endsWith(".csv");
            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactModel = tenantDB.models.contact;
            const contactGroupModel = tenantDB.models.contact_group;
            const normalizedGroupIds = Array.isArray(groupId) ? groupId : [groupId];
            const validGroupObjectIds = normalizedGroupIds
                .map((id) => String(id))
                .filter((id) => mongoose_1.default.Types.ObjectId.isValid(id))
                .map((id) => new mongoose_1.Types.ObjectId(id));
            if (!validGroupObjectIds.length) {
                throw new HttpException_1.HttpException(422, "Valid groupId is required");
            }
            const validGroupCount = await contactGroupModel.countDocuments({
                _id: { $in: validGroupObjectIds },
                companyId: String(userData.company_uuid),
                isActive: true,
            });
            if (validGroupCount !== validGroupObjectIds.length) {
                throw new HttpException_1.HttpException(422, "One or more contact groups do not exist.");
            }

            /* The tenant's skills, for the upload's optional skill column: a
               name (or a language code) becomes the skill's id at import, and
               a name nobody recognises fails the row, naming it and the row. */
            const skillIndex = (0, SkillRouting_1.skillCatalogueIndex)(tenantDB.models.Skill
                ? await tenantDB.models.Skill.find({ company_uuid: String(userData?.company_uuid) }, { name: 1, code: 1 }).lean()
                : []);
            // ---------------- CSV PARSER ----------------
            const parseCSV = () => new Promise((resolve, reject) => {
                const rows = [];
                let headersValidated = false;
                let dataRowNumber = 0;
                stream_1.Readable.from(buffer)
                    .pipe((0, csv_parser_1.default)())
                    .on("headers", () => {
                    headersValidated = true;
                })
                    .on("data", (data) => {
                    if (!headersValidated)
                        return;
                    data.__row = ++dataRowNumber + 1; // line 1 is the header
                    if (!countryPrefix) {
                        rows.push(LeadRepository.normalizeUploadedLeadRow(data, data.phone?.toString().trim() || ""));
                        return;
                    }
                    const result = CommonHelper_1.default.normalizePhoneWithCountryCode(data.phone, countryPrefix, strictCountryCode);
                    if (!result.isValid) {
                        leadSuccessionObj.fail++;
                        return;
                    }
                    rows.push(LeadRepository.normalizeUploadedLeadRow(data, result.phone));
                })
                    .on("end", () => resolve(rows))
                    .on("error", () => reject(new HttpException_1.HttpException(422, "CSV Parsing Error")));
            });
            // ---------------- XLSX PARSER ----------------
            const parseXLSX = () => new Promise((resolve, reject) => {
                try {
                    const workbook = xlsx_1.default.read(buffer, { type: "buffer" });
                    const sheetName = workbook.SheetNames?.[0];
                    const sheet = workbook.Sheets[sheetName];
                    const rows = xlsx_1.default.utils.sheet_to_json(sheet, { defval: "" });
                    const parsed = rows
                        .map((r, i) => {
                        r.__row = i + 2; // line 1 is the header
                        if (!countryPrefix) {
                            return LeadRepository.normalizeUploadedLeadRow(r, (r.phone || "").toString().trim());
                        }
                        const result = CommonHelper_1.default.normalizePhoneWithCountryCode(r.phone, countryPrefix, strictCountryCode);
                        if (!result.isValid) {
                            leadSuccessionObj.fail++;
                            return null;
                        }
                        return LeadRepository.normalizeUploadedLeadRow(r, result.phone);
                    })
                        .filter(Boolean);
                    resolve(parsed);
                }
                catch {
                    reject(new HttpException_1.HttpException(422, "XLSX Parsing Error"));
                }
            });
            // ---------------- PARSE FILE ----------------
            let parsedRows = [];
            try {
                parsedRows = isCSV ? await parseCSV() : await parseXLSX();
            }
            catch (err) {
                console.error("Parsing failed:", err.message);
                await notifyLeadProcessCompletion();
                return leadSuccessionObj;
            }
            // ---------------- PROCESS BATCHES ----------------
            const seenPhoneKeys = new Set();
            const processBatch = async (batchData) => {
                const validRecords = [];
                for (const row of batchData) {
                    try {
                        const phone = CommonHelper_1.default.formatToE164(row.phone);
                        const phoneDedupKey = CommonHelper_1.default.normalizePhoneForDuplicateCheck(phone);
                        if (!phoneDedupKey) {
                            throw new Error("INVALID_PHONE");
                        }
                        if (seenPhoneKeys.has(phoneDedupKey)) {
                            leadSuccessionObj.duplicate++;
                            continue;
                        }
                        const existing = await ContactModel.findOne({
                            companyId: String(userData?.company_uuid),
                            "contact.phone": { $regex: new RegExp(`${phoneDedupKey}$`) },
                            deletedAt: null,
                            ...this.buildGroupMetaFilter(validGroupObjectIds),
                        }).lean();
                        if (existing) {
                            leadSuccessionObj.duplicate++;
                            continue;
                        }

                        let requiredSkill = null;
                        if (row.skill) {
                            requiredSkill = (0, SkillRouting_1.resolveSkillName)(skillIndex, row.skill);
                            if (!requiredSkill) {
                                leadSuccessionObj.fail++;
                                if (leadSuccessionObj.errors.length < 50) {
                                    leadSuccessionObj.errors.push((0, SkillRouting_1.unknownSkillMessage)(row.skill, Number(row.rowNumber) || 0));
                                }
                                continue;
                            }
                        }
                        let crmLeadInfo = null;
                        try {
                            if (!isFirstCRMCall) {
                                await delay(CRM_CALL_DELAY_MS);
                            }
                            const requestData = {
                                firstName: row.firstName || "",
                                lastName: row.lastName || "",
                                phone: phone || "",
                                company: row.company || "",
                                email: row.email || "",
                            };
                            const response = await CRMApiService_1.CRMApiService.callCRMApi("crm/integrated/create-lead", "POST", requestData, userData);
                            crmLeadInfo = response?.data?.data?.result?.results || null;
                            isFirstCRMCall = false;
                        }
                        catch (error) {
                            isFirstCRMCall = false;
                            console.error("CRM lead sync failed:", error?.message || error);
                        }
                        seenPhoneKeys.add(phoneDedupKey);
                        validRecords.push({
                            companyId: userData.company_uuid,
                            deletedAt: null,
                            name: {
                                first: row.firstName,
                                middle: null,
                                last: row.lastName,
                            },
                            contact: {
                                email: row.email || null,
                                phone,
                            },
                            profile: {
                                company: row.company || null,
                            },
                            meta: {
                                createdBy: userData.user_uuid,
                                updatedBy: [userData.user_uuid],
                            },
                            groupMeta: validGroupObjectIds,
                            required_skill_id: requiredSkill?.skill_id ?? null,
                            required_skill_name: requiredSkill?.name ?? null,
                            fields: row.fields && typeof row.fields === "object" ? row.fields : {},
                            crm: {
                                hubSpotCrmDetails: crmLeadInfo,
                            },
                        });
                    }
                    catch {
                        leadSuccessionObj.fail++;
                    }
                }
                if (validRecords.length) {
                    try {
                        const insertedDocs = await ContactModel.insertMany(validRecords, {
                            ordered: false,
                        });
                        leadSuccessionObj.success += insertedDocs.length;
                    }
                    catch (err) {
                        const writeErrors = Array.isArray(err?.writeErrors)
                            ? err.writeErrors
                            : [];
                        if (!writeErrors.length) {
                            leadSuccessionObj.fail += validRecords.length;
                            console.error("Lead insertMany failed:", err?.message || err);
                            return;
                        }
                        const duplicateWriteErrors = writeErrors.filter((writeError) => writeError?.code === 11000).length;
                        const failedWriteErrors = writeErrors.length - duplicateWriteErrors;
                        const insertedCount = Math.max(validRecords.length - writeErrors.length, 0);
                        leadSuccessionObj.success += insertedCount;
                        leadSuccessionObj.duplicate += duplicateWriteErrors;
                        leadSuccessionObj.fail += failedWriteErrors;
                    }
                }
            };
            for (let i = 0; i < parsedRows.length; i += BATCH_SIZE) {
                await processBatch(parsedRows.slice(i, i + BATCH_SIZE));
            }
            // ---------------- UPDATE GROUP ----------------
            await this.syncGroupLeadCounts(ContactModel, contactGroupModel, String(userData.company_uuid), validGroupObjectIds, this.buildGroupAuditUser(userData));
            await notifyLeadProcessCompletion();
            return leadSuccessionObj;
        }
        catch (err) {
            console.error("Unexpected failure:", err);
            await notifyLeadProcessCompletion();
            return leadSuccessionObj;
        }
        finally {
            try {
                if (filePath && fs.existsSync(filePath)) {
                    fs.unlinkSync(filePath);
                }
            }
            catch {
                console.error("❌ Failed to delete temp file:", filePath);
            }
        }
    }
    static async leadGroupUpsert(requestData, userData) {
        try {
            const { name, groupId } = requestData;
            const { user_uuid, company_uuid, username } = userData;
            const auditUser = this.buildGroupAuditUser(userData);
            const isUpdate = !!groupId;
            // Validate ObjectId if update
            if (isUpdate && !mongoose_1.default.Types.ObjectId.isValid(groupId)) {
                throw new HttpException_1.HttpException(422, 'The provided Group ID is invalid.');
            }
            const tenantDB = await this.getTenantDBFromUser(userData);
            const contactGroupModel = tenantDB.models.contact_group;
            // Check duplicate group name within the same company
            const nameExists = await contactGroupModel.findOne({
                groupName: name,
                companyId: company_uuid,
                ...(isUpdate && { _id: { $ne: groupId } }),
            });
            if (nameExists) {
                throw new HttpException_1.HttpException(422, 'Group already taken for this Company.');
            }
            if (isUpdate) {
                // Update existing group (company-safe)
                const updatedGroup = await contactGroupModel.findOneAndUpdate({ _id: groupId, companyId: company_uuid }, {
                    $set: {
                        groupName: name,
                        updatedBy: auditUser,
                    },
                }, {
                    returnDocument: "after",
                    runValidators: true,
                });
                if (!updatedGroup) {
                    throw new HttpException_1.HttpException(404, 'Group does not exist.');
                }
            }
            else {
                // Create new group
                await contactGroupModel.create({
                    groupName: name,
                    companyId: company_uuid,
                    createdBy: auditUser,
                    updatedBy: auditUser,
                    generatedBy: "COMPANY",
                    groupMode: "STATIC",
                    isDefault: false,
                    isActive: true,
                    contactIds: [],
                    contactCount: 0,
                });
            }
            return true;
        }
        catch (error) {
            if (error instanceof HttpException_1.HttpException) {
                throw error;
            }
            if (error instanceof Error) {
                throw new HttpException_1.HttpException(422, error.message);
            }
            throw new HttpException_1.HttpException(500, 'Internal Server Error');
        }
    }
    static async leadGroupList(requestData, userData) {
        try {
            const page = Number(requestData?.page) || 1;
            const limit = Number(requestData?.limit) || 25;
            const search = requestData?.search?.toString()?.trim() || "";
            const skip = (page - 1) * limit;
            const tenantDB = await this.getTenantDBFromUser(userData);
            const contactGroupModel = tenantDB.models.contact_group;
            // 1. Precise Match Stage
            const matchStage = {
                companyId: String(userData?.company_uuid),
            };
            // Use a more targeted search if possible; $or with many regex can be slow
            if (search) {
                matchStage.$or = [
                    { groupName: { $regex: search, $options: "i" } },
                    { slug: { $regex: search, $options: "i" } },
                ];
            }
            // Optimized Pipeline
            const pipeline = [
                { $match: matchStage },
                {
                    $facet: {
                        rows: [
                            { $sort: { createdAt: -1 } },
                            { $skip: skip },
                            { $limit: limit },
                            // Project only necessary fields for the list to save memory
                            {
                                $project: {
                                    _id: 1,
                                    name: "$groupName",
                                    company_uuid: "$companyId",
                                    createdById: "$createdBy",
                                    createdByName: "$createdBy",
                                    updatedBy: 1,
                                    leadCount: "$contactCount",
                                    contactCount: 1,
                                    createdAt: 1,
                                    updatedAt: 1,
                                }
                            }
                        ],
                        total: [{ $count: "count" }],
                    },
                },
                {
                    $project: {
                        rows: 1,
                        total: { $ifNull: [{ $arrayElemAt: ["$total.count", 0] }, 0] },
                    },
                },
            ];
            // 3. Execution
            const [result] = await contactGroupModel.aggregate(pipeline);
            const rows = result?.rows || [];
            const total = result?.total || 0;
            return {
                rows,
                total,
                page,
                limit,
                totalPages: total > 0 ? Math.ceil(total / limit) : 0,
            };
        }
        catch (error) {
            if (error instanceof HttpException_1.HttpException)
                throw error;
            if (error instanceof Error) {
                throw new HttpException_1.HttpException(422, `${error.message}`);
            }
            throw new HttpException_1.HttpException(500, "Internal Server Error");
        }
    }
    static async leadGroupGlobalSearch(requestData, userData) {
        try {
            const limit = Number(requestData?.limit) || 2;
            const searchText = requestData?.searchText?.toString().trim() || "";
            const matchStage = {
                company_uuid: userData.company_uuid,
            };
            if (searchText) {
                matchStage.name = {
                    $regex: this.escapeRegex(searchText),
                    $options: "i",
                };
            }
            const tenantDB = await this.getTenantDBFromUser(userData);
            const GroupModel = tenantDB.models.group;
            const rows = await GroupModel.find(matchStage)
                .sort({ createdAt: -1 })
                .limit(limit)
                .select({
                _id: 1,
                name: 1,
                leadCount: 1,
            })
                .lean();
            return { rows };
        }
        catch (error) {
            if (error instanceof HttpException_1.HttpException)
                throw error;
            if (error instanceof Error) {
                throw new HttpException_1.HttpException(422, `${error.message}`);
            }
            throw new HttpException_1.HttpException(500, "Internal Server Error");
        }
    }
    static async leadGroupById(requestData, userData) {
        const { groupId } = requestData;
        if (!groupId || !mongoose_1.Types.ObjectId.isValid(groupId)) {
            throw new HttpException_1.HttpException(400, 'Invalid group id');
        }
        const tenantDB = await this.getTenantDBFromUser(userData);
        const contactGroupModel = tenantDB.models.contact_group;
        const groupDetail = await contactGroupModel.findOne({
            _id: groupId,
            companyId: String(userData.company_uuid),
        }).lean();
        if (!groupDetail) {
            throw new HttpException_1.HttpException(404, 'Group does not exist');
        }
        return {
            ...groupDetail,
            name: groupDetail.groupName,
            company_uuid: groupDetail.companyId,
            createdById: groupDetail.createdBy,
            createdByName: groupDetail.createdBy,
            leadCount: groupDetail.contactCount,
        };
    }
    static async deleteGroup(requestData, userData) {
        try {
            const { groupId } = requestData;
            const companyUuid = userData.company_uuid;
            if (!mongoose_1.default.Types.ObjectId.isValid(groupId)) {
                throw new HttpException_1.HttpException(422, 'Invalid Group ID.');
            }
            const tenantDB = await this.getTenantDBFromUser(userData);
            const contactGroupModel = tenantDB.models.contact_group;
            const deletedGroup = await contactGroupModel.findOneAndDelete({
                _id: groupId,
                companyId: companyUuid,
            });
            if (!deletedGroup) {
                throw new HttpException_1.HttpException(404, 'Group does not exist.');
            }
            return true;
        }
        catch (error) {
            if (error instanceof HttpException_1.HttpException) {
                throw error;
            }
            if (error instanceof Error) {
                throw new HttpException_1.HttpException(422, error.message);
            }
            throw new HttpException_1.HttpException(500, 'Internal Server Error');
        }
    }
}
exports.LeadRepository = LeadRepository;


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/repositories/LeadRepository.ts?
}