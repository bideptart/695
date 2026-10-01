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

// src/lib/number-labels.ts
var number_labels_exports = {};
__export(number_labels_exports, {
  LABEL_MAX_LENGTH: () => LABEL_MAX_LENGTH,
  TYPE_WORDS: () => TYPE_WORDS,
  anyNumberCouldBeMain: () => anyNumberCouldBeMain,
  buildLabelPatch: () => buildLabelPatch,
  canAssignToPerson: () => canAssignToPerson,
  canEditLabel: () => canEditLabel,
  checkLabel: () => checkLabel,
  featureName: () => featureName,
  groupByLine: () => groupByLine,
  hasRecordedCapability: () => hasRecordedCapability,
  isFaxLine: () => isFaxLine,
  isRouted: () => isRouted,
  isSmsCapable: () => isSmsCapable,
  labelOf: () => labelOf,
  lineOf: () => lineOf,
  matchesLineSearch: () => matchesLineSearch,
  needsCallHandling: () => needsCallHandling,
  normaliseLabel: () => normaliseLabel,
  numberTypeOf: () => numberTypeOf,
  numbersWithoutLine: () => numbersWithoutLine,
  parseActions: () => parseActions,
  recordedFeatures: () => recordedFeatures,
  smsCapability: () => smsCapability,
  withoutFaxLines: () => withoutFaxLines
});
module.exports = __toCommonJS(number_labels_exports);

// src/constants/forwarding-consts.ts
var FORWARD_TYPES = {
  DEVICE: "DEVICE",
  VOICEMAIL: "VOICEMAIL",
  GREETING: "GREETING",
  EXTENSION: "EXTENSION",
  PHONE: "PHONE",
  IVR: "IVR",
  QUEUE: "QUEUE",
  DEPARTMENT: "DEPARTMENT",
  MESSAGE: "MESSAGE",
  AI: "AI",
  HANGUP: "HANGUP"
};
var RING_TYPE_LABELS = {
  sequential: "Ring in order",
  simultaneously: "Ring all at once"
};
var RING_MODE_OPTIONS = [
  {
    label: RING_TYPE_LABELS.sequential,
    value: "sequential"
  },
  {
    label: RING_TYPE_LABELS.simultaneously,
    value: "simultaneously"
  }
];
var RINGING_OPTIONS = [
  {
    label: "6 times / 30 secs",
    value: "30"
  },
  {
    label: "3 times / 15 secs",
    value: "15"
  }
];
var DEVICE_OPTIONS_CONSTANT = {
  web: {
    status: true,
    value: RINGING_OPTIONS?.[0],
    options: {
      label: "",
      value: ""
    }
  }
};

