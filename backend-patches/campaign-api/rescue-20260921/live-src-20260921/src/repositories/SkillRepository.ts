{
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.SkillRepository = void 0;
const DatabaseManager_1 = __importDefault(__webpack_require__(/*! @/config/DatabaseManager */ "./src/config/DatabaseManager.ts"));
const HttpException_1 = __webpack_require__(/*! @/utils/HttpException */ "./src/utils/HttpException.ts");
const mongoose_1 = __webpack_require__(/*! mongoose */ "mongoose");
const BaseTenantRepository_1 = __webpack_require__(/*! ./BaseTenantRepository */ "./src/repositories/BaseTenantRepository.ts");
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/* Routing skills.

   The catalogue (`skills`) and each person's star ratings (`user_skills`)
   live in the tenant database. Queue members and agent rows in the main
   database carry a COPY (`skills`, `skill_stars`, `skill_names`) so the
   agent service can pick the best-rated free person without a second
   lookup; every write here refreshes those copies for the people it
   touched, so a rating change takes effect without re-saving each queue. */
class SkillRepository extends BaseTenantRepository_1.BaseTenantRepository {
    static getAuditDisplayName(userData) {
        const fullName = [userData?.first_name, userData?.last_name]
            .map((value) => value?.toString()?.trim())
            .filter(Boolean)
            .join(" ")
            .trim();
        return fullName || userData?.username || userData?.email || null;
    }
    static emptyRoutingSkills() {
        return { skills: [], skill_stars: {}, skill_names: {} };
    }
    /* ---------------------------------------------------------------- */
    /* Catalogue                                                         */
    /* ---------------------------------------------------------------- */
    static async upsert(requestData, userData) {
        try {
            if (requestData?.uuid && !mongoose_1.Types.ObjectId.isValid(String(requestData.uuid))) {
                throw new HttpException_1.HttpException(422, "The provided Skill ID is invalid.");
            }
            const tenantDB = await this.getTenantDBFromUser(userData);
            const SkillModel = tenantDB.models.Skill;
            const companyId = String(userData?.company_uuid);
            const auditDisplayName = this.getAuditDisplayName(userData);
            const name = String(requestData?.name ?? "").trim();
            const description = String(requestData?.description ?? "").trim();
            const code = String(requestData?.code ?? "").trim().slice(0, 16);
            /* File it under the category asked for; under General when none
               was chosen or the one chosen no longer exists. */
            const { general, byId } = await this.ensureCategories(tenantDB, companyId, userData);
            const wantedCategory = String(requestData?.category_id ?? "").trim();
            const category = (wantedCategory && byId.get(wantedCategory)) || general;
            const categoryId = new mongoose_1.Types.ObjectId(String(category._id));
            const nameTaken = await SkillModel.findOne({
                company_uuid: companyId,
                name: { $regex: `^${escapeRegex(name)}$`, $options: "i" },
                ...(requestData?.uuid ? { _id: { $ne: new mongoose_1.Types.ObjectId(requestData.uuid) } } : {}),
            }).lean();
            if (nameTaken) {
                throw new HttpException_1.HttpException(422, `A skill called "${name}" already exists.`);
            }
            if (requestData?.uuid) {
                const updated = await SkillModel.findOneAndUpdate({ _id: new mongoose_1.Types.ObjectId(requestData.uuid), company_uuid: companyId }, {
                    $set: {
                        name,
                        description,
                        category_id: categoryId,
                        code: category.kind === "language" ? code : "",
                        updatedById: userData?.user_uuid,
                        updatedByName: auditDisplayName,
                    },
                }, { returnDocument: "after", runValidators: true }).lean();
                if (!updated) {
                    throw new HttpException_1.HttpException(404, "Skill ID does not exist.");
                }
                /* A rename must reach the copies on queue rows too. */
                const holders = await this.userUuidsHolding(tenantDB, companyId, String(updated._id));
                await this.propagateToQueues(userData, holders);
                return { messages: "Skill saved.", skill: updated };
            }
            const created = await SkillModel.create({
                company_uuid: companyId,
                name,
                description,
                category_id: categoryId,
                code: category.kind === "language" ? code : "",
                createdById: userData?.user_uuid,
                createdByName: auditDisplayName,
                updatedById: userData?.user_uuid,
                updatedByName: auditDisplayName,
            });
            return { messages: "Skill saved.", skill: created.toObject() };
        }
        catch (error) {
            if (error instanceof HttpException_1.HttpException)
                throw error;
            if (error instanceof Error)
                throw new HttpException_1.HttpException(422, error.message);
            throw new HttpException_1.HttpException(500, "Internal Server Error");
        }
    }
    static async list(requestData, userData) {
        try {
            const page = Math.max(Number(requestData?.page) || 1, 1);
            const limit = Math.max(Number(requestData?.limit) || 25, 1);
            const search = requestData?.search?.toString().trim() || "";
            const skip = (page - 1) * limit;
            const companyId = String(userData?.company_uuid);
            const match = { company_uuid: companyId };
            if (search) {
                match.name = { $regex: escapeRegex(search), $options: "i" };
            }
            const sortKey = requestData?.sort?.key === "createdAt" ? "createdAt" : "name";
            const sortDir = requestData?.sort?.desc ? -1 : 1;
            const tenantDB = await this.getTenantDBFromUser(userData);
            const SkillModel = tenantDB.models.Skill;
            /* Also moves any skill from before categories into General. */
            const { general } = await this.ensureCategories(tenantDB, companyId, userData);
            const pipeline = [
                { $match: match },
                {
                    /* The category's name, kind and place in the list, so the
                       website can group without a second request. */
                    $lookup: {
                        from: "skill_categories",
                        localField: "category_id",
                        foreignField: "_id",
                        as: "category",
                    },
                },
                {
                    $addFields: {
                        category_name: { $ifNull: [{ $arrayElemAt: ["$category.name", 0] }, String(general.name)] },
                        category_kind: { $ifNull: [{ $arrayElemAt: ["$category.kind", 0] }, String(general.kind)] },
                        category_sort: { $ifNull: [{ $arrayElemAt: ["$category.sort", 0] }, Number(general.sort ?? 0)] },
                    },
                },
                {
                    $facet: {
                        rows: [
                            { $sort: sortKey === "name" ? { category_sort: 1, category_name: 1, name: sortDir, _id: 1 } : { [sortKey]: sortDir, _id: 1 } },
                            { $skip: skip },
                            { $limit: limit },
                            {
                                /* How many people hold the skill, so an admin can
                                   see an unstaffed skill before a queue asks for it. */
                                $lookup: {
                                    from: "user_skills",
                                    let: { sid: "$_id" },
                                    pipeline: [
                                        { $match: { $expr: { $in: ["$$sid", "$skills.skill_id"] } } },
                                        { $count: "n" },
                                    ],
                                    as: "holders",
                                },
                            },
                            {
                                $project: {
                                    _id: 1,
                                    company_uuid: 1,
                                    name: 1,
                                    description: 1,
                                    category_id: { $ifNull: ["$category_id", general._id] },
                                    category_name: 1,
                                    category_kind: 1,
                                    category_sort: 1,
                                    code: { $ifNull: ["$code", ""] },
                                    createdAt: 1,
                                    updatedAt: 1,
                                    peopleCount: { $ifNull: [{ $arrayElemAt: ["$holders.n", 0] }, 0] },
                                },
                            },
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
            const [result] = await SkillModel.aggregate(pipeline);
            const rows = result?.rows ?? [];
            const total = Number(result?.total ?? 0);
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
            if (error instanceof Error)
                throw new HttpException_1.HttpException(422, error.message);
            throw new HttpException_1.HttpException(500, "Internal Server Error");
        }
    }
    static async delete(requestData, userData) {
        try {
            if (!requestData?.uuid || !mongoose_1.Types.ObjectId.isValid(requestData.uuid)) {
                throw new HttpException_1.HttpException(422, "The provided Skill ID is invalid.");
            }
            const tenantDB = await this.getTenantDBFromUser(userData);
            const SkillModel = tenantDB.models.Skill;
            const UserSkillModel = tenantDB.models.UserSkill;
            const companyId = String(userData?.company_uuid);
            const skillId = new mongoose_1.Types.ObjectId(requestData.uuid);
            const deleted = await SkillModel.findOneAndDelete({ _id: skillId, company_uuid: companyId }).lean();
            if (!deleted) {
                throw new HttpException_1.HttpException(404, "Skill not found");
            }
            /* Remove the rating from everyone who held it, then refresh the
               copies on their queue rows. */
            const holders = await this.userUuidsHolding(tenantDB, companyId, String(skillId));
            if (holders.length) {
                await UserSkillModel.updateMany({ company_uuid: companyId, "skills.skill_id": skillId }, { $pull: { skills: { skill_id: skillId } } });
                await this.propagateToQueues(userData, holders);
            }
            return { messages: "Skill deleted." };
        }
        catch (error) {
            if (error instanceof HttpException_1.HttpException)
                throw error;
            if (error instanceof Error)
                throw new HttpException_1.HttpException(422, error.message);
            throw new HttpException_1.HttpException(500, "Internal Server Error");
        }
    }
    /* ---------------------------------------------------------------- */
    /* Per-person ratings                                                */
    /* ---------------------------------------------------------------- */
    static async getUserSkills(requestData, userData) {
        try {
            const tenantDB = await this.getTenantDBFromUser(userData);
            const companyId = String(userData?.company_uuid);
            const userUuid = String(requestData?.user_uuid ?? "").trim();
            const rated = await this.ratedSkillsFor(tenantDB, companyId, [userUuid]);
            return { user_uuid: userUuid, skills: rated.get(userUuid) ?? [] };
        }
        catch (error) {
            if (error instanceof HttpException_1.HttpException)
                throw error;
            if (error instanceof Error)
                throw new HttpException_1.HttpException(422, error.message);
            throw new HttpException_1.HttpException(500, "Internal Server Error");
        }
    }
    /* Ratings for many people at once: the queue editor shows, per member,
       how they rate on the skills the queue asks for. */
    static async getUsersSkills(requestData, userData) {
        try {
            const tenantDB = await this.getTenantDBFromUser(userData);
            const companyId = String(userData?.company_uuid);
            const wanted = Array.isArray(requestData?.user_uuids) ? requestData.user_uuids.map((u) => String(u ?? "").trim()).filter(Boolean) : [];
            const rated = await this.ratedSkillsFor(tenantDB, companyId, wanted);
            const users = {};
            for (const uuid of wanted)
                users[uuid] = rated.get(uuid) ?? [];
            return { users };
        }
        catch (error) {
            if (error instanceof HttpException_1.HttpException)
                throw error;
            if (error instanceof Error)
                throw new HttpException_1.HttpException(422, error.message);
            throw new HttpException_1.HttpException(500, "Internal Server Error");
        }
    }
    static async setUserSkills(requestData, userData) {
        try {
            const tenantDB = await this.getTenantDBFromUser(userData);
            const SkillModel = tenantDB.models.Skill;
            const UserSkillModel = tenantDB.models.UserSkill;
            const companyId = String(userData?.company_uuid);
            const userUuid = String(requestData?.user_uuid ?? "").trim();
            const auditDisplayName = this.getAuditDisplayName(userData);
            const wanted = Array.isArray(requestData?.skills) ? requestData.skills : [];
            const badId = wanted.find((entry) => !mongoose_1.Types.ObjectId.isValid(String(entry?.skill_id ?? "")));
            if (badId) {
                throw new HttpException_1.HttpException(422, "One of the skill ids is invalid.");
            }
            /* Only skills in this company's catalogue can be rated; the last
               rating wins when the same skill is sent twice. */
            const ids = Array.from(new Set(wanted.map((entry) => String(entry.skill_id))));
            const known = ids.length
                ? await SkillModel.find({ company_uuid: companyId, _id: { $in: ids.map((id) => new mongoose_1.Types.ObjectId(id)) } }, { _id: 1 }).lean()
                : [];
            const knownIds = new Set(known.map((doc) => String(doc._id)));
            const unknown = ids.filter((id) => !knownIds.has(id));
            if (unknown.length) {
                throw new HttpException_1.HttpException(422, "One of the skills no longer exists. Reload the page and try again.");
            }
            const byId = new Map();
            for (const entry of wanted) {
                const stars = Math.min(5, Math.max(1, Math.round(Number(entry.stars))));
                byId.set(String(entry.skill_id), stars);
            }
            const skills = Array.from(byId.entries()).map(([skill_id, stars]) => ({
                skill_id: new mongoose_1.Types.ObjectId(skill_id),
                stars,
            }));
            await UserSkillModel.findOneAndUpdate({ company_uuid: companyId, user_uuid: userUuid }, {
                $set: { skills, updatedById: userData?.user_uuid, updatedByName: auditDisplayName },
                $setOnInsert: { company_uuid: companyId, user_uuid: userUuid },
            }, { upsert: true, returnDocument: "after", runValidators: true });
            await this.propagateToQueues(userData, [userUuid]);
            const rated = await this.ratedSkillsFor(tenantDB, companyId, [userUuid]);
            return { user_uuid: userUuid, skills: rated.get(userUuid) ?? [] };
        }
        catch (error) {
            if (error instanceof HttpException_1.HttpException)
                throw error;
            if (error instanceof Error)
                throw new HttpException_1.HttpException(422, error.message);
            throw new HttpException_1.HttpException(500, "Internal Server Error");
        }
    }
    /* ---------------------------------------------------------------- */
    /* One skill's roster                                                */
    /* ---------------------------------------------------------------- */
    /* Who holds this skill, best-rated first. The same `user_skills` rows
       the profile tab writes, read from the other side: an admin who opens
       the skill should not have to visit twenty profiles to find out who
       can take its calls. Names are not stored here - the caller already
       has the people list and joins on user_uuid. */
    static async getSkillPeople(requestData, userData) {
        try {
            const skillId = String(requestData?.skill_id ?? "").trim();
            if (!mongoose_1.Types.ObjectId.isValid(skillId)) {
                throw new HttpException_1.HttpException(422, "The provided Skill ID is invalid.");
            }
            const tenantDB = await this.getTenantDBFromUser(userData);
            const SkillModel = tenantDB.models.Skill;
            const UserSkillModel = tenantDB.models.UserSkill;
            const companyId = String(userData?.company_uuid);
            const skill = await SkillModel.findOne({ _id: new mongoose_1.Types.ObjectId(skillId), company_uuid: companyId }).lean();
            if (!skill) {
                throw new HttpException_1.HttpException(404, "Skill not found");
            }
            const docs = await UserSkillModel.find({ company_uuid: companyId, "skills.skill_id": new mongoose_1.Types.ObjectId(skillId) }, { user_uuid: 1, skills: 1 }).lean();
            const people = [];
            for (const doc of docs) {
                const hit = (doc?.skills ?? []).find((entry) => String(entry?.skill_id) === skillId);
                if (!hit)
                    continue;
                people.push({ user_uuid: String(doc.user_uuid), stars: Number(hit.stars) || 0 });
            }
            people.sort((a, b) => b.stars - a.stars || a.user_uuid.localeCompare(b.user_uuid));
            return {
                skill_id: skillId,
                name: String(skill?.name ?? ""),
                description: String(skill?.description ?? ""),
                people,
            };
        }
        catch (error) {
            if (error instanceof HttpException_1.HttpException)
                throw error;
            if (error instanceof Error)
                throw new HttpException_1.HttpException(422, error.message);
            throw new HttpException_1.HttpException(500, "Internal Server Error");
        }
    }
    /* Set the whole roster for ONE skill in a single save.
       Everyone sent gets that skill at the stars given; everyone who held it
       and is not sent is taken off it. Only the one skill is written on each
       person's row, so a rating set from a profile in another tab survives -
       which is why this is not `setUserSkills` called in a loop. */
    static async setSkillPeople(requestData, userData) {
        try {
            const skillId = String(requestData?.skill_id ?? "").trim();
            if (!mongoose_1.Types.ObjectId.isValid(skillId)) {
                throw new HttpException_1.HttpException(422, "The provided Skill ID is invalid.");
            }
            const tenantDB = await this.getTenantDBFromUser(userData);
            const SkillModel = tenantDB.models.Skill;
            const UserSkillModel = tenantDB.models.UserSkill;
            const companyId = String(userData?.company_uuid);
            const auditDisplayName = this.getAuditDisplayName(userData);
            const skillObjectId = new mongoose_1.Types.ObjectId(skillId);
            const skill = await SkillModel.findOne({ _id: skillObjectId, company_uuid: companyId }).lean();
            if (!skill) {
                throw new HttpException_1.HttpException(404, "Skill not found");
            }
            /* Last entry wins when the same person is sent twice, and a
               rating outside 1-5 is clamped rather than refused. */
            const wanted = Array.isArray(requestData?.people) ? requestData.people : [];
            const byUser = new Map();
            for (const entry of wanted) {
                const uuid = String(entry?.user_uuid ?? "").trim();
                if (!uuid)
                    continue;
                byUser.set(uuid, Math.min(5, Math.max(1, Math.round(Number(entry?.stars)) || 1)));
            }
            const held = await this.userUuidsHolding(tenantDB, companyId, skillId);
            const dropped = held.filter((uuid) => !byUser.has(uuid));
            if (dropped.length) {
                await UserSkillModel.updateMany({ company_uuid: companyId, user_uuid: { $in: dropped } }, {
                    $pull: { skills: { skill_id: skillObjectId } },
                    $set: { updatedById: userData?.user_uuid, updatedByName: auditDisplayName },
                });
            }
            /* Two writes per person because Mongo will not $pull and $push
               the same array in one update: the pull clears any rating this
               person already had for the skill, the push puts the new one
               back, and the row is created if the person had no skills yet. */
            for (const [uuid, stars] of byUser.entries()) {
                await UserSkillModel.updateOne({ company_uuid: companyId, user_uuid: uuid }, { $pull: { skills: { skill_id: skillObjectId } } });
                await UserSkillModel.updateOne({ company_uuid: companyId, user_uuid: uuid }, {
                    $push: { skills: { skill_id: skillObjectId, stars } },
                    $set: { updatedById: userData?.user_uuid, updatedByName: auditDisplayName },
                    $setOnInsert: { company_uuid: companyId, user_uuid: uuid },
                }, { upsert: true, runValidators: true });
            }
            /* Everyone whose rating moved, in or out, needs the copy on their
               queue rows refreshed or the agent service keeps picking on the
               old ratings. */
            await this.propagateToQueues(userData, [...byUser.keys(), ...dropped]);
            const people = Array.from(byUser.entries())
                .map(([user_uuid, stars]) => ({ user_uuid, stars }))
                .sort((a, b) => b.stars - a.stars || a.user_uuid.localeCompare(b.user_uuid));
            return { skill_id: skillId, people };
        }
        catch (error) {
            if (error instanceof HttpException_1.HttpException)
                throw error;
            if (error instanceof Error)
                throw new HttpException_1.HttpException(422, error.message);
            throw new HttpException_1.HttpException(500, "Internal Server Error");
        }
    }
    /* ---------------------------------------------------------------- */
    /* Copies for routing                                                */
    /* ---------------------------------------------------------------- */
    /* The routing copy for each of these people. A person with no ratings
       gets the empty shape, never a placeholder like ["en"]. */
    static async routingSkillsForUsers(userData, userUuids) {
        const tenantDB = await this.getTenantDBFromUser(userData);
        const companyId = String(userData?.company_uuid);
        const rated = await this.ratedSkillsFor(tenantDB, companyId, userUuids);
        const out = new Map();
        for (const uuid of userUuids) {
            const entries = rated.get(uuid) ?? [];
            const copy = this.emptyRoutingSkills();
            for (const entry of entries) {
                copy.skills.push(entry.skill_id);
                copy.skill_stars[entry.skill_id] = entry.stars;
                copy.skill_names[entry.skill_id] = entry.name;
            }
            out.set(uuid, copy);
        }
        return out;
    }
    static async ratedSkillsFor(tenantDB, companyId, userUuids) {
        const out = new Map();
        const wanted = Array.from(new Set(userUuids.map((u) => String(u ?? "").trim()).filter(Boolean)));
        if (!wanted.length)
            return out;
        const UserSkillModel = tenantDB.models.UserSkill;
        const SkillModel = tenantDB.models.Skill;
        const docs = await UserSkillModel.find({ company_uuid: companyId, user_uuid: { $in: wanted } }).lean();
        const skillIds = new Set();
        for (const doc of docs) {
            for (const entry of doc?.skills ?? [])
                skillIds.add(String(entry.skill_id));
        }
        const catalogue = skillIds.size
            ? await SkillModel.find({ company_uuid: companyId, _id: { $in: Array.from(skillIds).map((id) => new mongoose_1.Types.ObjectId(id)) } }).lean()
            : [];
        const byId = new Map(catalogue.map((doc) => [String(doc._id), doc]));
        const categories = catalogue.length
            ? await tenantDB.models.SkillCategory.find({ company_uuid: companyId }).lean()
            : [];
        const categoryById = new Map(categories.map((doc) => [String(doc._id), doc]));
        const general = categories.find((doc) => doc.is_default) || categories.find((doc) => doc.kind !== "language");
        for (const doc of docs) {
            const entries = [];
            for (const entry of doc?.skills ?? []) {
                const skill = byId.get(String(entry.skill_id));
                if (!skill)
                    continue; // rating outlives a deleted skill only until the next save
                const category = categoryById.get(String(skill.category_id ?? "")) || general;
                entries.push({
                    skill_id: String(skill._id),
                    name: String(skill.name ?? ""),
                    description: String(skill.description ?? ""),
                    category_id: category ? String(category._id) : "",
                    category_name: String(category?.name ?? "General"),
                    category_kind: category?.kind === "language" ? "language" : "general",
                    stars: Number(entry.stars) || 0,
                });
            }
            entries.sort((a, b) => b.stars - a.stars || a.name.localeCompare(b.name));
            out.set(String(doc.user_uuid), entries);
        }
        return out;
    }
    /* ---------------------------------------------------------------- */
    /* Categories                                                        */
    /* ---------------------------------------------------------------- */
    /* Every company gets two categories the first time anybody looks:
       Language (the one kind the product knows about) and General, where a
       skill lands when no category is chosen. Skills written before
       categories existed are moved into General here, once. */
    static async ensureCategories(tenantDB, companyId, userData) {
        const CategoryModel = tenantDB.models.SkillCategory;
        const SkillModel = tenantDB.models.Skill;
        const auditDisplayName = this.getAuditDisplayName(userData);
        const load = () => CategoryModel.find({ company_uuid: companyId }).sort({ sort: 1, name: 1 }).lean();
        let rows = await load();
        if (!rows.length) {
            const audit = {
                createdById: userData?.user_uuid,
                createdByName: auditDisplayName,
                updatedById: userData?.user_uuid,
                updatedByName: auditDisplayName,
            };
            try {
                await CategoryModel.insertMany([
                    { company_uuid: companyId, name: "Language", kind: "language", description: "Languages a person can take a call in.", sort: 1, is_default: false, ...audit },
                    { company_uuid: companyId, name: "General", kind: "general", description: "Skills that belong nowhere else.", sort: 2, is_default: true, ...audit },
                ]);
            }
            catch {
                /* Two first looks at once: the other one won the unique index. */
            }
            rows = await load();
        }
        const general = rows.find((row) => row.is_default) || rows.find((row) => row.kind !== "language") || rows[0];
        await SkillModel.updateMany({ company_uuid: companyId, $or: [{ category_id: null }, { category_id: { $exists: false } }] }, { $set: { category_id: general._id } });
        return { general, byId: new Map(rows.map((row) => [String(row._id), row])), rows };
    }
    static async listCategories(userData) {
        try {
            const tenantDB = await this.getTenantDBFromUser(userData);
            const SkillModel = tenantDB.models.Skill;
            const companyId = String(userData?.company_uuid);
            const { rows } = await this.ensureCategories(tenantDB, companyId, userData);
            const counts = await SkillModel.aggregate([
                { $match: { company_uuid: companyId } },
                { $group: { _id: "$category_id", n: { $sum: 1 } } },
            ]);
            const countById = new Map(counts.map((c) => [String(c._id), Number(c.n) || 0]));
            return {
                rows: rows.map((row) => ({
                    _id: String(row._id),
                    company_uuid: companyId,
                    name: String(row.name ?? ""),
                    kind: row.kind === "language" ? "language" : "general",
                    description: String(row.description ?? ""),
                    sort: Number(row.sort) || 0,
                    is_default: Boolean(row.is_default),
                    skillCount: countById.get(String(row._id)) ?? 0,
                })),
            };
        }
        catch (error) {
            if (error instanceof HttpException_1.HttpException)
                throw error;
            if (error instanceof Error)
                throw new HttpException_1.HttpException(422, error.message);
            throw new HttpException_1.HttpException(500, "Internal Server Error");
        }
    }
    static async upsertCategory(requestData, userData) {
        try {
            if (requestData?.uuid && !mongoose_1.Types.ObjectId.isValid(String(requestData.uuid))) {
                throw new HttpException_1.HttpException(422, "The provided category ID is invalid.");
            }
            const tenantDB = await this.getTenantDBFromUser(userData);
            const CategoryModel = tenantDB.models.SkillCategory;
            const companyId = String(userData?.company_uuid);
            const auditDisplayName = this.getAuditDisplayName(userData);
            const { rows } = await this.ensureCategories(tenantDB, companyId, userData);
            const name = String(requestData?.name ?? "").trim();
            const kind = requestData?.kind === "language" ? "language" : "general";
            const description = String(requestData?.description ?? "").trim();
            const sortGiven = requestData?.sort;
            const nameTaken = await CategoryModel.findOne({
                company_uuid: companyId,
                name: { $regex: `^${escapeRegex(name)}$`, $options: "i" },
                ...(requestData?.uuid ? { _id: { $ne: new mongoose_1.Types.ObjectId(requestData.uuid) } } : {}),
            }).lean();
            if (nameTaken) {
                throw new HttpException_1.HttpException(422, `A category called "${name}" already exists.`);
            }
            if (requestData?.uuid) {
                const updated = await CategoryModel.findOneAndUpdate({ _id: new mongoose_1.Types.ObjectId(requestData.uuid), company_uuid: companyId }, {
                    $set: {
                        name,
                        kind,
                        description,
                        ...(sortGiven === null || sortGiven === undefined ? {} : { sort: Number(sortGiven) || 0 }),
                        updatedById: userData?.user_uuid,
                        updatedByName: auditDisplayName,
                    },
                }, { returnDocument: "after", runValidators: true }).lean();
                if (!updated) {
                    throw new HttpException_1.HttpException(404, "Category not found.");
                }
                return { messages: "Category saved.", category: updated };
            }
            const nextSort = rows.reduce((top, row) => Math.max(top, Number(row.sort) || 0), 0) + 1;
            const created = await CategoryModel.create({
                company_uuid: companyId,
                name,
                kind,
                description,
                sort: sortGiven === null || sortGiven === undefined ? nextSort : Number(sortGiven) || 0,
                is_default: false,
                createdById: userData?.user_uuid,
                createdByName: auditDisplayName,
                updatedById: userData?.user_uuid,
                updatedByName: auditDisplayName,
            });
            return { messages: "Category saved.", category: created.toObject() };
        }
        catch (error) {
            if (error instanceof HttpException_1.HttpException)
                throw error;
            if (error instanceof Error)
                throw new HttpException_1.HttpException(422, error.message);
            throw new HttpException_1.HttpException(500, "Internal Server Error");
        }
    }
    /* Only an empty category can go: a skill must always sit somewhere, and
       moving skills silently on delete is how ratings end up in the wrong
       heading without anybody noticing. */
    static async deleteCategory(requestData, userData) {
        try {
            if (!requestData?.uuid || !mongoose_1.Types.ObjectId.isValid(requestData.uuid)) {
                throw new HttpException_1.HttpException(422, "The provided category ID is invalid.");
            }
            const tenantDB = await this.getTenantDBFromUser(userData);
            const CategoryModel = tenantDB.models.SkillCategory;
            const SkillModel = tenantDB.models.Skill;
            const companyId = String(userData?.company_uuid);
            const categoryId = new mongoose_1.Types.ObjectId(requestData.uuid);
            const category = await CategoryModel.findOne({ _id: categoryId, company_uuid: companyId }).lean();
            if (!category) {
                throw new HttpException_1.HttpException(404, "Category not found.");
            }
            if (category.is_default) {
                throw new HttpException_1.HttpException(422, "General cannot be deleted: it is where a skill goes when no category is chosen.");
            }
            const inUse = await SkillModel.countDocuments({ company_uuid: companyId, category_id: categoryId });
            if (inUse > 0) {
                throw new HttpException_1.HttpException(422, `Move or delete its ${inUse} skill${inUse === 1 ? "" : "s"} first.`);
            }
            await CategoryModel.deleteOne({ _id: categoryId, company_uuid: companyId });
            return { messages: "Category deleted." };
        }
        catch (error) {
            if (error instanceof HttpException_1.HttpException)
                throw error;
            if (error instanceof Error)
                throw new HttpException_1.HttpException(422, error.message);
            throw new HttpException_1.HttpException(500, "Internal Server Error");
        }
    }
    static async userUuidsHolding(tenantDB, companyId, skillId) {
        const UserSkillModel = tenantDB.models.UserSkill;
        const docs = await UserSkillModel.find({ company_uuid: companyId, "skills.skill_id": new mongoose_1.Types.ObjectId(skillId) }, { user_uuid: 1 }).lean();
        return docs.map((doc) => String(doc.user_uuid));
    }
    /* Refresh the routing copy on every queue row these people sit on.
       Queue members are a Mixed array, so the positional filter addresses
       the one entry with this user_uuid; agent rows are matched on
       user_detail.user_uuid, scoped to this company's queues. */
    static async propagateToQueues(userData, userUuids) {
        const wanted = Array.from(new Set(userUuids.map((u) => String(u ?? "").trim()).filter(Boolean)));
        if (!wanted.length)
            return;
        const companyId = String(userData?.company_uuid);
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const QueueModel = mainDB.models.queues;
        const QueueAgentModel = mainDB.models.Agent;
        if (!QueueModel || !QueueAgentModel)
            return;
        const queueIds = (await QueueModel.find({ company_uuid: companyId }, { _id: 1 }).lean()).map((q) => q._id);
        if (!queueIds.length)
            return;
        const copies = await this.routingSkillsForUsers(userData, wanted);
        for (const uuid of wanted) {
            const copy = copies.get(uuid) ?? this.emptyRoutingSkills();
            await Promise.all([
                QueueAgentModel.updateMany({ queue_uuid: { $in: queueIds }, "user_detail.user_uuid": uuid }, {
                    $set: {
                        "user_detail.skills": copy.skills,
                        "user_detail.skill_stars": copy.skill_stars,
                        "user_detail.skill_names": copy.skill_names,
                    },
                }),
                QueueModel.updateMany({ _id: { $in: queueIds }, "members.user_uuid": uuid }, {
                    $set: {
                        "members.$[m].skills": copy.skills,
                        "members.$[m].skill_stars": copy.skill_stars,
                        "members.$[m].skill_names": copy.skill_names,
                    },
                }, { arrayFilters: [{ "m.user_uuid": uuid }] }),
            ]);
        }
    }
}
exports.SkillRepository = SkillRepository;


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/repositories/SkillRepository.ts?
}