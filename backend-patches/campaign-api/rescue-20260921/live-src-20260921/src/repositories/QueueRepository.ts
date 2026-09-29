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
exports.QueueRepository = void 0;
const DatabaseManager_1 = __importDefault(__webpack_require__(/*! @/config/DatabaseManager */ "./src/config/DatabaseManager.ts"));
const workdayPermissions_1 = __webpack_require__(/*! @/constants/workdayPermissions */ "./src/constants/workdayPermissions.ts");
const HttpException_1 = __webpack_require__(/*! @/exceptions/HttpException */ "./src/exceptions/HttpException.ts");
const CommonHelper_1 = __importDefault(__webpack_require__(/*! @/helpers/CommonHelper */ "./src/helpers/CommonHelper.ts"));
const NatsController_1 = __webpack_require__(/*! @/nats/NatsController */ "./src/nats/NatsController.ts");
const queueMembership_1 = __webpack_require__(/*! @/services/queueMembership */ "./src/services/queueMembership.ts");
const SkillRepository_1 = __webpack_require__(/*! @/repositories/SkillRepository */ "./src/repositories/SkillRepository.ts");
const mongoose_1 = __importStar(__webpack_require__(/*! mongoose */ "mongoose"));
/* helpers/QueueDutyPlan (tsc output, inlined: the bundle has no module for it) */
const QueueDutyPlan_1 = (() => {
    const exports = {};
/* Presence versus duty, decided as data.

   A person's queue rows carry two things: the duty they CHOSE (Available,
   On Break, Logged Out) and what is happening to them right now (state).
   The presence service only knows whether a browser, a mobile app or a
   desktop app is connected. This file turns that signal into row changes
   without ever touching the chosen duty:

     * a web session connecting never changes status - it only clears a
       pending disconnect (decision D-7, 9 Sep 2026);
     * the last web session dropping stamps `disconnected_at` and shows
       `state: Disconnected`, status kept, while a mobile or desktop session
       keeps the person as they are;
     * a person still disconnected after the grace window is signed out of
       every queue by the sweeper, unless they are on a call.

   Pure functions, no I/O, so the repository and the unit tests share one
   definition. The words are the queue picker's own (lower-cased on compare). */
Object.defineProperty(exports, "__esModule", { value: true });
exports.groupByUser = exports.planSweepBy = exports.planSweep = exports.planPresence = exports.companyGraceSeconds = exports.graceSeconds = exports.restingState = exports.isDisconnected = exports.rowOnCall = exports.dutyOf = exports.ON_CALL_STATES = exports.ON_CALL_STATUSES = exports.LOGGED_OUT_STATUSES = exports.BREAK_STATUSES = exports.AVAILABLE_STATUSES = exports.MAX_GRACE_SECONDS = exports.MIN_GRACE_SECONDS = exports.DEFAULT_GRACE_SECONDS = exports.DISCONNECTED_STATE = void 0;
exports.DISCONNECTED_STATE = "Disconnected";
exports.DEFAULT_GRACE_SECONDS = 60;
exports.MIN_GRACE_SECONDS = 15;
exports.MAX_GRACE_SECONDS = 24 * 60 * 60;
exports.AVAILABLE_STATUSES = ["available", "available (on demand)", "available on demand"];
exports.BREAK_STATUSES = ["on break", "onbreak", "break"];
exports.LOGGED_OUT_STATUSES = ["logged out", "loggedout", "logged off"];
exports.ON_CALL_STATUSES = ["on queue call", "in a queue call", "on call"];
exports.ON_CALL_STATES = ["in a queue call", "receiving", "busy", "on a call", "on-a-call"];
const word = (value) => String(value ?? "").trim().toLowerCase();
const epochOf = (value) => {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};
/** The duty the person chose, read from the row's status. Unknown words count as off duty:
    ringing a desk nobody chose to sit at is the more expensive mistake. */
function dutyOf(row) {
    const status = word(row?.status);
    const state = word(row?.state);
    if (exports.LOGGED_OUT_STATUSES.includes(status) || exports.LOGGED_OUT_STATUSES.includes(state))
        return "off_duty";
    if (exports.BREAK_STATUSES.includes(status))
        return "on_break";
    if (exports.AVAILABLE_STATUSES.includes(status) || exports.ON_CALL_STATUSES.includes(status))
        return "on_duty";
    return "off_duty";
}
exports.dutyOf = dutyOf;
function rowOnCall(row) {
    return exports.ON_CALL_STATUSES.includes(word(row?.status)) || exports.ON_CALL_STATES.includes(word(row?.state));
}
exports.rowOnCall = rowOnCall;
function isDisconnected(row) {
    return epochOf(row?.disconnected_at) > 0;
}
exports.isDisconnected = isDisconnected;
/** The state a row rests in when nothing is happening, for the duty it carries. */
function restingState(duty) {
    if (duty === "on_duty")
        return "Waiting";
    if (duty === "on_break")
        return "Idle";
    return "Logged Out";
}
exports.restingState = restingState;
/** The grace window, from an environment value: seconds, clamped, default 60. */
function graceSeconds(raw) {
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0)
        return exports.DEFAULT_GRACE_SECONDS;
    return Math.min(exports.MAX_GRACE_SECONDS, Math.max(exports.MIN_GRACE_SECONDS, Math.floor(n)));
}
exports.graceSeconds = graceSeconds;
/** The grace window a company chose for itself (seconds, clamped), or null
    when it has not chosen one and the process default applies. Unlike
    graceSeconds, "nothing" here means null, not 60: the caller decides the
    fallback. */
function companyGraceSeconds(raw) {
    if (raw === null || raw === undefined || raw === "")
        return null;
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0)
        return null;
    return Math.min(exports.MAX_GRACE_SECONDS, Math.max(exports.MIN_GRACE_SECONDS, Math.floor(n)));
}
exports.companyGraceSeconds = companyGraceSeconds;
/** What a presence signal does to the person's rows. */
function planPresence(rows, signal, now) {
    const list = Array.isArray(rows) ? rows : [];
    if (signal.webOnline) {
        const changes = list
            .filter((row) => isDisconnected(row))
            .map((row) => ({ row, set: { state: restingState(dutyOf(row)), disconnected_at: 0 } }));
        return {
            action: "connect",
            reason: changes.length ? "back before the grace window ran out; status kept" : "status kept; nothing was pending",
            changes,
        };
    }
    if (signal.mobileOnline || signal.desktopOnline) {
        return { action: "none", reason: "another device is still connected", changes: [] };
    }
    const changes = list
        .filter((row) => dutyOf(row) !== "off_duty" && !isDisconnected(row))
        .map((row) => ({ row, set: { state: exports.DISCONNECTED_STATE, disconnected_at: now } }));
    return {
        action: "disconnect",
        reason: changes.length ? "last web session dropped; status kept until the grace window runs out" : "nothing to do",
        changes,
    };
}
exports.planPresence = planPresence;
/** Which rows the sweeper signs out now: disconnected for longer than the grace window and not on a call. */
function planSweep(rows, now, grace) {
    const list = Array.isArray(rows) ? rows : [];
    return list
        .filter((row) => isDisconnected(row) && now - epochOf(row.disconnected_at) >= grace && !rowOnCall(row))
        .map((row) => ({
        row,
        /* Signed out for a lost browser: also off the campaign they had joined. */
        set: { status: "Logged Out", state: "Logged Out", disconnected_at: 0, last_status_change: now, break_reason: null, campaign_joined_at: 0 },
    }));
}
exports.planSweep = planSweep;
/** planSweep with a grace window per row: each company's own window where
    it set one, the process default everywhere else. */
