"use strict";
/* Who may join a contact centre, and what a department may have as a member.
 *
 * WHERE THIS GATE CAN AND CANNOT LIVE - measured, not assumed
 *
 * A contact centre's roster is written by campaign-api's QueueRepository.upsert
 * (repo /home/ucaas/UCAAS/mcm-repos/campaign-api, live
 * /var/www/prod/campaign-api/dist/src/index.js on 181). Three things about it
 * decide the shape of this file:
 *
 *   1. campaign-api HAS NO SQL CLIENT. Its package.json carries mongoose,
 *      redis, nats and bullmq, and no mysql / sequelize / knex. Its own live
 *      comments say it reads tenant MySQL "through tenant-api over localhost
 *      because campaign-api has no MySQL client". `companies.licenses` exists
 *      there as a mongoose field on CompaniesModel and is READ NOWHERE: the
 *      whole-tree grep for licens|seat|company_licenses returns that field, its
 *      interface, and five uses of the English word "seat" in comments.
 *      Control for that zero: the same grep style over the same tree finds 278
 *      hits for company_uuid, and the live bundle yields 1 hit for `licenses`,
 *      which is that same field. So the licence pool is unreachable from the
 *      place the roster is written.
 *
 *   2. There is NO "add one agent" endpoint. `queue/upsert` sends the WHOLE
 *      roster and replaces it; `queue/member/state` can only suspend, restore
 *      or remove a seat that already exists. So the question is never "may this
 *      one person join" - it is "may this whole roster stand", which is what
 *      planBulkJoin answers.
 *
 *   3. The roster write is NOT transactional. campaign-api deletes every Tier
 *      and Agent row for the queue and re-inserts them, with no session. That
 *      is its own defect and not this lane's to fix.
 *
 * SO THE GATE IS HERE, IN THE PROXY, BEFORE THE FORWARD. default-api's
 * CallQueueControllerNew is the only path the product uses to reach
 * queue/upsert, and it runs on the gateway, where the licence pool is. A
 * refusal here means campaign-api is never called, so nothing partial is
 * written - which is the atomicity that is actually available. It is NOT a
 * database constraint: anything calling campaign-api directly bypasses it, and
 * the README says so rather than implying otherwise.
 *
 * NOTHING HERE TOUCHES BILLING. A seat is counted, never bought. `companies.licenses`
 * and `company_licenses` are read and never written: buying a licence is a
 * charge, and a charge is not something a member picker makes.
 */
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
exports.licenceCeiling = licenceCeiling;
exports.currentMemberships = currentMemberships;
exports.seatState = seatState;
exports.checkRoster = checkRoster;
exports.leavingFreesSeat = leavingFreesSeat;
exports.summaryFor = summaryFor;
exports.roomsFor = roomsFor;
exports.checkDepartmentMembers = checkDepartmentMembers;
const sequelize_1 = require("sequelize");
const Company_1 = __importDefault(require("../models/Company"));
const CompanyLicense_1 = __importDefault(require("../models/CompanyLicense"));
const QueueModel_1 = __importDefault(require("../models/QueueModel"));
const SipDevice_1 = __importDefault(require("../models/SipDevice"));
const contactCentreLicences_1 = require("../lib/c12/contactCentreLicences");
const roomOperators_1 = require("../lib/c12/roomOperators");
/* ---- The licence pool ----------------------------------------------------- */
/**
 * How many seats this company has.
 *
 * `companies.licenses` is the number bought. `company_licenses` is the per-seat
 * table UserController counts "used" from, where a row with a user_uuid and no
 * revocation is one in use. The ceiling is the larger reading of the two - a
 * company whose company_licenses rows have drifted below what it paid for must
 * not be refused seats it owns.
 */
function licenceCeiling(company_uuid) {
    return __awaiter(this, void 0, void 0, function* () {
        const company = yield Company_1.default.findOne({
            where: { uuid: company_uuid },
            attributes: ["uuid", "licenses"],
            raw: true,
        });
        const bought = Number(company === null || company === void 0 ? void 0 : company.licenses);
        const rows = yield CompanyLicense_1.default.findAll({
            where: { company_uuid, is_license_revoked: { [sequelize_1.Op.not]: true } },
            attributes: ["uuid"],
            raw: true,
        });
        const provisioned = rows.length;
        const ceiling = Math.max(Number.isFinite(bought) ? bought : 0, provisioned);
        return ceiling > 0 ? ceiling : null;
    });
}
/**
 * Everybody already sitting in a contact centre, one entry per membership.
 *
 * A seat follows the PERSON, not the membership: somebody in three queues holds
 * one licence. `usedSeats` counts distinct people, which is why this returns
 * memberships rather than a number.
 */
