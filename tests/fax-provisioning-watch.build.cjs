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

// src/lib/fax-provisioning-watch.ts
var fax_provisioning_watch_exports = {};
__export(fax_provisioning_watch_exports, {
  listHasNumber: () => listHasNumber,
  watchFaxNumberArrival: () => watchFaxNumberArrival
});
module.exports = __toCommonJS(fax_provisioning_watch_exports);
var digitsOf = (value) => String(value ?? "").replace(/\D/g, "");
var rowsOf = (response) => {
  const result = response?.data?.data?.result ?? response?.data?.result ?? response?.result ?? response;
  if (Array.isArray(result)) return result;
  if (Array.isArray(result?.rows)) return result.rows;
  if (Array.isArray(result?.data)) return result.data;
  return [];
};
var listHasNumber = (response, didNumber) => {
  const wanted = digitsOf(didNumber);
  if (!wanted) return false;
  return rowsOf(response).some(
    (row) => [row?.did_number, row?.number, row?.phone_number].some(
      (candidate) => digitsOf(candidate) === wanted
    )
  );
};
var watchFaxNumberArrival = async ({
  didNumber,
  fetchNumbers,
  intervalMs = 5e3,
  timeoutMs = 9e4,
  now = () => Date.now(),
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
}) => {
  if (!digitsOf(didNumber)) return "unconfirmed";
  const deadline = now() + timeoutMs;
  for (; ; ) {
    try {
      if (listHasNumber(await fetchNumbers(), didNumber)) return "arrived";
    } catch {
    }
    if (now() >= deadline) return "unconfirmed";
    await wait(intervalMs);
  }
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  listHasNumber,
  watchFaxNumberArrival
});
