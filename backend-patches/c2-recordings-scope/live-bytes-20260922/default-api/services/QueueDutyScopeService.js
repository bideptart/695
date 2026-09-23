"use strict";
/*MCM_PE5_QUEUE_DUTY_SCOPE_V1*/
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var QueueDutyScopeService_exports = {};
__export(QueueDutyScopeService_exports, {
  QUEUE_DUTY_MESSAGES: () => QUEUE_DUTY_MESSAGES,
  default: () => QueueDutyScopeService,
  isQueueIdLike: () => isQueueIdLike
});
module.exports = __toCommonJS(QueueDutyScopeService_exports);
var import_QueueModel = __toESM(require("../models/QueueModel"));
const QUEUE_ID_LIKE = /^[0-9a-f]{24}$/i;
const isQueueIdLike = (value) => QUEUE_ID_LIKE.test(String(value != null ? value : "").trim());
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const QUEUE_DUTY_MESSAGES = {
  bad_id: "That is not a contact centre we recognise.",
  not_found: "That contact centre is not one of yours.",
  not_a_member: "That contact centre is not one of yours.",
  target_not_in_group: "You can change duty only for people in the contact centres you supervise."
};
const memberClause = (userUuid) => {
  const clauses = [{ "members.user_uuid": userUuid }, { "manager.user_uuid": userUuid }];
  if (/^[A-Za-z0-9_-]+$/.test(userUuid)) {
    const loose = new RegExp(escapeRegex(userUuid));
    clauses.push({ members: { $type: "string", $regex: loose } });
    clauses.push({ manager: { $type: "string", $regex: loose } });
  }
  return clauses;
};
class QueueDutyScopeService {
  /** Every contact centre this person belongs to, by id. Never null: a person
      who belongs to nothing reaches nothing, and empty is not everything. */
  static async queuesOf(companyUuid, userUuid) {
    const company = String(companyUuid != null ? companyUuid : "").trim();
    const user = String(userUuid != null ? userUuid : "").trim();
    if (!company || !user) return [];
    const rows = await import_QueueModel.default.find({ company_uuid: company, type: "QUEUE", $or: memberClause(user) }).select("_id").lean();
    return (rows || []).map((row) => {
      var _a;
      return String((_a = row == null ? void 0 : row._id) != null ? _a : "").trim();
    }).filter(Boolean);
  }
  /**
   * Of the contact centres this person belongs to, the ones they may WATCH.
   *
   * Membership is not the grant: an agent belongs to their queue too, and an
   * agent watches nothing. On today's data the person who runs a queue is its
   * `manager`, so that is the line drawn here; when C1's `role` field lands on
   * the membership row this reads it instead and the answer does not move for
   * anybody who is already a manager.
   *
   * Returns a subset of `candidates`, never more, so a bug here can only ever
   * narrow what somebody may watch.
   */
  static async watchableQueuesOf(companyUuid, userUuid, candidates) {
    var _a;
    const company = String(companyUuid != null ? companyUuid : "").trim();
    const user = String(userUuid != null ? userUuid : "").trim();
    if (!company || !user || !candidates.length) return [];
    const rows = await import_QueueModel.default.find({ company_uuid: company, type: "QUEUE", _id: { $in: candidates } }).select("_id manager members").lean();
    const out = [];
    for (const row of rows || []) {
      const id = String((_a = row == null ? void 0 : row._id) != null ? _a : "").trim();
      if (!id || !candidates.includes(id)) continue;
      if (QueueDutyScopeService.isWatcher(row, user)) out.push(id);
    }
    return out;
  }
  /** Does this person run, or supervise, that queue? Both stored shapes. */
  static isWatcher(row, userUuid) {
    const readRole = (value) => {
      var _a, _b, _c;
      let v = value;
      if (typeof v === "string") {
        try {
          v = JSON.parse(v);
        } catch (e) {
          return null;
        }
      }
      if (!v || typeof v !== "object") return null;
      return { uuid: String((_b = (_a = v.user_uuid) != null ? _a : v.uuid) != null ? _b : "").trim(), role: String((_c = v.role) != null ? _c : "").trim().toLowerCase() };
    };
    const manager = readRole(row == null ? void 0 : row.manager);
    if (manager && manager.uuid === userUuid) return true;
    let members = row == null ? void 0 : row.members;
    if (typeof members === "string") {
      try {
        members = JSON.parse(members);
      } catch (e) {
        members = [];
      }
    }
    if (!Array.isArray(members)) return false;
    return members.some((m) => {
      const row2 = readRole(m);
      return !!row2 && row2.uuid === userUuid && (row2.role === "supervisor" || row2.role === "admin");
    });
  }
  /**
   * May `auth` change `targetUuid`'s duty inside contact centre `queueId`?
   *
   * Three questions, all of them:
   *   1. is the id even a contact-centre id, and does it belong to this company
   *   2. is the CALLER in it
   *   3. is the TARGET in it
   *
   * On success the contact centre's own settings come back, so the guard can
   * read that one queue's supervisor switch rather than a company-wide one.
   * A lookup failure is thrown, not swallowed - the caller fails closed.
   */
  static async reachFor(auth, queueId, targetUuid) {
    var _a, _b, _c;
    const id = String(queueId != null ? queueId : "").trim();
    if (!isQueueIdLike(id)) {
      return { ok: false, status: 422, message: QUEUE_DUTY_MESSAGES.bad_id, reason: "bad_queue_id" };
    }
    const company = String((_a = auth == null ? void 0 : auth.company_uuid) != null ? _a : "").trim();
    const caller = String((_b = auth == null ? void 0 : auth.uuid) != null ? _b : "").trim();
    const target = String(targetUuid != null ? targetUuid : "").trim();
    const queue = await import_QueueModel.default.findOne({ _id: id, company_uuid: company, type: "QUEUE" }).select("_id members manager settings").lean();
    if (!queue) {
      return { ok: false, status: 403, message: QUEUE_DUTY_MESSAGES.not_found, reason: "not_found" };
    }
    const mine = await QueueDutyScopeService.queuesOf(company, caller);
    if (!mine.includes(id)) {
      return { ok: false, status: 403, message: QUEUE_DUTY_MESSAGES.not_a_member, reason: "not_a_member" };
    }
    if (target && target !== caller) {
      const theirs = await QueueDutyScopeService.queuesOf(company, target);
      if (!theirs.includes(id)) {
        return { ok: false, status: 403, message: QUEUE_DUTY_MESSAGES.target_not_in_group, reason: "target_not_in_group" };
      }
    }
    return { ok: true, queueSettings: (_c = queue.settings) != null ? _c : null };
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  QUEUE_DUTY_MESSAGES,
  isQueueIdLike
});