function currentMemberships(company_uuid) {
    return __awaiter(this, void 0, void 0, function* () {
        const queues = yield QueueModel_1.default.find({ company_uuid }).select({ _id: 1, members: 1 }).lean();
        const out = [];
        (queues || []).forEach((queue) => {
            const members = Array.isArray(queue === null || queue === void 0 ? void 0 : queue.members) ? queue.members : [];
            members.forEach((member) => {
                var _a, _b, _c;
                /* A room phone holds no licence: there is nobody behind it. */
                if ((0, roomOperators_1.isRoomMember)(member))
                    return;
                const userUuid = String((_b = (_a = member === null || member === void 0 ? void 0 : member.user_uuid) !== null && _a !== void 0 ? _a : member === null || member === void 0 ? void 0 : member.value) !== null && _b !== void 0 ? _b : "").trim();
                if (userUuid)
                    out.push({ queue_uuid: String((_c = queue._id) !== null && _c !== void 0 ? _c : ""), user_uuid: userUuid });
            });
        });
        return out;
    });
}
function seatState(company_uuid) {
    return __awaiter(this, void 0, void 0, function* () {
        const [licensed, memberships] = yield Promise.all([
            licenceCeiling(company_uuid),
            currentMemberships(company_uuid),
        ]);
        return { licensed, memberships };
    });
}
/**
 * May this roster stand?
 *
 * `queue_uuid` is the queue being saved: its CURRENT members are taken out of
 * the count first, because re-saving a queue must not charge again for the
 * people already in it. Everybody else's memberships stay in, because they are
 * still holding their seats.
 *
 * The refusal is the exact sentence the decision module produces:
 *   "No contact-centre licences left - N of N in use."
 */
function checkRoster(company_uuid, queue_uuid, member_user_uuids) {
    return __awaiter(this, void 0, void 0, function* () {
        const [licensed, all] = yield Promise.all([
            licenceCeiling(company_uuid),
            currentMemberships(company_uuid),
        ]);
        const others = queue_uuid
            ? all.filter((entry) => entry.queue_uuid !== String(queue_uuid))
            : all;
        const state = { licensed, memberships: others };
        const plan = (0, contactCentreLicences_1.planBulkJoin)(state, member_user_uuids.map((uuid) => String(uuid !== null && uuid !== void 0 ? uuid : "").trim()).filter(Boolean));
        return Object.assign(Object.assign({}, plan), { summary: (0, contactCentreLicences_1.seatSummary)(state) });
    });
}
/** Does leaving this queue give a seat back? Only on the person's last one. */
function leavingFreesSeat(company_uuid, user_uuid, queue_uuid) {
    return __awaiter(this, void 0, void 0, function* () {
        const memberships = yield currentMemberships(company_uuid);
        return (0, contactCentreLicences_1.freesSeatOnLeave)(memberships, user_uuid, queue_uuid);
    });
}
/** "3 of 5 contact-centre licences in use", for the picker's header. */
function summaryFor(company_uuid) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a;
        const state = yield seatState(company_uuid);
        return { summary: (0, contactCentreLicences_1.seatSummary)(state), used: (0, contactCentreLicences_1.usedSeats)(state.memberships), licensed: (_a = state.licensed) !== null && _a !== void 0 ? _a : null };
    });
}
/* ---- Rooms as members ----------------------------------------------------- */
/** The room phones this company has, for a member picker. */
function roomsFor(company_uuid, site_uuid) {
    return __awaiter(this, void 0, void 0, function* () {
        const rows = yield SipDevice_1.default.findAll({
            where: { company_uuid },
            attributes: ["uuid", "sip_username", "site_uuid", "user_uuid", "label"],
            raw: true,
        });
        const devices = rows.map((row) => {
            var _a, _b;
            return ({
                uuid: row.uuid,
                label: row.label || "",
                sip_username: row.sip_username || "",
                site_uuid: (_a = row.site_uuid) !== null && _a !== void 0 ? _a : null,
                user_uuid: (_b = row.user_uuid) !== null && _b !== void 0 ? _b : null,
            });
        });
        return (0, roomOperators_1.roomsForPicker)(devices, site_uuid !== null && site_uuid !== void 0 ? site_uuid : null);
    });
}
/**
 * A department's member list, with rooms allowed and never given authority.
 *
 * tenant-api validates NOTHING on this list - its department upsert checks the
 * department's own name and nothing else, and stores `members` verbatim into a
 * MySQL JSON column. So this is the only gate there is, and it runs in
 * default-api's proxy before the forward.
 *
 * A room may ring with the team. A room may not be the group's manager and may
 * not hold a supervisor, manager or admin role, because there is nobody behind
 * it to supervise anybody.
 */
