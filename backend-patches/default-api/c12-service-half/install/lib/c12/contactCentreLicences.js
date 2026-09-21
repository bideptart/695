var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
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
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var contactCentreLicences_exports = {};
__export(contactCentreLicences_exports, {
  LICENCES_LINK: () => LICENCES_LINK,
  freeSeats: () => freeSeats,
  freesSeatOnLeave: () => freesSeatOnLeave,
  hasCeiling: () => hasCeiling,
  planBulkJoin: () => planBulkJoin,
  planJoin: () => planJoin,
  seatSummary: () => seatSummary,
  usedSeats: () => usedSeats
});
module.exports = __toCommonJS(contactCentreLicences_exports);
const usedSeats = (memberships) => new Set(memberships.map((entry) => entry.user_uuid)).size;
const hasCeiling = (licensed) => typeof licensed === "number" && Number.isFinite(licensed) && licensed > 0;
const freeSeats = (state) => {
  if (!hasCeiling(state.licensed)) return null;
  return Math.max(0, Number(state.licensed) - usedSeats(state.memberships));
};
const LICENCES_LINK = "/admin-settings/people/licenses";
const planJoin = (state, userUuid) => {
  const used = usedSeats(state.memberships);
  const licensed = hasCeiling(state.licensed) ? Number(state.licensed) : null;
  const alreadySeated = state.memberships.some((entry) => entry.user_uuid === userUuid);
  if (alreadySeated || licensed === null) {
    return { ok: true, consumes_seat: !alreadySeated, used, licensed };
  }
  if (used >= licensed) {
    return {
      ok: false,
      code: "NO_LICENCES",
      message: `No contact-centre licences left \u2014 ${used} of ${licensed} in use.`,
      link: LICENCES_LINK,
      consumes_seat: true,
      used,
      licensed
    };
  }
  return { ok: true, consumes_seat: true, used, licensed };
};
const planBulkJoin = (state, userUuids) => {
  const licensed = hasCeiling(state.licensed) ? Number(state.licensed) : null;
  const seated = new Set(state.memberships.map((entry) => entry.user_uuid));
  const used = seated.size;
  const joining = userUuids.filter((uuid) => !seated.has(uuid));
  const wouldUse = used + joining.length;
  if (licensed === null || wouldUse <= licensed) {
    return { ok: true, consumes_seat: joining.length > 0, used, licensed, would_use: wouldUse };
  }
  return {
    ok: false,
    code: "NO_LICENCES",
    message: `No contact-centre licences left \u2014 ${used} of ${licensed} in use. Adding ${joining.length} more would need ${wouldUse}.`,
    link: LICENCES_LINK,
    consumes_seat: true,
    used,
    licensed,
    would_use: wouldUse
  };
};
const freesSeatOnLeave = (memberships, userUuid, queueUuid) => {
  const theirs = memberships.filter((entry) => entry.user_uuid === userUuid);
  return theirs.length === 1 && theirs[0].queue_uuid === queueUuid;
};
const seatSummary = (state) => {
  const used = usedSeats(state.memberships);
  if (!hasCeiling(state.licensed)) return `${used} in contact centres. No licence limit set.`;
  return `${used} of ${state.licensed} contact-centre licences in use.`;
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  LICENCES_LINK,
  freeSeats,
  freesSeatOnLeave,
  hasCeiling,
  planBulkJoin,
  planJoin,
  seatSummary,
  usedSeats
});
