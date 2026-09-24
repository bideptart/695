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

// src/lib/assign-purchased-number.ts
var assign_purchased_number_exports = {};
__export(assign_purchased_number_exports, {
  assignPurchasedNumber: () => assignPurchasedNumber,
  holderUuidOf: () => holderUuidOf,
  isAlreadyAssignedRefusal: () => isAlreadyAssignedRefusal,
  serverMessageOf: () => serverMessageOf
});
module.exports = __toCommonJS(assign_purchased_number_exports);
var digitsOf = (value) => String(value ?? "").replace(/\D/g, "");
var serverMessageOf = (error) => String(
  error?.response?.data?.message ?? error?.response?.data?.error?.message ?? error?.message ?? ""
);
var isAlreadyAssignedRefusal = (error) => /already\s+assigned/i.test(serverMessageOf(error));
var holderUuidOf = (liveNumbers, didNumber) => {
  const wanted = digitsOf(didNumber);
  if (!wanted) return "";
  const row = (liveNumbers || []).find(
    (candidate) => digitsOf(candidate?.did_number ?? candidate?.number ?? candidate?.phone_number) === wanted
  );
  return String(row?.user_uuid ?? row?.User?.uuid ?? "").trim();
};
var assignPurchasedNumber = async ({
  didNumber,
  personUuid,
  assign,
  unassign,
  liveNumbers = null
}) => {
  if (!digitsOf(didNumber) || !String(personUuid || "").trim()) return "failed";
  if (liveNumbers && holderUuidOf(liveNumbers, didNumber) === personUuid) return "already-theirs";
  try {
    await assign({ uuid: personUuid, did_number: didNumber });
    return "assigned";
  } catch (error) {
    if (!isAlreadyAssignedRefusal(error)) return "failed";
  }
  try {
    await unassign({ did_number: didNumber });
    await assign({ uuid: personUuid, did_number: didNumber });
    return "assigned";
  } catch {
    return "failed";
  }
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  assignPurchasedNumber,
  holderUuidOf,
  isAlreadyAssignedRefusal,
  serverMessageOf
});
