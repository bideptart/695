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

// src/components/platform/customers/serviceState.ts
var serviceState_exports = {};
__export(serviceState_exports, {
  STATE_LABEL: () => STATE_LABEL,
  STATE_MEANING: () => STATE_MEANING,
  STATE_TONE: () => STATE_TONE,
  normaliseStatus: () => normaliseStatus,
  offersFor: () => offersFor,
  purgeBlockedMeaning: () => purgeBlockedMeaning,
  reasonIsValid: () => reasonIsValid
});
module.exports = __toCommonJS(serviceState_exports);
var STATE_MEANING = {
  ACTIVE: "Everything works as normal.",
  RESTRICTED: "Outbound calls that cost money are refused. Emergency calls always connect, and inbound calls still arrive.",
  SUSPENDED: "All outbound calls are refused except emergency calls. Inbound calls still arrive.",
  CANCELLED: "The account is closed. All outbound calls are refused except emergency calls."
};
var STATE_LABEL = {
  ACTIVE: "Active",
  RESTRICTED: "Restricted",
  SUSPENDED: "Suspended",
  CANCELLED: "Cancelled"
};
var STATE_TONE = {
  ACTIVE: "good",
  RESTRICTED: "warn",
  SUSPENDED: "bad",
  CANCELLED: "neutral"
};
var normaliseStatus = (value) => {
  const text = String(value ?? "").toUpperCase();
  return ["ACTIVE", "RESTRICTED", "SUSPENDED", "CANCELLED"].includes(
    text
  ) ? text : "ACTIVE";
};
var offersFor = (status) => {
  const restrict = {
    action: "restrict",
    label: "Restrict",
    effect: "Chargeable outbound calls stop. Emergency calls and inbound calls keep working.",
    permission: "company.suspend"
  };
  const suspend = {
    action: "suspend",
    label: "Suspend",
    effect: "All outbound calls stop except emergency ones. Inbound calls keep working.",
    permission: "company.suspend",
    destructive: true
  };
  const reactivate = {
    action: "reactivate",
    label: "Put back into service",
    effect: "Everything works normally again.",
    permission: "company.suspend"
  };
  const cancel = {
    action: "cancel",
    label: "Close the account",
    effect: "The account is closed. Nothing is deleted.",
    permission: "company.suspend",
    destructive: true
  };
  const purge = {
    action: "purge-request",
    label: "Ask to destroy the data",
    effect: "Records an approved decision and reports what it would drop. Nothing is deleted - the part that deletes is not built.",
    permission: "company.purge",
    twoPerson: true,
    destructive: true
  };
  switch (status) {
    case "ACTIVE":
      return [restrict, suspend, cancel];
    case "RESTRICTED":
      return [reactivate, suspend, cancel];
    case "SUSPENDED":
      return [reactivate, restrict, cancel];
    case "CANCELLED":
      return [reactivate, purge];
    default:
      return [];
  }
};
var reasonIsValid = (reason) => Boolean(reason && reason.trim().length >= 3);
var purgeBlockedMeaning = (manifest) => {
  if (!manifest || typeof manifest !== "object") return null;
  const row = manifest;
  if (row["blocked"] !== true) return null;
  const hold = row["legal_hold"];
  if (hold === null || hold === void 0) {
    return 'Blocked, and the platform could not tell whether a legal hold is in force. It fails closed, so this is not the same as "no hold".';
  }
  return "Blocked by a legal hold that is in force.";
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  STATE_LABEL,
  STATE_MEANING,
  STATE_TONE,
  normaliseStatus,
  offersFor,
  purgeBlockedMeaning,
  reasonIsValid
});
