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

// src/lib/save-confirmed-dnd.ts
var save_confirmed_dnd_exports = {};
__export(save_confirmed_dnd_exports, {
  saveConfirmedDnd: () => saveConfirmedDnd
});
module.exports = __toCommonJS(save_confirmed_dnd_exports);

// src/lib/call-forwarding-record.ts
var parseMaybeJson = (value) => {
  if (!value) return {};
  if (typeof value !== "string") return value;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
};
var isPlainObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var mergeCallForwarding = (stored, written) => {
  const storedRecord = parseMaybeJson(stored);
  const merged = { ...storedRecord, ...written };
  const storedIncoming = storedRecord?.incoming_calls;
  if (isPlainObject(storedIncoming) && isPlainObject(written?.incoming_calls)) {
    merged.incoming_calls = { ...storedIncoming, ...written.incoming_calls };
  }
  return merged;
};
var dndIsOn = (dnd) => dnd === true || isPlainObject(dnd) && dnd.enabled === true;

// src/lib/save-confirmed-dnd.ts
async function saveConfirmedDnd(enabled, read, write) {
  const current = (await read())?.data?.data?.result;
  if (!current) throw new Error("Unable to read current call handling.");
  await write({
    key: "call_forwarding",
    value: mergeCallForwarding(current.call_forwarding, { dnd: enabled })
  });
  const confirmed = (await read())?.data?.data?.result;
  if (!confirmed || dndIsOn(mergeCallForwarding(confirmed.call_forwarding, {}).dnd) !== enabled) {
    throw new Error("Do Not Disturb could not be confirmed. Please try again.");
  }
  return enabled;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  saveConfirmedDnd
});