function checkDepartmentMembers(members, manager, rooms) {
    var _a, _b, _c, _d;
    const list = Array.isArray(members) ? members : [];
    const byUuid = new Map(rooms.map((device) => [device.uuid, device]));
    const byExtension = new Map(rooms.map((device) => [(0, roomOperators_1.roomAsMember)(device).value, device]));
    const marked = [];
    for (const member of list) {
        /* A caller may name a room by device_uuid, or the entry may already be
           marked. An entry whose extension happens to be a room's is marked
           too, so a list saved before this existed is read correctly. */
        const device = ((member === null || member === void 0 ? void 0 : member.device_uuid) && byUuid.get(member.device_uuid))
            || ((member === null || member === void 0 ? void 0 : member.member_kind) === "room" && byExtension.get(String((_a = member === null || member === void 0 ? void 0 : member.value) !== null && _a !== void 0 ? _a : "")))
            || (!(member === null || member === void 0 ? void 0 : member.user_uuid) && !(member === null || member === void 0 ? void 0 : member.email) && byExtension.get(String((_b = member === null || member === void 0 ? void 0 : member.value) !== null && _b !== void 0 ? _b : "")));
        const entry = device ? Object.assign(Object.assign({}, (0, roomOperators_1.roomAsMember)(device)), { role: (_c = member === null || member === void 0 ? void 0 : member.role) !== null && _c !== void 0 ? _c : null }) : member;
        const verdict = (0, roomOperators_1.canRoomHoldRole)(entry, entry === null || entry === void 0 ? void 0 : entry.role);
        if (!verdict.ok)
            return { ok: false, message: verdict.message };
        marked.push(entry);
    }
    const managerEntry = manager && typeof manager === "object" ? manager : null;
    if (managerEntry) {
        const device = (managerEntry.device_uuid && byUuid.get(managerEntry.device_uuid))
            || (!managerEntry.user_uuid && !managerEntry.email && byExtension.get(String((_d = managerEntry.value) !== null && _d !== void 0 ? _d : "")));
        const resolved = device ? (0, roomOperators_1.roomAsMember)(device) : managerEntry;
        const verdict = (0, roomOperators_1.checkGroupManager)(resolved);
        if (!verdict.ok)
            return { ok: false, message: verdict.message };
    }
    return { ok: true, members: marked };
}
/* WHY THERE IS NO checkContactCentreMembers HERE.
 *
 * A room phone cannot be a contact-centre member today and this lane is not
 * making it one. Measured in campaign-api, repo and live bundle on 181:
 *
 *   - `queue/upsert` validates its body with Joi BEFORE the handler runs, and
 *     `userSchema` makes extension, name, email (a real e-mail), role AND
 *     user_uuid all required(). The roster is `.unique('user_uuid')`. A room
 *     has no user, no mailbox and no e-mail, so every such entry is refused
 *     with a 422 before anything of ours is consulted.
 *   - `setMemberState` finds a seat by `user_detail.user_uuid`, so a member
 *     without one could never afterwards be suspended or removed.
 *   - `carryMarkers` keys on `user_uuid ?? value` and SKIPS an entry whose key
 *     is empty, so such a member would lose its markers on every re-save.
 *
 * What WOULD work is the ring itself: the Tier and Agent rows campaign-api
 * derives key on `member.extension` alone, `user_detail` is Mixed, and
 * DialerEngine already tolerates a null user_uuid (it identifies a row by
 * extension and skips the online check). So this is a front-gate and
 * bookkeeping problem, not a model problem.
 *
 * Making it work means changing campaign-api's Joi schema, its dedup key, its
 * setMemberState filter and carryMarkers - four changes in a service this lane
 * does not own, on the path that rings every contact-centre call. Recorded in
 * the README as deferred, with this evidence, rather than half-built.
 */
exports.default = {
    licenceCeiling,
    currentMemberships,
    seatState,
    checkRoster,
    leavingFreesSeat,
    summaryFor,
    roomsFor,
    checkDepartmentMembers,
};
