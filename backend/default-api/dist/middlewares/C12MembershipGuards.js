"use strict";
/* The two membership gates, as middleware rather than as edits inside two
 * live controllers.
 *
 * WHY THE SHAPE CHANGED. The first cut of this lane put the licence check
 * inside CallQueueControllerNew.callQueueSave and the room check inside
 * TenantDepartmentController.upsert. Both are correct and both are edits to
 * files that are 200 and 207 lines of somebody else's compiled output on the
 * live host. A middleware does the same work from a file of its own, which
 * means the dist package adds modules and changes three LINES in three
 * existing files instead of rewriting two controllers - and the repository
 * build and the dist install then run the SAME code, which is the only way the
 * source twin stays a twin.
 *
 * Both run AFTER the route's own auth and permission guard, so an unauthorised
 * caller still gets the 401 or 403 it got before, never a 422 about licences.
 *
 * NEITHER GATE REFUSES ON ITS OWN FAILURE. A licence count that cannot be
 * taken, or a room list that cannot be read, lets the save through and says so
 * in the log. Nobody should be unable to staff a contact centre because a
 * count failed.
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
exports.C12DepartmentRoomGuard = exports.C12QueueLicenceGuard = void 0;
const C12MembershipService_1 = __importDefault(require("../services/C12MembershipService"));
const auditSeam_1 = require("../lib/c12/auditSeam");
/* ---- Contact-centre licences ---------------------------------------------- */
/**
 * May this roster stand?
 *
 * The gate is HERE and not in campaign-api because campaign-api has no SQL
 * client at all - mongoose, redis, nats and bullmq, and no mysql / sequelize /
 * knex - so the licence pool is unreachable from the place the roster is
 * written. default-api's proxy is the only path the product uses to reach
 * `queue/upsert` and it runs where the pool is.
 *
 * THE REFUSAL HAPPENS BEFORE THE FORWARD, so campaign-api is never called and
 * nothing partial is written. That is the atomicity available: it is not a
 * database constraint, and anything calling campaign-api directly still gets
 * past it.
 */
const C12QueueLicenceGuard = (req, res, next) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c, _d, _e, _f;
    try {
        const auth = req.auth;
        if (!(auth === null || auth === void 0 ? void 0 : auth.company_uuid))
            return next();
        const body = (_a = req.body) !== null && _a !== void 0 ? _a : {};
        const members = Array.isArray(body.members) ? body.members : [];
        if (!members.length)
            return next();
        const plan = yield C12MembershipService_1.default.checkRoster(auth.company_uuid, (_d = (_c = (_b = body.uuid) !== null && _b !== void 0 ? _b : body.id) !== null && _c !== void 0 ? _c : body._id) !== null && _d !== void 0 ? _d : null, members.map((member) => { var _a, _b; return String((_b = (_a = member === null || member === void 0 ? void 0 : member.user_uuid) !== null && _a !== void 0 ? _a : member === null || member === void 0 ? void 0 : member.value) !== null && _b !== void 0 ? _b : "").trim(); }));
        if (plan.ok)
            return next();
        yield (0, auditSeam_1.recordC12)((0, auditSeam_1.c12Actor)(auth), {
            action: "c12.licence.join",
            entity_type: "queue",
            entity_uuid: (_e = body.uuid) !== null && _e !== void 0 ? _e : null,
            summary: String((_f = plan.message) !== null && _f !== void 0 ? _f : "").slice(0, 200),
            outcome: "denied",
            status_code: 422,
        });
        return res.status(422).json({
            success: false,
            message: plan.message,
            data: { code: plan.code, used: plan.used, licensed: plan.licensed, link: plan.link },
        });
    }
    catch (licenceError) {
        console.error(`[c12 licences] could not count seats, letting the save through: ${(licenceError === null || licenceError === void 0 ? void 0 : licenceError.message) || licenceError}`);
        return next();
    }
});
exports.C12QueueLicenceGuard = C12QueueLicenceGuard;
/* ---- Rooms as department members ------------------------------------------ */
/**
 * A room phone may ring with the team and may never run it.
 *
 * This is the ONLY gate on a department's member list. tenant-api's department
 * upsert validates the department NAME and nothing else - no Validator
 * middleware on any /department/* route, no schema in its src/schemas - and
 * stores `members` and `manager` verbatim into a MySQL JSON column. So a room
 * given the supervisor role would simply be saved, and the screens would then
 * show a handset supervising people.
 *
 * Marking also happens here: an entry that matches a room device is rewritten
 * with member_kind "room" and its device_uuid, so a list saved before this
 * existed is read correctly on the way past.
 */
const C12DepartmentRoomGuard = (req, res, next) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c, _d, _e, _f;
    try {
        const auth = req.auth;
        if (!(auth === null || auth === void 0 ? void 0 : auth.company_uuid))
            return next();
        const body = (_a = req.body) !== null && _a !== void 0 ? _a : {};
        const rooms = yield C12MembershipService_1.default.roomsFor(auth.company_uuid, (_c = (_b = body === null || body === void 0 ? void 0 : body.site) === null || _b === void 0 ? void 0 : _b.uuid) !== null && _c !== void 0 ? _c : null);
        const verdict = C12MembershipService_1.default.checkDepartmentMembers(body.members, body.manager, rooms);
        if (!verdict.ok) {
            yield (0, auditSeam_1.recordC12)((0, auditSeam_1.c12Actor)(auth), {
                action: "c12.room.member",
                entity_type: "department",
                entity_uuid: String((_e = (_d = req.params) === null || _d === void 0 ? void 0 : _d.uuid) !== null && _e !== void 0 ? _e : "") || null,
                summary: String((_f = verdict.message) !== null && _f !== void 0 ? _f : "").slice(0, 200),
                outcome: "denied",
                status_code: 422,
            });
            return res.status(422).json({ success: false, message: verdict.message });
        }
        if (verdict.members)
            body.members = verdict.members;
        return next();
    }
    catch (roomError) {
        /* A picker that cannot list rooms must not stop somebody saving a
           department of ordinary people. The role rule is re-applied on the
           screen; this is the server half of a pair, not the only one. */
        console.error(`[c12 rooms] could not check department members, letting the save through: ${(roomError === null || roomError === void 0 ? void 0 : roomError.message) || roomError}`);
        return next();
    }
});
exports.C12DepartmentRoomGuard = C12DepartmentRoomGuard;
exports.default = { C12QueueLicenceGuard: exports.C12QueueLicenceGuard, C12DepartmentRoomGuard: exports.C12DepartmentRoomGuard };