function planSweepBy(rows, now, graceOf) {
    const list = Array.isArray(rows) ? rows : [];
    return list.flatMap((row) => planSweep([row], now, graceOf(row)));
}
exports.planSweepBy = planSweepBy;
/** One person's rows, keyed by user uuid; rows without one are skipped. */
function groupByUser(rows) {
    const out = new Map();
    for (const row of Array.isArray(rows) ? rows : []) {
        const detail = row?.user_detail && typeof row.user_detail === "object" ? row.user_detail : {};
        const uuid = String(detail?.user_uuid ?? "").trim();
        if (!uuid)
            continue;
        if (!out.has(uuid))
            out.set(uuid, []);
        out.get(uuid).push(row);
    }
    return out;
}
exports.groupByUser = groupByUser;

    return exports;
})();
/* helpers/DutySince (tsc output of campaign-api b7dac8f, inlined: the bundle has no module for it) */
const DutySince_1 = (() => {
    const exports = {};
/**
 * When did this person's current duty period start?
 *
 * The header's on-duty clock reads `since` from the duty list. That figure
 * used to be the newest `last_status_change` across the person's queue rows,
 * and the queue picker stamps that field on EVERY write to a row - a call
 * starting, a call ending, a wrap-up - not only on a duty change. So each
 * campaign call moved `since` and the clock restarted (row #16 of the 9 Sep
 * dialer tests: 13:57 -> 0:56 at the 18:43:41 bridge).
 *
 * A duty period starts when the duty changes, and every duty change leaves an
 * agent_status_history row (campaign-api's setDuty, the picker's status
 * action, the disconnect sweep). So the start of the period is the newest
 * history row for the person - as long as that row agrees with the duty the
 * rows show now. When it does not (a duty written by a path that leaves no
 * history row), or when there is no row at all, the old figure is the honest
 * fallback: the rows' newest `last_status_change`.
 *
 * History rows name the person two ways: campaign-api writes `user_uuid`, the
 * picker writes `agent` ("1000@domain") and may leave `user_uuid` empty. Both
 * are matched.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.historyPipeline = exports.historyMatch = exports.dutySince = exports.latestChangeFor = exports.newestRowChange = exports.agentNamesOf = exports.epochOf = exports.dutyWordOf = exports.ON_CALL_STATUSES = void 0;
const clean = (value) => String(value ?? "").trim();
const lower = (value) => clean(value).toLowerCase();
/* The same words QueueRepository.dutyOfRow uses: a person on a queue call is on duty. */
exports.ON_CALL_STATUSES = ["on queue call", "in a queue call", "on call"];
/** The duty a status/state pair expresses. Anything unknown is off duty. */
function dutyWordOf(status, state) {
    const s = lower(status);
    const st = lower(state);
    if (["logged out", "loggedout", "logged off"].includes(s) || st === "logged out")
        return "off_duty";
    if (["on break", "onbreak", "break"].includes(s))
        return "on_break";
    if (["available", "available (on demand)", "available on demand"].includes(s) || exports.ON_CALL_STATUSES.includes(s))
        return "on_duty";
    return "off_duty";
}
exports.dutyWordOf = dutyWordOf;
/** The epoch second of a history point: at_epoch, else its `at` date. */
function epochOf(point) {
    const direct = Number(point?.at_epoch);
    if (Number.isFinite(direct) && direct > 0)
        return Math.floor(direct);
    const at = point?.at;
    if (at === null || at === undefined || at === "")
        return 0;
    const ms = at instanceof Date ? at.getTime() : new Date(at).getTime();
    return Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
}
exports.epochOf = epochOf;
/** The agent names ("1000@domain") a person's queue rows carry, deduplicated. */
function agentNamesOf(rows) {
    const out = new Set();
    for (const row of Array.isArray(rows) ? rows : []) {
        const name = clean(row?.name);
        if (name.includes("@"))
            out.add(name);
    }
    return Array.from(out);
}
exports.agentNamesOf = agentNamesOf;
/** The newest `last_status_change` across the rows (the old `since`). */
function newestRowChange(rows) {
    return (Array.isArray(rows) ? rows : []).reduce((top, r) => Math.max(top, Number(r?.last_status_change) || 0), 0);
}
exports.newestRowChange = newestRowChange;
/** The newest history point that names this person, by user_uuid or by agent name. */
function latestChangeFor(points, userUuid, agentNames) {
    const uuid = clean(userUuid);
    const names = new Set((agentNames || []).map(clean).filter(Boolean));
    let best = null;
    for (const point of Array.isArray(points) ? points : []) {
        if (!point)
            continue;
        const mine = (uuid && clean(point.user_uuid) === uuid) || names.has(clean(point.agent));
        if (!mine)
            continue;
        if (!best || epochOf(point) > epochOf(best))
            best = point;
    }
    return best;
}
exports.latestChangeFor = latestChangeFor;
/**
 * The start of the current duty period: the newest history row when it agrees
 * with the duty the rows show now, else the rows' newest last_status_change.
 */
function dutySince(input) {
    const change = input?.change;
    const fromHistory = epochOf(change);
    if (change && fromHistory > 0 && dutyWordOf(change.status, change.state) === input.duty) {
        return { since: fromHistory, since_source: "history" };
    }
    return { since: newestRowChange(input?.rows), since_source: "row" };
}
exports.dutySince = dutySince;
/** The filter that finds a set of people in agent_status_history, either way they are named. */
function historyMatch(userUuids, agentNames) {
    const uuids = (userUuids || []).map(clean).filter(Boolean);
    const names = (agentNames || []).map(clean).filter(Boolean);
    const or = [];
    if (uuids.length)
        or.push({ user_uuid: { $in: uuids } });
    if (names.length)
        or.push({ agent: { $in: names } });
    if (!or.length)
        return null;
    return or.length === 1 ? or[0] : { $or: or };
}
exports.historyMatch = historyMatch;
/**
 * One aggregate for the whole list: the newest row per (user_uuid, agent)
 * pair. A person can come back as two groups (campaign-api rows carry the
 * uuid, picker rows the name only); latestChangeFor picks the newest.
 */
function historyPipeline(userUuids, agentNames) {
    const match = historyMatch(userUuids, agentNames);
    if (!match)
        return null;
    return [
        { $match: match },
        { $sort: { at: -1 } },
        {
            $group: {
                _id: { user_uuid: { $ifNull: ["$user_uuid", ""] }, agent: { $ifNull: ["$agent", ""] } },
                user_uuid: { $first: "$user_uuid" },
                agent: { $first: "$agent" },
                status: { $first: "$status" },
                state: { $first: "$state" },
                at: { $first: "$at" },
                at_epoch: { $first: "$at_epoch" },
            },
        },
    ];
}
exports.historyPipeline = historyPipeline;
//# sourceMappingURL=DutySince.js.map
    return exports;
})();
class QueueRepository {
    static async getMainQueueModels() {
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        return {
            QueueModel: mainDB.models.queues,
            QueueTemplateModel: mainDB.models.queue_templates,
            QueueAgentModel: mainDB.models.Agent,
            QueueMemberModel: mainDB.models.Member,
            QueueTierModel: mainDB.models.Tier,
        };
    }
    static async templateUpsert(requestData, userData) {
        try {
            const { QueueTemplateModel } = await this.getMainQueueModels();
            if (!requestData)
                throw new HttpException_1.HttpException(422, `No data received.`);
            const { name, extension, manager, members, description, settings, agentDisposition, script } = requestData;
            const companyId = userData?.company_uuid;
            const domain = userData?.domain;
            if (requestData?.uuid && !mongoose_1.Types.ObjectId.isValid(requestData?.uuid)) {
                throw new HttpException_1.HttpException(422, `The provided Queue Template ID is invalid.`);
            }
            const [nameDuplicate, extDuplicate] = await Promise.all([
                QueueTemplateModel.exists({
                    name,
                    company_uuid: companyId,
                    _id: {
                        $ne: requestData?.uuid
                    }
                }),
                QueueTemplateModel.exists({
                    extension,
                    company_uuid: companyId,
                    _id: {
                        $ne: requestData?.uuid
                    }
                })
            ]);
            if (nameDuplicate)
                throw new HttpException_1.HttpException(422, `Call Queue template name already exists.`);
            if (extDuplicate)
                throw new HttpException_1.HttpException(422, `Extension already taken for this Queue template.`);
            const filter = requestData?.uuid ? {
                _id: requestData.uuid,
                company_uuid: companyId
            } : {
                _id: new mongoose_1.Types.ObjectId(),
                company_uuid: companyId
            };
            const queueTemplateDetail = await QueueTemplateModel.findOneAndUpdate(filter, {
                $set: {
                    name,
                    extension,
                    manager,
                    agentDisposition,
                    members,
                    settings,
                    description,
                    script,
                    domain
                },
                $setOnInsert: {
                    company_uuid: companyId,
                    user_uuid: userData?.user_uuid
                }
            }, {
                upsert: true,
                returnDocument: "after",
                runValidators: true
            });
            if (!queueTemplateDetail)
                throw new HttpException_1.HttpException(404, "Failed to save Queue template detail.");
            return {
                messages: "Call Queue template saved successfully."
            };
        }
        catch (error) {
            if (error instanceof HttpException_1.HttpException)
                throw error;
            throw new HttpException_1.HttpException(422, error.message || "Internal Server Error");
        }
    }
    static async upsert(requestData, userData) {
        try {
            const { QueueModel, QueueAgentModel, QueueTierModel } = await this.getMainQueueModels();
            if (!requestData)
                throw new HttpException_1.HttpException(422, `No data received.`);
            const { name, extension, manager, description, settings, agentDisposition, script, site } = requestData;
            let { members } = requestData;
            const companyId = userData?.company_uuid;
            const domain = userData?.domain;
            // Deduplicate Members
            /* One row per person. The website strips `value` before sending, so
               keying on it alone collapsed every member onto one key and the
               queue was left with a single agent row. The person's id is the
               key; extension, then value, only when that is missing. */
            const memberKey = (m) => String(m?.user_uuid || m?.extension || m?.value || "").trim();
            const uniqueMembers = Array.from(new Map(members.map((m) => [memberKey(m) || Symbol("anonymous"), m])).values());
            /* Each member carries a copy of their routing skills (ids, stars,
               names) so the agent service can pick the best-rated free
               person. Nobody gets a placeholder skill any more. */
            const routingSkills = await SkillRepository_1.SkillRepository.routingSkillsForUsers(userData, uniqueMembers.map((m) => String(m?.user_uuid ?? "")));
            const withSkills = (m) => ({
                ...m,
                ...(routingSkills.get(String(m?.user_uuid ?? "")) ?? SkillRepository_1.SkillRepository.emptyRoutingSkills()),
            });
            members = members.map(withSkills);
            uniqueMembers.splice(0, uniqueMembers.length, ...uniqueMembers.map(withSkills));
            // Validation
            if (requestData?.uuid && !mongoose_1.Types.ObjectId.isValid(requestData?.uuid)) {
                throw new HttpException_1.HttpException(422, `The provided Queue ID is invalid.`);
            }
            // Parallel Duplicate Checks
            const [nameDuplicate, extDuplicate] = await Promise.all([
                QueueModel.exists({
                    name,
                    company_uuid: companyId,
                    type: 'QUEUE',
                    _id: {
                        $ne: requestData?.uuid
                    }
                }),
                QueueModel.exists({
                    extension,
                    company_uuid: companyId,
                    type: 'QUEUE',
                    _id: {
                        $ne: requestData?.uuid
                    }
                })
            ]);
            if (nameDuplicate)
                throw new HttpException_1.HttpException(422, `Call Queue name already exists.`);
            if (extDuplicate)
                throw new HttpException_1.HttpException(422, `Extension already taken for this Call Queue.`);
            const filter = requestData?.uuid ? {
                _id: requestData.uuid,
                company_uuid: companyId
            } : {
                _id: new mongoose_1.Types.ObjectId(),
                company_uuid: companyId
            };
            // Only add _id to the filter if we are performing an UPDATE
            /* A person suspended (or removed, within their restore window) keeps
               their seat with a suspended_member marker. The website sends the
               roster back without it, so carry it over; otherwise a routine
               re-save of the queue would put them back on the ring. */
            if (requestData?.uuid) {
                const existing = await QueueModel.findOne({ _id: requestData.uuid, company_uuid: companyId }).select("members").lean();
                members = (0, queueMembership_1.carryMarkers)(existing?.members, members);
            }
            // Upsert Queue (Handles both Create & Update)
            const queueDetail = await QueueModel.findOneAndUpdate(filter, // Use the dynamic filter here
            {
                $set: {
                    name,
                    extension,
                    manager,
                    agentDisposition,
                    members: members,
                    settings,
                    description,
                    script,
                    domain,
                    site_uuid: site
                },
                $setOnInsert: {
                    // If a new doc is created, MongoDB generates a new ObjectId for _id automatically
                    // because we didn't pass a null/undefined _id in the filter.
                    company_uuid: companyId,
                    user_uuid: userData?.user_uuid
                }
            }, {
                upsert: true,
                returnDocument: "after",
                runValidators: true
            });
            if (!queueDetail)
                throw new HttpException_1.HttpException(404, "Failed to save Queue detail.");
            // --- SYNCHRONIZE TIERS & AGENTS (Runs for both New and Updated Queues) ---
            const queueKey = `${extension}@${domain}`;
            /* Remember what each person on this queue was doing before the rows
               are rebuilt. Saving a queue used to put every member On Break /
               Idle, so an admin fixing a greeting silently took the whole team
               off the phones until each person changed their own status again.
               An existing member keeps their status; only a newcomer starts
               fresh, and a newcomer starts Available (person-level presence
               moves them to break or logged out when they really are). */
            const previousAgentRows = await QueueAgentModel.find({ queue_uuid: queueDetail._id }, { name: 1, status: 1, state: 1, last_status_change: 1, last_bridge_end: 1, no_answer_count: 1 }).lean();
            const previousByName = new Map(previousAgentRows.map((row) => [String(row?.name || ""), row]));
            /* A newcomer to this queue starts with the duty they hold elsewhere
               in the company (their newest row), so a queue save never puts an
               off-duty person back on duty or ends somebody's break. */
            const elsewhereRows = await QueueAgentModel.find({ queue_uuid: { $ne: queueDetail._id }, name: { $in: members.map((m) => `${m?.extension}@${domain}`) } }, { name: 1, status: 1, state: 1, break_reason: 1, last_status_change: 1 }).sort({ last_status_change: -1 }).lean();
            const elsewhereByName = new Map();
            for (const row of elsewhereRows) {
                const key = String(row?.name || "");
                if (!elsewhereByName.has(key))
                    elsewhereByName.set(key, row);
            }
            // Use a Promise.all to clear and re-populate everything in parallel for speed
            await Promise.all([
                QueueTierModel.deleteMany({
                    queue: queueKey
                }),
                QueueAgentModel.deleteMany({
                    queue_uuid: queueDetail._id
                })
            ]);
            if (uniqueMembers?.length) {
                // Prepare Tier Data
                const tierOps = members.map((member, index) => ({
                    queue: queueKey,
                    agent: `${member?.extension}@${domain}`,
                    position: index,
                    // The member's own tier. This was a constant 1, so the agent
                    // service - which widens the ring by this level - could never
                    // find a second ring to widen to.
                    level: Math.min(3, Math.max(1, Math.floor(Number(member?.tier) || 1))),
                    state: 'Ready'
                }));
                // Prepare Agent Data
                const agentOps = members.map((member) => ({
                    queue_uuid: queueDetail._id,
                    user_detail: member,
                    type: 'callback',
                    name: `${member?.extension}@${domain}`,
                    contact: `user/${member?.extension}_web@${domain},user/${member?.extension}@${domain}`,
                    /* A suspended member is always Logged Out (the agent service
                       must not ring them). Anyone else keeps the status they had
                       on this queue a moment ago; a newcomer starts Available. */
                    ...(member?.suspended_member
                        ? (0, queueMembership_1.agentStatusForMember)(member)
                        : (() => {
                            const previous = previousByName.get(`${member?.extension}@${domain}`);
                            if (previous && previous.status) {
                                return {
                                    status: previous.status,
                                    state: previous.state || "Waiting",
                                    ...(previous.last_status_change != null ? { last_status_change: previous.last_status_change } : {}),
                                    ...(previous.last_bridge_end != null ? { last_bridge_end: previous.last_bridge_end } : {}),
                                    ...(previous.no_answer_count != null ? { no_answer_count: previous.no_answer_count } : {}),
                                    ...(previous.talk_time != null ? { talk_time: previous.talk_time } : {}),
                                    ...(previous.calls_answered != null ? { calls_answered: previous.calls_answered } : {}),
                                };
                            }
                            const elsewhere = elsewhereByName.get(`${member?.extension}@${domain}`);
                            if (elsewhere && elsewhere.status) {
                                return {
                                    status: elsewhere.status,
                                    state: elsewhere.state || "Waiting",
                                    break_reason: elsewhere.break_reason ?? null,
                                    ...(elsewhere.last_status_change != null ? { last_status_change: elsewhere.last_status_change } : {}),
                                };
                            }
                            return { status: "Available", state: "Waiting" };
                        })()),
                    ...(member?.suspended_member ? { suspended_member: member.suspended_member } : {})
                }));
                // Bulk Insert
                await Promise.all([
                    QueueTierModel.insertMany(tierOps, {
                        ordered: false
                    }),
                    QueueAgentModel.insertMany(agentOps)
                ]);
            }
            return {
                messages: "Call Queue saved successfully."
            };
        }
        catch (error) {
            console.error("Queue Repo Error:", error);
            if (error instanceof HttpException_1.HttpException)
                throw error;
            throw new HttpException_1.HttpException(422, error.message || "Internal Server Error");
        }
    }
    static async templateList(requestData, userData) {
        try {
            const { QueueTemplateModel } = await this.getMainQueueModels();
            const page = Number(requestData?.page) || 1;
            const limit = Number(requestData?.limit) || 25;
            const search = requestData?.search?.toString()?.trim() || "";
            const skip = (page - 1) * limit;
            const matchStage = {
                company_uuid: userData?.company_uuid,
                type: 'QUEUE'
            };
            if (search) {
                matchStage.$or = [{
                        name: {
                            $regex: search,
                            $options: "i"
                        }
                    },
                    {
                        extension: {
                            $regex: search,
                            $options: "i"
                        }
                    }
                ];
            }
            const pipeline = [{
                    $match: matchStage
                },
                {
                    $facet: {
                        rows: [{
                                $sort: {
                                    created_at: -1
                                }
                            },
                            {
                                $skip: skip
                            },
                            {
                                $limit: limit
                            },
                            {
                                $project: {
                                    _id: 1,
                                    name: 1,
                                    extension: 1,
                                    description: 1,
                                    manager: 1,
                                    members: 1,
                                    site: 1,
                                    settings: 1,
                                    created_at: 1
                                }
                            }
                        ],
                        total: [{
                                $count: "count"
                            }],
                    },
                },
                {
                    $project: {
                        rows: 1,
                        total: {
                            $ifNull: [{
                                    $arrayElemAt: ["$total.count", 0]
                                }, 0]
                        },
                    },
                },
            ];
            const [result] = await QueueTemplateModel.aggregate(pipeline);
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
            throw new HttpException_1.HttpException(422, error?.message || "Internal Server Error");
        }
    }
    static async list(requestData, userData) {
        try {
            const { QueueModel } = await this.getMainQueueModels();
            const page = Number(requestData?.page) || 1;
            const limit = Number(requestData?.limit) || 25;
            const search = requestData?.search?.toString()?.trim() || "";
            const skip = (page - 1) * limit;
            // 1. Precise Match Stage
            /* Every queue the company owns, campaign queues included. They used
               to be filtered out here (type: 'QUEUE'), so a number could point
               at a queue this list could not show (14 Sep 2026, audit 10.4).
               `type` is projected below so the screen can tell them apart. */
            const matchStage = {
                company_uuid: userData?.company_uuid,
            };
            // Use a more targeted search if possible; $or with many regex can be slow
            if (search) {
                matchStage.$or = [{
                        name: {
                            $regex: search,
                            $options: "i"
                        }
                    },
                    {
                        extension: {
                            $regex: search,
                            $options: "i"
                        }
                    }
                ];
            }
            // Optimized Pipeline
            const pipeline = [{
                    $match: matchStage
                },
                {
                    $facet: {
                        rows: [{
                                $sort: {
                                    created_at: -1
                                }
                            },
                            {
                                $skip: skip
                            },
                            {
                                $limit: limit
                            },
                            // Project only necessary fields for the list to save memory
                            {
                                $project: {
                                    _id: 1,
                                    type: 1,
                                    name: 1,
                                    extension: 1,
                                    description: 1,
                                    manager: 1,
                                    members: 1,
                                    site_uuid: 1,
                                    settings: 1,
                                    created_at: 1
                                }
                            }
                        ],
                        total: [{
                                $count: "count"
                            }],
                    },
                },
                {
                    $project: {
                        rows: 1,
                        total: {
                            $ifNull: [{
                                    $arrayElemAt: ["$total.count", 0]
                                }, 0]
                        },
                    },
                },
            ];
            // 3. Execution
            const [result] = await QueueModel.aggregate(pipeline);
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
            console.error("Aggregation Error:", error);
            throw new HttpException_1.HttpException(422, error?.message || "Internal Server Error");
        }
    }
    static async templateDelete(requestData, userData) {
        try {
            const { QueueTemplateModel } = await this.getMainQueueModels();
            if (!requestData) {
                throw new HttpException_1.HttpException(422, `No data received.`);
            }
            if (!mongoose_1.Types.ObjectId.isValid(requestData?.uuid) && requestData?.uuid) {
                throw new HttpException_1.HttpException(422, `The provided Queue Template ID is invalid.`);
            }
            if (requestData?.uuid && requestData?.uuid !== '') {
                const queueTemplateExists = await QueueTemplateModel.exists({
                    _id: requestData?.uuid
                });
                if (!queueTemplateExists) {
                    throw new HttpException_1.HttpException(404, `Queue Template ID does not exist.`);
                }
            }
            const deleted = await QueueTemplateModel.findOneAndDelete({
                _id: new mongoose_1.Types.ObjectId(String(requestData?.uuid)),
                company_uuid: String(userData?.company_uuid)
            });
            if (!deleted) {
                throw new HttpException_1.HttpException(404, 'Queue template not found');
            }
            return {
                messages: "Queue Template ID deleted successfully."
            };
        }
        catch (error) {
            throw new HttpException_1.HttpException(422, error.message);
        }
    }
    static async delete(requestData, userData) {
        try {
            const { QueueModel } = await this.getMainQueueModels();
            if (!requestData) {
                throw new HttpException_1.HttpException(422, `No data received.`);
            }
            if (!mongoose_1.Types.ObjectId.isValid(requestData?.uuid) && requestData?.uuid) {
                throw new HttpException_1.HttpException(422, `The provided Call Queue ID is invalid.`);
            }
            if (requestData?.uuid && requestData?.uuid !== '') {
                const ivrExists = await QueueModel.exists({
                    _id: requestData?.uuid
                });
                if (!ivrExists) {
                    throw new HttpException_1.HttpException(404, `Call Queue ID does not exist.`);
                }
            }
            const deleted = await QueueModel.findOneAndDelete({
                _id: new mongoose_1.Types.ObjectId(String(requestData?.uuid)),
                company_uuid: String(userData?.company_uuid)
            });
            if (!deleted) {
                throw new HttpException_1.HttpException(404, 'Call Queue  not found');
            }
            return {
                messages: "Call Queue ID deleted successfully."
            };
        }
        catch (error) {
            throw new HttpException_1.HttpException(422, error.message);
        }
    }
    static async templateInfo(requestData, userData) {
        try {
            const { QueueTemplateModel } = await this.getMainQueueModels();
            if (!requestData) {
                throw new HttpException_1.HttpException(422, `No data received.`);
            }
            const { uuid } = requestData;
            if (!uuid || !mongoose_1.Types.ObjectId.isValid(uuid)) {
                throw new HttpException_1.HttpException(422, `The provided Template Call Queue ID is invalid.`);
            }
            const getData = await QueueTemplateModel.findOne({
                _id: uuid,
                company_uuid: userData?.company_uuid
            })
                .select("_id name extension manager members settings site description agentDisposition script")
                .lean();
            if (!getData) {
                throw new HttpException_1.HttpException(404, `Template Call Queue ID does not exist.`);
            }
            return getData;
        }
        catch (error) {
            console.error("Template Queue Info Error:", error);
            // If it's already an HttpException (like our 404 above), re-throw it
            if (error instanceof HttpException_1.HttpException)
                throw error;
            // Otherwise, wrap it in a 422
            throw new HttpException_1.HttpException(422, error.message);
        }
    }
    static async info(requestData, userData) {
        try {
            const { QueueModel } = await this.getMainQueueModels();
            if (!requestData) {
                throw new HttpException_1.HttpException(422, `No data received.`);
            }
            const { uuid } = requestData;
            if (!uuid || !mongoose_1.Types.ObjectId.isValid(uuid)) {
                throw new HttpException_1.HttpException(422, `The provided Call Queue ID is invalid.`);
            }
            const getData = await QueueModel.findOne({
                _id: uuid,
                company_uuid: userData?.company_uuid
            })
                .select("_id name extension manager members settings site_uuid description agentDisposition script")
                .lean();
            if (!getData) {
                throw new HttpException_1.HttpException(404, `Call Queue ID does not exist.`);
            }
            return getData;
        }
        catch (error) {
            console.error("Queue Info Error:", error);
            // If it's already an HttpException (like our 404 above), re-throw it
            if (error instanceof HttpException_1.HttpException)
                throw error;
            // Otherwise, wrap it in a 422
            throw new HttpException_1.HttpException(422, error.message);
        }
    }
    static async publicInfo(requestData, callerCompany = "") {
        try {
            const { QueueModel, QueueAgentModel, QueueMemberModel, QueueTierModel, } = await this.getMainQueueModels();
            if (!requestData) {
                throw new HttpException_1.HttpException(422, `No data received.`);
            }
            const { queue_uuid } = requestData;
            if (!queue_uuid || !mongoose_1.Types.ObjectId.isValid(queue_uuid)) {
                throw new HttpException_1.HttpException(422, `The provided Call Queue ID is invalid.`);
            }
            const queueObjectId = new mongoose_1.Types.ObjectId(queue_uuid);
            const queueData = await QueueModel.findById(queueObjectId).lean();
            if (!queueData) {
                throw new HttpException_1.HttpException(404, `Call Queue ID does not exist.`);
            }
            // A signed-in caller only ever sees their own company's queues; another
            // company's id is "does not exist" so nothing is confirmed about it.
            if (callerCompany && String(queueData?.company_uuid || "") !== callerCompany) {
                throw new HttpException_1.HttpException(404, `Call Queue ID does not exist.`);
            }
            const queueKey = queueData?.extension && queueData?.domain
                ? `${queueData.extension}@${queueData.domain}`
                : null;
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const CampaignModel = mainDB.models.campaign;
            const [agents, tiers, members, campaign] = await Promise.all([
                QueueAgentModel.find({ queue_uuid: queueObjectId }).lean(),
                queueKey ? QueueTierModel.find({ queue: queueKey }).lean() : [],
                queueKey ? QueueMemberModel.find({ queue: queueKey }).lean() : [],
                queueData?.campaign_uuid && mongoose_1.Types.ObjectId.isValid(queueData.campaign_uuid)
                    ? CampaignModel.findById(queueData.campaign_uuid)
                        .select("_id name campaignStatus campaignType dialMethod queue queue_extension domain")
                        .lean()
                    : null,
            ]);
            return {
                queue: queueData,
                related: {
                    agents,
                    tiers,
                    members,
                    campaign,
                },
            };
        }
        catch (error) {
            console.error("Public Queue Info Error:", error);
            if (error instanceof HttpException_1.HttpException)
                throw error;
            throw new HttpException_1.HttpException(422, error.message);
        }
    }
    static async setAgentQueueStatus(request, userData) {
        try {
            const { QueueModel, QueueAgentModel } = await this.getMainQueueModels();
            const { status, state, campaign_uuid, sip_contact } = request;
            const updateData = {};
            if (status) {
                updateData.status = CommonHelper_1.default.capitalizeFirstLetter(status);
            }
            if (state) {
                updateData.state = CommonHelper_1.default.capitalizeFirstLetter(state);
            }
            if (typeof sip_contact === "string") {
                /* The tab that joined: set with the join (Available / Waiting),
                   cleared with "" on leave. Only the campaign queue's row is
                   written when campaign_uuid is given, so a regular queue's
                   Available never carries a tab. The picker hands it to the
                   switch as ring_contact; the queue script rings that tab only. */
                updateData.ring_contact = sip_contact.trim().slice(0, 200);
            }
            if (!Object.keys(updateData).length) {
                throw new HttpException_1.HttpException(400, 'Nothing to update');
            }
            let queue_uuid = request.queue_uuid;
            if (campaign_uuid) {
                const get_queue = await QueueModel.findOne({ campaign_uuid }, { _id: 1 }).lean();
                if (get_queue) {
                    queue_uuid = get_queue?._id;
                }
            }
            /* The person's real routing skills (see SkillRepository); a
               presence change used to overwrite them with ["en"]. */
            const mySkills = (await SkillRepository_1.SkillRepository.routingSkillsForUsers(userData, [String(userData?.user_uuid ?? "")])).get(String(userData?.user_uuid ?? ""))
                ?? SkillRepository_1.SkillRepository.emptyRoutingSkills();
            updateData['user_detail.skills'] = mySkills.skills;
            updateData['user_detail.skill_stars'] = mySkills.skill_stars;
            updateData['user_detail.skill_names'] = mySkills.skill_names;
            const statusUpdate = await QueueAgentModel.findOneAndUpdate({
                'user_detail.user_uuid': userData?.user_uuid,
                queue_uuid: new mongoose_1.default.Types.ObjectId(queue_uuid)
            }, {
                $set: updateData,
            }, {
                returnDocument: "after",
                runValidators: true
            });
            const updatedDoc = await QueueModel.findOneAndUpdate({
                'members.user_uuid': userData?.user_uuid,
                _id: new mongoose_1.default.Types.ObjectId(queue_uuid)
            }, {
                $set: {
                    //The '$' operator to target the matched member
                    'members.$.skills': mySkills.skills,
                    'members.$.skill_stars': mySkills.skill_stars,
                    'members.$.skill_names': mySkills.skill_names,
                },
            }, {
                returnDocument: "after",
                runValidators: true,
                lean: true
            });
            const queueDetail = await QueueModel.findOne({ _id: new mongoose_1.default.Types.ObjectId(queue_uuid) });
            if (!queueDetail) {
                throw new Error("Queue not found");
            }
            return true;
        }
        catch (error) {
            throw new HttpException_1.HttpException(422, error?.message);
        }
    }
    /* ------------------------------------------------------------------ */
    /* Duty: on duty / on break (reason) / off duty, across all the queues   */
    /* ------------------------------------------------------------------ */
    /* The duty axis lives on the queue-agent rows the picker already reads:
       'Available' = on duty, 'On Break' (+ break_reason) = on break,
       'Logged Out' = off duty. One change applies to EVERY queue the person
       is on - a break in one queue is a break in all of them - and writes one
       history row. A change asked for while the person is on a queue call is
       parked as pending_duty on the rows and applied by the picker when the
       call ends (flipping the row mid-call would not affect the live call,
       and the parked marker is what a supervisor needs to see). Presence
       (online / busy / dnd) is a different axis and is not touched here. */
    /* States that mean a queue call is genuinely up. A stale "Receiving" from an
       abandoned ring must not park a duty change for ever, so ringing states
       are deliberately not in this list. */
    static ON_CALL_STATUSES = ["on queue call", "in a queue call", "on call"];
    static ON_CALL_STATES = ["in a queue call", "busy", "on a call", "on-a-call"];
    static dutyOfRow(row) {
        const status = String(row?.status ?? "").trim().toLowerCase();
        const state = String(row?.state ?? "").trim().toLowerCase();
        if (["logged out", "loggedout", "logged off"].includes(status) || ["logged out"].includes(state))
            return "off_duty";
        if (["on break", "onbreak", "break"].includes(status))
            return "on_break";
        if (["available", "available (on demand)", "available on demand"].includes(status) || this.ON_CALL_STATUSES.includes(status))
            return "on_duty";
        return "off_duty";
    }
    static rowOnCall(row) {
        const status = String(row?.status ?? "").trim().toLowerCase();
        const state = String(row?.state ?? "").trim().toLowerCase();
        return this.ON_CALL_STATUSES.includes(status) || this.ON_CALL_STATES.includes(state);
    }
    /* One person's duty, read across all their rows. Rows can disagree for a
       moment (a presence write reaches some queues before others), so the
       most "on" answer wins: on duty > on break > off duty. */
    static dutySummary(userUuid, rows, change) {
        const duties = rows.map((r) => this.dutyOfRow(r));
        /* One change writes every row, so the rows should agree. When they do
           not (a per-row writer or a sweeper touched only some of them), the
           row changed most recently is the person's latest decision and is
           what the chip must show; "any row on duty" once showed a person as
           on duty for half an hour after the sweeper had signed them out. */
        const distinct = new Set(duties);
        let duty;
        if (distinct.size <= 1) {
            duty = duties[0] ?? "off_duty";
        }
        else {
            const newest = rows.reduce((top, r) => (Number(r?.last_status_change) || 0) > (Number(top?.last_status_change) || 0) ? r : top, rows[0]);
            duty = this.dutyOfRow(newest);
            console.warn(`[duty] rows disagree for ${userUuid}: ${JSON.stringify(Object.fromEntries([...distinct].map((d) => [d, duties.filter((x) => x === d).length])))}; showing the newest (${duty})`);
        }
        /* The start of the period: the newest duty-history row for the person
           when it agrees with the duty the rows show, else the rows' newest
           last_status_change - which the picker stamps on every call, so on its
           own it restarted the on-duty clock at each call (row #16, 9 Sep). */
        const period = (0, DutySince_1.dutySince)({ duty, rows, change });
        const since = period.since;
        const withReason = rows.find((r) => r?.break_reason && typeof r.break_reason === "object");
        const pendingRow = rows.find((r) => r?.pending_duty && typeof r.pending_duty === "object");
        const noAnswer = rows.reduce((top, r) => Math.max(top, Number(r?.no_answer_count) || 0), 0);
        const maxNoAnswer = rows.reduce((top, r) => Math.max(top, Number(r?.max_no_answer) || 0), 0);
        const first = rows[0] || {};
        const detail = first?.user_detail && typeof first.user_detail === "object" ? first.user_detail : {};
        return {
            user_uuid: userUuid,
            extension: String(detail?.extension ?? "").trim() || String(first?.name ?? "").split("@")[0],
            /* A queue row does not always carry `name` (126 live rows had
               none on 10 Sep, so their people were listed nameless); the
               first and last name, then the extension, fill in. */
            name: String(detail?.name ?? "").trim()
                || `${String(detail?.first_name ?? "").trim()} ${String(detail?.last_name ?? "").trim()}`.trim()
                || String(detail?.extension ?? "").trim() || String(first?.name ?? "").split("@")[0],
            duty,
            on_call: rows.some((r) => this.rowOnCall(r)),
            reason: duty === "on_break" ? String(withReason?.break_reason?.name ?? "") : "",
            reason_id: duty === "on_break" ? String(withReason?.break_reason?.id ?? "") : "",
            since,
            since_source: period.since_source,
            pending: pendingRow ? {
                duty: pendingRow.pending_duty.duty,
                reason: String(pendingRow.pending_duty?.reason ?? ""),
                reason_id: String(pendingRow.pending_duty?.reason_id ?? ""),
                source: String(pendingRow.pending_duty?.source ?? ""),
            } : null,
            no_answer_count: noAnswer,
            max_no_answer: maxNoAnswer,
            missed_too_many: maxNoAnswer > 0 && noAnswer >= maxNoAnswer,
            queues: rows.length,
        };
    }
    static async companyAgentRows(companyId, userUuids) {
        const { QueueModel, QueueAgentModel } = await this.getMainQueueModels();
        const queues = await QueueModel.find({ company_uuid: companyId }).select("_id domain").lean();
        const queueIds = queues.map((q) => q._id);
        const domain = String(queues.find((q) => q?.domain)?.domain ?? "");
        if (!queueIds.length)
            return { rows: [], domain };
        const filter = { queue_uuid: { $in: queueIds } };
        if (userUuids?.length)
            filter["user_detail.user_uuid"] = { $in: userUuids };
        const rows = await QueueAgentModel.find(filter)
            .select("queue_uuid name status state user_detail last_status_change break_reason pending_duty no_answer_count max_no_answer")
            .lean();
        return { rows: await this.applyPendingDutyAfterCall(QueueAgentModel, rows, domain), domain };
    }
    /* A duty change asked for during a call is parked on the rows as
       pending_duty "for the picker to apply when the call ends" - and nothing
       ever applied it (14 Sep 2026). Applied here, on the next read of the
       rows, the moment no row of that person is on a call any more. */
    static async applyPendingDutyAfterCall(QueueAgentModel, rows, domain) {
        const byUser = new Map();
        for (const r of rows) {
            const u = String(r?.user_detail?.user_uuid ?? "").trim();
            if (!u)
                continue;
            if (!byUser.has(u))
                byUser.set(u, []);
            byUser.get(u).push(r);
        }
        const out = rows.slice();
        for (const [userUuid, mine] of byUser) {
            const pendingRow = mine.find((r) => r?.pending_duty && typeof r.pending_duty === "object");
            if (!pendingRow || mine.some((r) => this.rowOnCall(r)))
                continue;
            const p = pendingRow.pending_duty;
            const now = new Date();
            const nowEpoch = Math.floor(now.getTime() / 1000);
            const breakReason = p.duty === "on_break" ? { id: String(p.reason_id ?? ""), name: String(p.reason ?? "") } : null;
            const set = {
                status: String(p.status ?? ""), state: String(p.state ?? ""), break_reason: breakReason,
                pending_duty: null, last_status_change: nowEpoch, ...(p.duty === "on_duty" ? { no_answer_count: 0 } : {}),
            };
            const ids = mine.map((r) => r._id);
            await QueueAgentModel.updateMany({ _id: { $in: ids } }, { $set: set });
            const before = this.dutySummary(userUuid, mine);
            try {
                await this.recordDuty({
                    userUuid, extension: before.extension, domain,
                    previous: mine[0]?.status ?? "", status: set.status, state: set.state,
                    reason: String(p.reason ?? ""), reasonId: String(p.reason_id ?? ""),
                    source: String(p.source ?? "agent"), by: String(p.by_user_uuid ?? ""), at: now,
                });
            }
            catch (error) {
                console.error("[duty] pending apply: history not written:", error?.message || error);
            }
            for (let i = 0; i < out.length; i += 1) {
                if (ids.some((id) => String(id) === String(out[i]?._id)))
                    out[i] = { ...out[i], ...set };
            }
            this.broadcastDuty(domain, this.dutySummary(userUuid, out.filter((r) => ids.some((id) => String(id) === String(r?._id)))));
            console.log(`[duty] applied the change asked for during a call: ${userUuid} -> ${p.duty}`);
        }
        return out;
    }
    static broadcastDuty(domain, payload) {
        if (!domain)
            return;
        try {
            NatsController_1.NatsController.publish("socket.emitRoom", { socketId: domain, emitter: "agent-duty-update", payload });
        }
        catch (error) {
            console.error("[duty] broadcast failed:", error?.message || error);
        }
    }
    /* The history row. The previous open row for the person is closed first so
       a day reads as durations; the picker does the same for its own rows. */
    static async recordDuty(input) {
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const History = mainDB.models.agent_status_history;
        if (!History)
            return;
        const agent = `${input.extension}@${input.domain}`;
        try {
            const open = await History.findOne({ $or: [{ user_uuid: input.userUuid }, { agent }], ended_at: null })
                .sort({ at: -1 }).select("_id").lean();
            if (open?._id)
                await History.updateOne({ _id: open._id }, { $set: { ended_at: input.at } });
            await History.create({
                agent, extension: input.extension, domain: input.domain, queue_uuid: "",
                user_uuid: input.userUuid, previous_status: input.previous, status: input.status, state: input.state,
                reason: input.reason, reason_id: input.reasonId, source: input.source, by_user_uuid: input.by,
                at: input.at, at_epoch: Math.floor(input.at.getTime() / 1000), ended_at: null,
            });
        }
        catch (error) {
            console.error("[duty] history not recorded:", error?.message || error);
        }
    }
    static async setDuty(request, userData) {
        const companyId = String(userData?.company_uuid ?? "");
        if (!companyId)
            throw new HttpException_1.HttpException(401, "company is required");
        const self = String(userData?.user_uuid ?? "").trim();
        const target = String(request?.user_uuid ?? "").trim() || self;
        const acting = target === self ? "agent" : "supervisor";
        /* The route's RequirePermission is the first gate; this is the same
           question asked of the same resolver, so a caller that reaches the
           repository by another path gets the same answer. */
        const permission = (0, workdayPermissions_1.resolveWorkdayPermission)({ role: userData?.role, key: acting === "supervisor" ? "duty.others" : "duty.own" });
        if (permission.ok === false)
            throw new HttpException_1.HttpException(403, permission.message);
        const action = String(request?.action ?? "").trim();
        const reason = String(request?.reason ?? "").trim().slice(0, 50);
        const reasonId = String(request?.reason_id ?? "").trim().slice(0, 64);
        if (action === "break" && !reason && !reasonId)
            throw new HttpException_1.HttpException(422, "A break needs a reason.");
        const { QueueAgentModel } = await this.getMainQueueModels();
        const { rows, domain } = await this.companyAgentRows(companyId, [target]);
        if (!rows.length)
            throw new HttpException_1.HttpException(404, "This person is not on any queue.");
        const now = new Date();
        const nowEpoch = Math.floor(now.getTime() / 1000);
        const rowIds = rows.map((r) => r._id);
        const before = this.dutySummary(target, rows);
        const useDomain = domain || String(userData?.domain ?? "");
        if (action === "ready") {
            await QueueAgentModel.updateMany({ _id: { $in: rowIds } }, { $set: { no_answer_count: 0 } });
            const after = this.dutySummary(target, rows.map((r) => ({ ...r, no_answer_count: 0 })));
            this.broadcastDuty(useDomain, after);
            return { ...after, applied: true, pending: null };
        }
        const wanted = action === "start"
            ? { status: "Available", state: "Waiting", duty: "on_duty", breakReason: null }
            : action === "break"
                ? { status: "On Break", state: "Idle", duty: "on_break", breakReason: { id: reasonId, name: reason } }
                : { status: "Logged Out", state: "Logged Out", duty: "off_duty", breakReason: null };
        /* On a queue call: park it. The picker applies it when the call ends. */
        if (rows.some((r) => this.rowOnCall(r))) {
            const pending = {
                duty: wanted.duty, status: wanted.status, state: wanted.state,
                reason, reason_id: reasonId, source: acting, by_user_uuid: self, requested_at: nowEpoch,
            };
            await QueueAgentModel.updateMany({ _id: { $in: rowIds } }, { $set: { pending_duty: pending } });
            const after = { ...before, pending: { duty: wanted.duty, reason, reason_id: reasonId, source: acting } };
            this.broadcastDuty(useDomain, after);
            return { ...after, applied: false };
        }
        await QueueAgentModel.updateMany({ _id: { $in: rowIds } }, {
            $set: {
                status: wanted.status, state: wanted.state, break_reason: wanted.breakReason,
                pending_duty: null, last_status_change: nowEpoch,
                ...(action === "start" ? { no_answer_count: 0 } : {}),
            },
        });
        await this.recordDuty({
            userUuid: target, extension: before.extension, domain: useDomain,
            previous: rows[0]?.status ?? "", status: wanted.status, state: wanted.state,
            reason, reasonId, source: acting, by: self, at: now,
        });
        const after = {
            ...before, duty: wanted.duty, reason: action === "break" ? reason : "", reason_id: action === "break" ? reasonId : "",
            since: nowEpoch, pending: null, no_answer_count: action === "start" ? 0 : before.no_answer_count,
            missed_too_many: action === "start" ? false : before.missed_too_many,
        };
        this.broadcastDuty(useDomain, after);
        return { ...after, applied: true };
    }
    /* The newest agent_status_history row per person on the list (row #16: a
       duty period starts at the last duty CHANGE, not the last write to the
       row). One aggregate, matching campaign-api's rows by user_uuid and the
       picker's by agent name. A failure or a missing model gives [] and the
       list falls back to the rows' last_status_change. */
    static async latestDutyChanges(userUuids, agentNames) {
        try {
            const pipeline = (0, DutySince_1.historyPipeline)(userUuids, agentNames);
            if (!pipeline)
                return [];
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const History = mainDB?.models?.agent_status_history;
            if (!History)
                return [];
            const out = await History.aggregate(pipeline);
            return Array.isArray(out) ? out : [];
        }
        catch (error) {
            console.error("[duty] history not read:", error?.message || error);
            return [];
        }
    }
    /** The mirror write behind saveDutyIdleSettings; upsert keeps this a one-row-per-company table. */
    static async saveDutyIdleSettings(request, userData) {
        const companyId = String(userData?.company_uuid ?? "");
        if (!companyId)
            throw new HttpException_1.HttpException(401, "company is required");
        const minutes = Math.max(0, Math.min(480, Math.round(Number(request?.idle_signout_minutes) || 0)));
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const SettingsModel = mainDB?.models?.company_duty_settings;
        if (!SettingsModel)
            throw new HttpException_1.HttpException(500, "duty settings store is not available");
        await SettingsModel.updateOne({ company_uuid: companyId }, { $set: { idle_signout_minutes: minutes, updated_at: new Date() } }, { upsert: true });
        return { idle_signout_minutes: minutes };
    }
    /**
     * Every person on the company's queues who is currently on duty or on
     * break, with the one signal the idle sweep needs about each: are they
     * connected right now, and if not, since when. Read-only; the sweep
     * itself (DutyIdleSweepRunner) decides who actually gets signed out.
     */
    static async companyDutyIdleCandidates(companyId) {
        const { rows } = await this.companyAgentRows(companyId);
        if (!rows.length)
            return [];
        const byUser = new Map();
        for (const row of rows) {
            const uuid = String(row?.user_detail?.user_uuid ?? "").trim();
            if (!uuid)
                continue;
            if (!byUser.has(uuid))
                byUser.set(uuid, []);
            byUser.get(uuid).push(row);
        }
        if (!byUser.size)
            return [];
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const SessionModel = mainDB?.models?.user_session;
        const sessions = SessionModel
            ? await SessionModel.find({ userUuid: { $in: Array.from(byUser.keys()) } }).select("userUuid online lastSeen").lean()
            : [];
        const sessionByUser = new Map(sessions.map((s) => [String(s?.userUuid ?? "").trim(), s]));
        const lower = (v) => String(v ?? "").trim().toLowerCase();
        return Array.from(byUser.entries()).map(([userUuid, userRows]) => {
            const session = sessionByUser.get(userUuid);
            return {
                userUuid,
                alreadyLoggedOut: userRows.every((r) => lower(r?.status) === "logged out"),
                onDutyOrBreak: userRows.some((r) => lower(r?.status) === "available" || lower(r?.status) === "on break"),
                online: Boolean(session?.online),
                lastSeenMs: session?.lastSeen ? new Date(session.lastSeen).getTime() : null,
            };
        });
    }
    /**
     * The system's own hand on the same lever setDuty gives an agent or a
     * supervisor: every one of this person's queue rows to Logged Out, the
     * history row closed and reopened with source "system", the same
     * broadcast. No permission check - nothing asked for this on the
     * person's behalf, the idle sweep decided it from their own silence.
     * A person who came back and is now mid-call is left alone: signing out
     * from under a live call is worse than the delay of catching them on the
     * next pass.
     */
    static async signOutIdleAgent(companyId, userUuid, reason) {
        const { rows, domain } = await this.companyAgentRows(companyId, [userUuid]);
        if (!rows.length)
            return false;
        if (rows.some((r) => this.rowOnCall(r)))
            return false;
        const now = new Date();
        const nowEpoch = Math.floor(now.getTime() / 1000);
        const rowIds = rows.map((r) => r._id);
        const before = this.dutySummary(userUuid, rows);
        const { QueueAgentModel } = await this.getMainQueueModels();
        await QueueAgentModel.updateMany({ _id: { $in: rowIds } }, { $set: { status: "Logged Out", state: "Logged Out", break_reason: null, pending_duty: null, last_status_change: nowEpoch } });
        await this.recordDuty({
            userUuid, extension: before.extension, domain,
            previous: rows[0]?.status ?? "", status: "Logged Out", state: "Logged Out",
            reason, reasonId: "idle_timeout", source: "system", by: "", at: now,
        });
        this.broadcastDuty(domain, { ...before, duty: "off_duty", reason: "", reason_id: "", since: nowEpoch, pending: null });
        return true;
    }
    /* Everyone on the company's queues, one row per person. */
    static async listDuty(request, userData) {
        const companyId = String(userData?.company_uuid ?? "");
        if (!companyId)
            throw new HttpException_1.HttpException(401, "company is required");
        const wanted = Array.isArray(request?.user_uuids) ? request.user_uuids.map((u) => String(u ?? "").trim()).filter(Boolean) : [];
        const { rows } = await this.companyAgentRows(companyId, wanted.length ? wanted : undefined);
        const byUser = new Map();
        for (const row of rows) {
            const detail = row?.user_detail && typeof row.user_detail === "object" ? row.user_detail : {};
            const uuid = String(detail?.user_uuid ?? "").trim();
            if (!uuid)
                continue;
            if (!byUser.has(uuid))
                byUser.set(uuid, []);
            byUser.get(uuid).push(row);
        }
        /* The start of each person's period from the duty history, one read for the whole list. */
        const changes = await this.latestDutyChanges(Array.from(byUser.keys()), (0, DutySince_1.agentNamesOf)(rows));
        return {
            rows: Array.from(byUser.entries()).map(([uuid, list]) => this.dutySummary(uuid, list, (0, DutySince_1.latestChangeFor)(changes, uuid, (0, DutySince_1.agentNamesOf)(list)))),
            now: Math.floor(Date.now() / 1000),
        };
    }
    /**
     * A person's seat in every queue of the company: mark it suspended, restore
     * it exactly, or remove it. Called by default-api when a person is
     * suspended / reactivated / removed / restored / purged. See
     * services/queueMembership.ts for what each action does to the queue
     * record, the agent row and the tier row. Queues are read one by one and
     * each one is finished before the next, so a failure part-way leaves
     * whole queues either done or untouched.
     */
    static async setMemberState(request, userData) {
        const { QueueModel, QueueAgentModel, QueueTierModel } = await this.getMainQueueModels();
        const user_uuid = String(request?.user_uuid ?? "").trim();
        const action = String(request?.action ?? "").trim();
        const reason = String(request?.reason ?? action);
        if (!user_uuid)
            throw new HttpException_1.HttpException(422, "user_uuid is required");
        if (!queueMembership_1.MEMBERSHIP_ACTIONS.includes(action))
            throw new HttpException_1.HttpException(422, `action must be one of ${queueMembership_1.MEMBERSHIP_ACTIONS.join(", ")}`);
        const companyId = String(userData?.company_uuid ?? "");
        if (!companyId)
            throw new HttpException_1.HttpException(401, "company is required");
        const now = new Date();
        const queues = await QueueModel.find({
            company_uuid: companyId,
            $or: [{ "members.user_uuid": user_uuid }, { "members.value": user_uuid }],
        }).select("_id extension domain members").lean();
        const summary = { action, user_uuid, queues_touched: 0, members_changed: 0, agents_changed: 0, tiers_changed: 0, queues: [] };
        for (const queue of queues) {
            const result = (0, queueMembership_1.applyToMembers)(queue.members, user_uuid, action, now, reason);
            if (result.changed) {
                await QueueModel.updateOne({ _id: queue._id, company_uuid: companyId }, { $set: { members: result.members } });
                summary.members_changed += result.changed;
            }
            const domain = queue.domain || userData?.domain;
            const extensions = Array.from(new Set(result.matched.map((m) => String(m?.extension ?? "").trim()).concat(String(request?.extension ?? "").trim()).filter(Boolean)));
            const agentFilter = { queue_uuid: queue._id, "user_detail.user_uuid": user_uuid };
            const tierFilter = {
                queue: (0, queueMembership_1.agentName)(queue.extension, domain),
                agent: { $in: extensions.map((ext) => (0, queueMembership_1.agentName)(ext, domain)) },
            };
            const agentUpdate = (0, queueMembership_1.agentUpdateFor)(action, now, reason);
            const agents = agentUpdate
                ? await QueueAgentModel.updateMany(agentFilter, agentUpdate)
                : await QueueAgentModel.deleteMany(agentFilter);
            summary.agents_changed += Number(agents?.modifiedCount ?? agents?.deletedCount ?? 0);
            if (extensions.length) {
                const tierUpdate = (0, queueMembership_1.tierUpdateFor)(action, now, reason);
                const tiers = tierUpdate
                    ? await QueueTierModel.updateMany(tierFilter, tierUpdate)
                    : await QueueTierModel.deleteMany(tierFilter);
                summary.tiers_changed += Number(tiers?.modifiedCount ?? tiers?.deletedCount ?? 0);
            }
            summary.queues_touched++;
            summary.queues.push(String(queue._id));
        }
        console.log(`QueueRepository.setMemberState ${action} ${user_uuid} (${reason}) company=${companyId}: ${summary.queues_touched} queue(s), ${summary.members_changed} member(s), ${summary.agents_changed} agent row(s), ${summary.tiers_changed} tier row(s)`);
        return summary;
    }
    /* Presence <-> duty (decision D-7, 9 Sep 2026).

       The presence service reports whether the person has a web, mobile or
       desktop session. That signal must never change the duty they chose:
       a browser connecting only clears a pending disconnect; the last web
       session dropping keeps the status, stamps `disconnected_at` (the
       picker then skips the row) and, after the grace window, the sweeper
       signs the person out of every queue. A mobile or desktop session
       keeps them exactly as they are. Rules live in QueueDutyPlan. */
    static DISCONNECT_SWEEP_MS = 15000;
    static disconnectSweeper = null;
    static DUTY_ROW_FIELDS = "queue_uuid name status state user_detail disconnected_at last_status_change break_reason";
    static async queueAgentStatus(request) {
        const normalizedUserUuid = String(request?.user_uuid ?? "").trim();
        if (!normalizedUserUuid) {
            throw new HttpException_1.HttpException(422, "user_uuid is required");
        }
        if (typeof request?.webOnline !== "boolean") {
            throw new HttpException_1.HttpException(422, "webOnline must be true or false");
        }
        const { QueueAgentModel: queueAgentModel } = await this.getMainQueueModels();
        const escapedUserUuid = CommonHelper_1.default.escapeRegex(normalizedUserUuid);
        const rows = await queueAgentModel.find({
            $or: [
                { "user_detail.user_uuid": normalizedUserUuid },
                { user_detail: { $type: "string", $regex: escapedUserUuid } },
            ],
        }).select(this.DUTY_ROW_FIELDS).lean();
        const now = Math.floor(Date.now() / 1000);
        const plan = (0, QueueDutyPlan_1.planPresence)(rows, {
            webOnline: request.webOnline,
            mobileOnline: request?.mobileOnline === true,
            desktopOnline: request?.desktopOnline === true,
        }, now);
        for (const change of plan.changes) {
            await queueAgentModel.updateOne({ _id: change.row._id }, { $set: change.set });
        }
        this.ensureDisconnectSweeper();
        NatsController_1.NatsController.publishEvent("socket.emitSocketId", {
            socketId: normalizedUserUuid,
            emitter: "queue-agent-status",
            payload: { action: plan.action, reason: plan.reason },
        });
        return {
            success: true,
            message: "Queue agent presence applied",
            action: plan.action,
            reason: plan.reason,
            rows: rows.length,
            changed: plan.changes.length,
        };
    }
    /* Started on the first presence event; one timer per process. */
    static ensureDisconnectSweeper() {
        if (this.disconnectSweeper)
            return;
        const timer = setInterval(() => {
            this.sweepDisconnected().catch((error) => {
                console.error("[duty] disconnect sweep failed:", error?.message || error);
            });
        }, this.DISCONNECT_SWEEP_MS);
        timer?.unref?.();
        this.disconnectSweeper = timer;
    }
    /* Signs out everybody whose grace window has run out, one history row and
       one broadcast per person. Returns how many rows changed. */
    static async sweepDisconnected(now = Math.floor(Date.now() / 1000)) {
        const { QueueModel: queueModel, QueueAgentModel: queueAgentModel } = await this.getMainQueueModels();
        const defaultGrace = (0, QueueDutyPlan_1.graceSeconds)(process.env.QUEUE_DISCONNECT_GRACE_SECONDS);
        /* Every row past the shortest window any company may choose; each
           row is then judged against its own company's window. */
        const rows = await queueAgentModel.find({ disconnected_at: { $gt: 0, $lte: now - QueueDutyPlan_1.MIN_GRACE_SECONDS } })
            .select(this.DUTY_ROW_FIELDS).lean();
        if (!rows.length)
            return 0;
        const graceOf = await this.graceResolver(queueModel, rows, defaultGrace);
        /* Presence is the truth about a live session. A disconnect stamp that
           a reconnect never cleared (a page reload connects the new socket
           before the old one drops) must not sign anybody out: the stamp is
           cleared and the person stays as they were. */
        const liveRows = await (async () => {
            try {
                const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
                const UserSession = mainDB.models.user_session;
                const uuids = [...new Set(rows.map((r) => String(r?.user_detail?.user_uuid || "")).filter(Boolean))];
                if (!UserSession || !uuids.length)
                    return rows;
                const sessions = await UserSession.find({ userUuid: { $in: uuids } }, { userUuid: 1, webOnline: 1, mobileOnline: 1, desktopOnline: 1, online: 1, socketId: 1 }).lean();
                /* A live socket of any kind means the person's client is there.
                   The presence service has reported webOnline false while
                   `online` was true and a socket remained (10 Sep 08:56:39Z),
                   and the three device flags alone would then sign the person
                   out with their tab open. */
                const present = (s) => s?.webOnline === true || s?.mobileOnline === true || s?.desktopOnline === true
                    || s?.online === true || (Array.isArray(s?.socketId) && s.socketId.length > 0);
                const onlineNow = new Set(sessions.filter(present).map((s) => String(s.userUuid)));
                const keep = [];
                for (const row of rows) {
                    if (onlineNow.has(String(row?.user_detail?.user_uuid || ""))) {
                        await queueAgentModel.updateOne({ _id: row._id }, { $set: { state: (0, QueueDutyPlan_1.restingState)((0, QueueDutyPlan_1.dutyOf)(row)), disconnected_at: 0 } });
                        console.warn(`[duty] disconnect stamp cleared for ${row?.name}: presence says the person is online`);
                    }
                    else
                        keep.push(row);
                }
                return keep;
            }
            catch (error) {
                console.error("[duty] presence re-check failed, sweeping as before:", error?.message || error);
                return rows;
            }
        })();
        const changes = (0, QueueDutyPlan_1.planSweepBy)(liveRows, now, graceOf);
        if (!changes.length)
            return 0;
        const first = changes[0].set;
        await queueAgentModel.updateMany({ _id: { $in: changes.map((c) => c.row._id) } }, { $set: first });
        for (const [userUuid, userRows] of (0, QueueDutyPlan_1.groupByUser)(changes.map((c) => c.row))) {
            await this.recordDisconnectTimeout(userUuid, userRows, now);
            this.broadcastDisconnectTimeout(userUuid, userRows, now);
        }
        return changes.length;
    }
    /* Company-wide queue settings (section `queue` of company_settings, owned
       by tenant-api in tenant MySQL). This service has no MySQL client, so the
       gateway forwards every save of that section to queue/company-settings
       and the sweeper reads the mirror below. Merge, never replace: only the
       keys the request names change. */
    static SETTINGS_MANAGER_ROLES = ["ADMIN", "SUB-ADMIN", "MANAGER", "SUPER-ADMIN"];
    static async saveCompanyQueueSettings(request, userData) {
        const companyId = String(userData?.company_uuid ?? "");
        if (!companyId)
            throw new HttpException_1.HttpException(401, "company is required");
        const role = String(userData?.role ?? "").toUpperCase();
        if (!this.SETTINGS_MANAGER_ROLES.includes(role)) {
            throw new HttpException_1.HttpException(403, "Only an administrator or manager can change the company's queue settings.");
        }
        const settings = request?.settings && typeof request.settings === "object" ? request.settings : {};
        const set = { updated_by: String(userData?.user_uuid ?? "") };
        if (Object.prototype.hasOwnProperty.call(settings, "disconnect_grace_seconds")) {
            set.disconnect_grace_seconds = (0, QueueDutyPlan_1.companyGraceSeconds)(settings.disconnect_grace_seconds);
        }
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const Model = mainDB.models.company_queue_settings;
        if (!Model)
            throw new HttpException_1.HttpException(500, "company_queue_settings model is not registered");
        const row = await Model.findOneAndUpdate({ company_uuid: companyId }, { $set: set, $setOnInsert: { company_uuid: companyId } }, { upsert: true, returnDocument: "after", lean: true });
        const chosen = (0, QueueDutyPlan_1.companyGraceSeconds)(row?.disconnect_grace_seconds);
        return {
            company_uuid: companyId,
            disconnect_grace_seconds: chosen,
            effective_grace_seconds: chosen ?? (0, QueueDutyPlan_1.graceSeconds)(process.env.QUEUE_DISCONNECT_GRACE_SECONDS),
        };
    }
    /* company uuid -> the grace window it chose; companies without one are absent. */
    static async companyGraceMap(companyIds) {
        const out = new Map();
        const ids = Array.from(new Set(companyIds.map((c) => String(c ?? "").trim()).filter(Boolean)));
        if (!ids.length)
            return out;
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const Model = mainDB.models.company_queue_settings;
        if (!Model)
            return out;
        const rows = await Model.find({ company_uuid: { $in: ids } }).select("company_uuid disconnect_grace_seconds").lean();
        for (const row of rows) {
            const grace = (0, QueueDutyPlan_1.companyGraceSeconds)(row?.disconnect_grace_seconds);
            if (grace !== null)
                out.set(String(row.company_uuid), grace);
        }
        return out;
    }
    /* A function answering "how long is this row's grace window": its queue's
       company's own choice, else the process default. Two small reads for the
       whole sweep, whatever the number of rows. */
    static async graceResolver(queueModel, rows, defaultGrace) {
        const queueIds = Array.from(new Set(rows.map((r) => String(r?.queue_uuid ?? "")).filter(Boolean)));
        const queues = queueIds.length
            ? await queueModel.find({ _id: { $in: queueIds } }).select("_id company_uuid").lean()
            : [];
        const companyOfQueue = new Map(queues.map((q) => [String(q._id), String(q?.company_uuid ?? "")]));
        const graceOfCompany = await this.companyGraceMap(Array.from(companyOfQueue.values()));
        return (row) => graceOfCompany.get(companyOfQueue.get(String(row?.queue_uuid ?? "")) ?? "") ?? defaultGrace;
    }
    /* Same shape as the duty history the agent-workday work writes (agent,
       extension, domain, previous_status, status, state, reason, source, at). */
    static async recordDisconnectTimeout(userUuid, rows, now) {
        try {
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const History = mainDB.models.agent_status_history;
            if (!History)
                return;
            const first = rows[0] || {};
            const detail = first?.user_detail && typeof first.user_detail === "object" ? first.user_detail : {};
            const name = String(first?.name ?? "");
            const extension = String(detail?.extension ?? "").trim() || name.split("@")[0];
            const domain = name.includes("@") ? name.split("@")[1] : "";
            const at = new Date(now * 1000);
            const agent = `${extension}@${domain}`;
            const open = await History.findOne({ $or: [{ user_uuid: userUuid }, { agent }], ended_at: null })
                .sort({ at: -1 }).select("_id").lean();
            if (open?._id)
                await History.updateOne({ _id: open._id }, { $set: { ended_at: at } });
            await History.create({
                agent, extension, domain, queue_uuid: "",
                user_uuid: userUuid, previous_status: String(first?.status ?? ""), status: "Logged Out", state: "Logged Out",
                reason: "Signed out after a lost connection", reason_id: "disconnect-timeout", source: "system", by_user_uuid: "",
                at, at_epoch: now, ended_at: null,
            });
        }
        catch (error) {
            console.error("[duty] disconnect history not recorded:", error?.message || error);
        }
    }
    /* The same room event the duty controls already listen to. Where the
       duty summary helper exists (production carries it) it is used; otherwise
       the minimal shape is sent. */
    static broadcastDisconnectTimeout(userUuid, rows, now) {
        try {
            const first = rows[0] || {};
            const name = String(first?.name ?? "");
            const domain = name.includes("@") ? name.split("@")[1] : "";
            if (!domain)
                return;
            const summarise = this.dutySummary;
            const payload = typeof summarise === "function"
                ? { ...summarise.call(this, userUuid, rows.map((r) => ({ ...r, status: "Logged Out", state: "Logged Out", break_reason: null, last_status_change: now }))), source: "system", reason_id: "disconnect-timeout" }
                : { user_uuid: userUuid, duty: "off_duty", on_call: false, reason: "", reason_id: "disconnect-timeout", since: now, pending: null, source: "system", queues: rows.length };
            NatsController_1.NatsController.publishEvent("socket.emitRoom", { socketId: domain, emitter: "agent-duty-update", payload });
        }
        catch (error) {
            console.error("[duty] disconnect broadcast failed:", error?.message || error);
        }
    }
    static async getQueueInvolvement(request, userData) {
        try {
            const { QueueModel } = await this.getMainQueueModels();
            const company_uuid = userData?.company_uuid;
            const userId = userData?.user_uuid;
            const filters = request?.filter ?? [];
            const search = request?.search;
            const matchStage = {
                company_uuid,
                type: 'QUEUE',
                $or: [
                    { 'members.user_uuid': userId },
                    { 'manager.user_uuid': String(userData.user_uuid) },
                ],
            };
            if (filters.length > 0) {
                for (const filter of filters) {
                    matchStage[filter.key] = {
                        $regex: filter.value,
                        $options: 'i',
                    };
                }
            }
            if (search) {
                matchStage.name = {
                    $regex: search,
                    $options: 'i',
                };
            }
            const queueList = await QueueModel.aggregate([
                { $match: matchStage },
                {
                    $lookup: {
                        from: 'agents',
                        let: {
                            queueId: '$_id',
                            userId: userId,
                        },
                        pipeline: [
                            {
                                $match: {
                                    $expr: {
                                        $and: [
                                            { $eq: ['$queue_uuid', '$$queueId'] },
                                            {
                                                $eq: [
                                                    { $toString: '$user_detail.user_uuid' },
                                                    '$$userId',
                                                ],
                                            },
                                        ],
                                    },
                                },
                            },
                            {
                                $project: {
                                    status: 1,
                                    state: 1,
                                },
                            },
                        ],
                        as: 'agent',
                    },
                },
                {
                    $project: {
                        uuid: '$_id',
                        name: 1,
                        site_uuid: 1,
                        manager: 1,
                        members: 1,
                        extension: 1,
                        settings: 1,
                        agent: 1,
                    },
                },
            ]);
            return queueList;
        }
        catch (error) {
            throw new HttpException_1.HttpException(422, error?.message);
        }
    }
    static async getRoleBasedQueue(request, userData) {
        try {
            const { QueueModel } = await this.getMainQueueModels();
            const { filters } = request;
            const query = { company_uuid: userData?.company_uuid };
            if (filters?.length > 0) {
                filters.forEach(({ key, value }) => {
                    if (key === 'type') {
                        query.type = value;
                    }
                });
            }
            return await QueueModel.find(query).select('uuid name site_uuid members').lean();
        }
        catch (error) {
            throw new HttpException_1.HttpException(422, `${error?.message}`);
        }
    }
    /* in-queue callbacks: begin */
    /**
     * Callers who asked to be called back and are still holding a place on
     * this company's queues, oldest place first. Read from the ledger the
     * queue picker keeps (queue_callbacks): pending, being rung, or answered
     * and back in the queue. `queue_uuid` narrows it to one queue.
     */
    static async listCallbacks(request, userData) {
        try {
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const model = mainDB.models.queue_callbacks;
            const query = {
                company_uuid: userData?.company_uuid,
                status: { $in: ["pending", "dialing", "answered"] },
            };
            const queueUuid = String(request?.queue_uuid || "").trim();
            if (queueUuid)
                query.queue_id = queueUuid;
            const rows = await model.find(query).sort({ first_seen: 1, _id: 1 }).limit(500).lean();
            const now = Math.floor(Date.now() / 1000);
            const list = rows.map((row) => ({
                id: String(row._id),
                queue_uuid: String(row.queue_id || ""),
                queue_name: String(row.queue_name || ""),
                number: String(row.number || ""),
                caller_name: String(row.caller_name || ""),
                status: String(row.status || ""),
                requested_at: Number(row.requested_at) || 0,
                first_seen: Number(row.first_seen) || 0,
                position_at_request: Number(row.position_at_request) || 0,
                wait_so_far: Number(row.wait_so_far) || 0,
                /* Seconds since the original call joined: what a live caller in
                   the same place would show as their wait. */
                holding_for: Math.max(0, now - (Number(row.first_seen) || Number(row.requested_at) || now)),
                attempts: Number(row.attempts) || 0,
                max_attempts: Number(row.max_attempts) || 0,
                next_attempt_at: Number(row.next_attempt_at) || 0,
                expires_at: Number(row.expires_at) || 0,
                outcome: String(row.outcome || ""),
            }));
            const by_queue = {};
            list.forEach((row) => {
                by_queue[row.queue_uuid] = (by_queue[row.queue_uuid] || 0) + 1;
            });
            return { count: list.length, by_queue, rows: list };
        }
        catch (error) {
            throw new HttpException_1.HttpException(422, `${error?.message}`);
        }
    }
    /**
     * A supervisor withdraws a callback: the picker never rings it. Only this
     * company's own, and only while it is still open; the row is kept, marked
     * cancelled, so the report can still count the request.
     */
    static async cancelCallback(request, userData) {
        try {
            const id = String(request?.id || "").trim();
            if (!id)
                throw new HttpException_1.HttpException(422, "A callback id is required.");
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const model = mainDB.models.queue_callbacks;
            const now = Math.floor(Date.now() / 1000);
            const result = await model.updateOne({ _id: id, company_uuid: userData?.company_uuid, status: { $in: ["pending", "dialing", "answered"] } }, { $set: { status: "cancelled", outcome: "cancelled", by: String(userData?.user_uuid || ""), dial_deadline: 0, updated_at: now } });
            if (!result?.matchedCount)
                throw new HttpException_1.HttpException(404, "No open callback with that id.");
            return { id, status: "cancelled" };
        }
        catch (error) {
            throw new HttpException_1.HttpException(error?.status || 422, `${error?.message}`);
        }
    }
}
exports.QueueRepository = QueueRepository;


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/repositories/QueueRepository.ts?
}