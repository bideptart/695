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

// src/lib/recording-policy.ts
var recording_policy_exports = {};
__export(recording_policy_exports, {
  asObject: () => asObject,
  effectiveRecordingMode: () => effectiveRecordingMode,
  recordingMode: () => recordingMode,
  resolvePolicyNode: () => resolvePolicyNode,
  ruleFlags: () => ruleFlags,
  shouldRecord: () => shouldRecord,
  willThisCallRecord: () => willThisCallRecord
});
module.exports = __toCommonJS(recording_policy_exports);
var DEFAULT_RECORDING_MODE = "off";
var VALID_MODES = ["all", "incoming", "outgoing"];
var asObject = (value) => {
  if (!value) return {};
  if (typeof value === "object") return value;
  try {
    const parsed = JSON.parse(String(value));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
};
var ruleFlags = (node) => {
  const obj = asObject(node);
  const apply = obj.apply;
  const locked = obj.locked;
  const legacy = obj.override;
  let fallbackApply = false;
  let fallbackLocked = false;
  if (legacy === true) {
    fallbackApply = true;
    fallbackLocked = false;
  } else if (legacy === false) {
    fallbackApply = false;
    fallbackLocked = true;
  }
  return {
    apply: typeof apply === "boolean" ? apply : fallbackApply,
    locked: typeof locked === "boolean" ? locked : fallbackLocked
  };
};
var resolvePolicyNode = (companyNode, officeNode, userNode) => {
  const company = companyNode ?? null;
  const office = officeNode ?? null;
  const user = userNode ?? null;
  const { apply: companyApply, locked: companyLocked } = ruleFlags(company);
  const { apply: officeApply, locked: officeLocked } = ruleFlags(office);
  let value = null;
  let source = "none";
  let lockedBy = null;
  if (companyApply && company !== null) {
    value = asObject(company);
    source = "company";
  }
  if (companyLocked) {
    lockedBy = "company";
    if (source === "none" && user !== null) {
      value = asObject(user);
      source = "user";
    }
  } else {
    if (officeApply && office !== null) {
      value = asObject(office);
      source = "office";
    }
    if (officeLocked) {
      lockedBy = "office";
      if (source === "none" && user !== null) {
        value = asObject(user);
        source = "user";
      }
    } else if (user !== null) {
      value = asObject(user);
      source = "user";
    }
  }
  return { value, source, lockedBy };
};
var recordingMode = (node) => {
  const automatic = asObject(asObject(node).automatic);
  if (automatic.enabled !== true) return "off";
  const value = String(automatic.value ?? "").trim().toLowerCase();
  return VALID_MODES.includes(value) ? value : DEFAULT_RECORDING_MODE;
};
var shouldRecord = (mode, direction) => {
  if (mode === "all") return true;
  if (mode === "incoming") return direction === "inbound";
  if (mode === "outgoing") return direction === "outbound";
  return false;
};
var effectiveRecordingMode = ({
  companyRecording,
  officeRecording,
  userRecording
}) => {
  const user = userRecording ?? null;
  const office = officeRecording ?? null;
  if (user === null && office === null) {
    return recordingMode(companyRecording);
  }
  const { value } = resolvePolicyNode(companyRecording ?? null, office, user);
  return value === null ? "off" : recordingMode(value);
};
var willThisCallRecord = ({
  companyRecording,
  officeRecording,
  userRecording,
  direction,
  manuallyRecording = false
}) => {
  const mode = effectiveRecordingMode({ companyRecording, officeRecording, userRecording });
  const automatic = shouldRecord(mode, direction);
  const { lockedBy } = resolvePolicyNode(
    companyRecording ?? null,
    officeRecording ?? null,
    userRecording ?? null
  );
  let reason;
  if (manuallyRecording && !automatic) {
    reason = "You started recording this call.";
  } else if (automatic && lockedBy) {
    reason = `Automatic recording is on, set by your ${lockedBy} and locked.`;
  } else if (automatic) {
    reason = "Automatic recording is on for this call.";
  } else if (lockedBy) {
    reason = `Recording is off, set by your ${lockedBy} and locked.`;
  } else {
    reason = "Recording is off for this call.";
  }
  return {
    recording: automatic || manuallyRecording,
    mode,
    locked: lockedBy !== null,
    reason
  };
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  asObject,
  effectiveRecordingMode,
  recordingMode,
  resolvePolicyNode,
  ruleFlags,
  shouldRecord,
  willThisCallRecord
});
