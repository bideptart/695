"use strict";
/* Who a number belongs to, as a column (audit row 1.11, Section 1 item 14).
 *
 * Until 14 Sep 2026 "what is this number for" could only be worked out by
 * reading the routing blob (forward_call_actions.call_handling.business_hours)
 * and three screens read it three ways. `did_numbers.owner_type` /
 * `owner_uuid` now hold the answer, written by the DIDNumber model's hooks
 * from the same blob every time it changes, so every reader - the API list,
 * Numbers by line, the main-number logic, reports - can use a column.
 *
 * The routing blob stays the source of truth for the switch; the columns are
 * derived from it, never the other way round. Pure: no database here. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ownerForUpdate = exports.ownerFromRouting = void 0;
const BY_ROUTE = {
    EXTENSION: "person",
    DEPARTMENT: "group",
    QUEUE: "queue",
    IVR: "menu",
    AI: "ai",
    PHONE: "outside",
    VOICEMAIL: "voicemail",
};
const parse = (raw) => {
    if (!raw)
        return null;
    if (typeof raw === "object")
        return raw;
    try {
        return JSON.parse(String(raw));
    }
    catch (_a) {
        return null;
    }
};
/** From the routing blob and the direct assignment. A person assignment wins:
 *  the number is theirs even if its routing points elsewhere for now. */
const ownerFromRouting = (forward_call_actions, user_uuid) => {
    var _a, _b, _c, _d;
    const person = String(user_uuid !== null && user_uuid !== void 0 ? user_uuid : "").trim();
    if (person)
        return { owner_type: "person", owner_uuid: person };
    const hours = (_b = (_a = parse(forward_call_actions)) === null || _a === void 0 ? void 0 : _a.call_handling) === null || _b === void 0 ? void 0 : _b.business_hours;
    const type = String((_c = hours === null || hours === void 0 ? void 0 : hours.type) !== null && _c !== void 0 ? _c : "").trim().toUpperCase();
    const owner_type = BY_ROUTE[type] || "none";
    if (owner_type === "none")
        return { owner_type, owner_uuid: null };
    const value = String((_d = hours === null || hours === void 0 ? void 0 : hours.value) !== null && _d !== void 0 ? _d : "").trim();
    return { owner_type, owner_uuid: value || null };
};
exports.ownerFromRouting = ownerFromRouting;
/** For a bulk update that only touches some columns: the owner can be settled
 *  when the routing is in the update (the blob decides), or when the person
 *  is set (a person wins). An update touching neither leaves the columns be. */
const ownerForUpdate = (values) => {
    var _a;
    if (!values || typeof values !== "object")
        return null;
    const hasRouting = Object.prototype.hasOwnProperty.call(values, "forward_call_actions");
    const hasPerson = Object.prototype.hasOwnProperty.call(values, "user_uuid");
    if (!hasRouting && !hasPerson)
        return null;
    if (hasPerson && String((_a = values.user_uuid) !== null && _a !== void 0 ? _a : "").trim()) {
        return { owner_type: "person", owner_uuid: String(values.user_uuid).trim() };
    }
    if (hasRouting)
        return (0, exports.ownerFromRouting)(values.forward_call_actions, null);
    /* user_uuid cleared and no routing in the update: the routing on the row
       decides, but a bulk hook cannot read the row. "none" is the honest
       answer for every caller that does this today (unassign clears both). */
    return { owner_type: "none", owner_uuid: null };
};
exports.ownerForUpdate = ownerForUpdate;