// src/lib/number-labels.ts
var LABEL_MAX_LENGTH = 30;
var parseActions = (raw) => {
  if (!raw) return null;
  if (typeof raw === "object") return raw;
  try {
    const parsed = JSON.parse(String(raw));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
};
var normaliseLabel = (raw) => String(raw ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
var checkLabel = (raw) => {
  const label = normaliseLabel(raw);
  if (label.length > LABEL_MAX_LENGTH) {
    return { ok: false, reason: `Keep it to ${LABEL_MAX_LENGTH} characters or fewer.` };
  }
  if (/[<>]/.test(label)) {
    return { ok: false, reason: "Angle brackets are not allowed in a label." };
  }
  return { ok: true };
};
var labelOf = (did) => {
  const fromActions = parseActions(did?.forward_call_actions)?.did_info?.did_name;
  return normaliseLabel(fromActions) || normaliseLabel(did?.did_name);
};
var DID_TYPE_NAMES = {
  L: "Local",
  N: "National",
  T: "Toll free",
  M: "Mobile"
};
var isFaxLine = (did) => {
  const flag = did?.is_fax_enabled;
  return flag === true || flag === 1 || flag === "1" || flag === "true";
};
var withoutFaxLines = (numbers, faxLines = []) => {
  const digitsOf = (value) => String(value ?? "").replace(/\D/g, "");
  const fax = new Set(
    (faxLines || []).map((line) => digitsOf(line?.did_number ?? line?.number ?? line?.phone_number)).filter(Boolean)
  );
  return (numbers || []).filter(
    (row) => !isFaxLine(row) && !fax.has(digitsOf(row?.did_number ?? row?.number) || "-")
  );
};
var anyNumberCouldBeMain = (numbers) => Array.isArray(numbers) && numbers.some((row) => Boolean(row) && !isFaxLine(row));
var numberTypeOf = (did) => {
  if (isFaxLine(did)) return "Fax";
  const key = String(did?.did_type ?? "").trim().toUpperCase();
  return DID_TYPE_NAMES[key] ?? "--";
};
var featureList = (did) => {
  const raw = did?.features;
  if (raw === null || raw === void 0 || raw === "") return null;
  if (Array.isArray(raw)) return raw.map((f) => String(f));
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map((f) => String(f)) : null;
    } catch {
      return null;
    }
  }
  return null;
};
var hasRecordedCapability = (did) => recordedFeatures(did) !== null;
var FEATURE_NAMES = {
  sms_in: "SMS-IN",
  sms_out: "SMS-OUT",
  voice_in: "VOICE-IN",
  voice_out: "VOICE-OUT",
  fax: "Fax"
};
var featureName = (key) => {
  const raw = String(key ?? "").trim();
  const known = FEATURE_NAMES[raw.toLowerCase()];
  if (known) return known;
  const words = raw.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "";
};
var recordedFeatures = (did) => {
  const listed = featureList(did);
  const keys = (listed ?? []).map((key) => key.trim()).filter(Boolean);
  if (isFaxLine(did) && !keys.some((key) => key.toLowerCase() === "fax")) keys.push("fax");
  if (listed === null && keys.length === 0) return null;
  const seen = /* @__PURE__ */ new Set();
  const features = [];
  for (const key of keys) {
    const id = key.toLowerCase();
    if (seen.has(id)) continue;
    seen.add(id);
    features.push({ key: id, name: featureName(key) });
  }
  return features;
};
var smsCapability = (did) => {
  const features = featureList(did);
  if (!features) return "unknown";
  return features.some((f) => f === "sms_in" || f === "sms_out") ? "yes" : "no";
};
var isSmsCapable = (did) => smsCapability(did) === "yes";
var LINE_TYPES = [
  FORWARD_TYPES.DEPARTMENT,
  FORWARD_TYPES.QUEUE,
  FORWARD_TYPES.IVR,
  FORWARD_TYPES.AI
];
var TYPE_WORDS = {
  DEPARTMENT: "Department",
  QUEUE: "Queue",
  IVR: "Menu",
  AI: "AI receptionist"
};
var OWNER_TO_ROUTE = {
  group: "DEPARTMENT",
  queue: "QUEUE",
  menu: "IVR",
  ai: "AI"
};
var lineOf = (did) => {
  const hours = parseActions(did?.forward_call_actions)?.call_handling?.business_hours;
  const ownerType = String(did?.owner_type || "").trim();
  const ownerRoute = OWNER_TO_ROUTE[ownerType];
  if (ownerType && !ownerRoute) return null;
  const type = ownerRoute || String(hours?.type || "").trim();
  if (!LINE_TYPES.includes(type)) return null;
  const value = (ownerRoute ? String(did?.owner_uuid || "").trim() : "") || String(hours?.value || "").trim();
  if (!value) return null;
  return {
    key: `${type}:${value}`,
    type,
    value,
    name: normaliseLabel(hours?.name || hours?.label) || value
  };
};
var isRouted = (did) => Boolean(parseActions(did?.forward_call_actions)?.call_handling?.business_hours?.type);
var needsCallHandling = (did) => !isFaxLine(did) && !isRouted(did);
var canAssignToPerson = (did) => {
  if (isFaxLine(did)) {
    return {
      ok: false,
      reason: "A fax line is not a call number, so it is not assigned as one. Use Assign fax line or Reassign fax line on its row."
    };
  }
  const type = String(did?.did_type ?? "").trim().toUpperCase();
  if (type === "T") {
    return {
      ok: false,
      reason: "A toll-free number is a company line. Point it at a menu, a queue or a group rather than one person."
    };
  }
  const line = lineOf(did);
  if (line) {
    const word = TYPE_WORDS[line.type] || "shared line";
    return {
      ok: false,
      reason: `This number already rings ${line.name} (${word}). A number goes to one place: remove its call handling first, or give the person a different number.`
    };
  }
  return { ok: true };
};
var canEditLabel = (did) => {
  if (!did?.uuid) return { ok: false, reason: "This number has no record to save against." };
  if (!parseActions(did?.forward_call_actions)) {
    return {
      ok: false,
      reason: "Point this number somewhere first. A number with no call handling has nowhere to keep a label."
    };
  }
  return { ok: true };
};
var buildLabelPatch = (did, rawLabel) => {
  if (!canEditLabel(did).ok) return null;
  if (!checkLabel(rawLabel).ok) return null;
  const actions = parseActions(did?.forward_call_actions);
  const site = actions?.did_info?.site || did?.site_uuid || "";
  return {
    uuid: String(did.uuid),
    forward_call_actions: {
      ...actions,
      did_info: {
        did_name: normaliseLabel(rawLabel),
        ...site ? { site } : {}
      }
    }
  };
};
var groupByLine = (dids) => {
  const groups = /* @__PURE__ */ new Map();
  for (const did of Array.isArray(dids) ? dids : []) {
    const line = lineOf(did);
    if (!line) continue;
    const existing = groups.get(line.key);
    if (existing) existing.numbers.push(did);
    else groups.set(line.key, { line, numbers: [did] });
  }
  return [...groups.values()].sort(
    (a, b) => b.numbers.length - a.numbers.length || a.line.name.localeCompare(b.line.name)
  );
};
var numbersWithoutLine = (dids) => (Array.isArray(dids) ? dids : []).filter((did) => !lineOf(did));
var matchesLineSearch = (group, query) => {
  const needle = normaliseLabel(query).toLowerCase();
  if (!needle) return true;
  if (group.line.name.toLowerCase().includes(needle)) return true;
  return group.numbers.some(
    (did) => String(did?.did_number || "").toLowerCase().includes(needle) || labelOf(did).toLowerCase().includes(needle)
  );
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  LABEL_MAX_LENGTH,
  TYPE_WORDS,
  anyNumberCouldBeMain,
  buildLabelPatch,
  canAssignToPerson,
  canEditLabel,
  checkLabel,
  featureName,
  groupByLine,
  hasRecordedCapability,
  isFaxLine,
  isRouted,
  isSmsCapable,
  labelOf,
  lineOf,
  matchesLineSearch,
  needsCallHandling,
  normaliseLabel,
  numberTypeOf,
  numbersWithoutLine,
  parseActions,
  recordedFeatures,
  smsCapability,
  withoutFaxLines
});
