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

// src/components/platform/people/approvalState.ts
var approvalState_exports = {};
__export(approvalState_exports, {
  approvalView: () => approvalView,
  bucketCounts: () => bucketCounts,
  filterBucket: () => filterBucket,
  isExpired: () => isExpired,
  rejectionIsValid: () => rejectionIsValid
});
module.exports = __toCommonJS(approvalState_exports);
var isExpired = (request, now = Date.now()) => {
  if (!request?.expires_at) return false;
  const at = Date.parse(String(request.expires_at));
  return Number.isFinite(at) && at <= now;
};
var approvalView = (request, viewerUuid, options = {}) => {
  const now = options.now ?? Date.now();
  const status = String(request?.status ?? "pending");
  const own = Boolean(viewerUuid && request?.requested_by_uuid === viewerUuid);
  const expired = isExpired(request, now);
  const pending = status === "pending" && !expired;
  const bucket = own ? "mine" : pending ? "pending" : "decided";
  let blockedReason = null;
  if (!pending) {
    blockedReason = expired ? "This request has expired." : `This request was already ${status}.`;
  } else if (own) {
    blockedReason = "You asked for this one. A different platform admin has to approve it.";
  } else if (options.canDecide === false) {
    blockedReason = "You do not have access to: approve or reject a request.";
  }
  const actionable = pending && !own && options.canDecide !== false;
  return {
    bucket,
    canApprove: actionable,
    canReject: actionable,
    blockedReason,
    isExpired: expired,
    isOwn: own
  };
};
var bucketCounts = (requests, viewerUuid, now = Date.now()) => {
  const counts = { pending: 0, mine: 0, decided: 0 };
  (requests || []).forEach((request) => {
    counts[approvalView(request, viewerUuid, { now }).bucket] += 1;
  });
  return counts;
};
var filterBucket = (requests, bucket, viewerUuid, now = Date.now()) => (requests || []).filter((request) => approvalView(request, viewerUuid, { now }).bucket === bucket);
var rejectionIsValid = (reason) => Boolean(reason && reason.trim().length >= 3);
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  approvalView,
  bucketCounts,
  filterBucket,
  isExpired,
  rejectionIsValid
});
