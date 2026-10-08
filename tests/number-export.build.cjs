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

// src/lib/number-export.ts
var number_export_exports = {};
__export(number_export_exports, {
  NUMBER_EXPORT_HEAD: () => NUMBER_EXPORT_HEAD,
  catchesUnanswered: () => catchesUnanswered,
  exportDate: () => exportDate,
  numberExportFileName: () => numberExportFileName,
  numberExportRow: () => numberExportRow,
  numberExportRows: () => numberExportRows,
  ownerOf: () => ownerOf,
  routesTo: () => routesTo,
  stateOf: () => stateOf
});
module.exports = __toCommonJS(number_export_exports);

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
var smsCapability = (did) => {
  const features = featureList(did);
  if (!features) return "unknown";
  return features.some((f) => f === "sms_in" || f === "sms_out") ? "yes" : "no";
};
var LINE_TYPES = [
  FORWARD_TYPES.DEPARTMENT,
  FORWARD_TYPES.QUEUE,
  FORWARD_TYPES.IVR,
  FORWARD_TYPES.AI
];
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

// src/lib/main-number.ts
var digitsOf = (value) => String(value ?? "").replace(/\D/g, "");
var isMainNumber = (settings, did) => {
  if (!settings || !did) return false;
  if (settings.main_did_uuid && did.uuid && settings.main_did_uuid === did.uuid) return true;
  const stored = digitsOf(settings.main_did_number);
  return Boolean(stored) && stored === digitsOf(did.did_number);
};

// src/lib/number-export.ts
var NUMBER_EXPORT_HEAD = [
  "Phone number",
  "Label",
  "Type",
  "State",
  "Belongs to",
  "Owner kind",
  "Routes to",
  "Catches unanswered calls",
  "Texting",
  "Main number",
  "Site",
  "Country",
  "State/Region",
  "City",
  "Bought on",
  "Renews on",
  "Monthly cost"
];
var OWNER_WORDS = {
  DEPARTMENT: "Group",
  QUEUE: "Queue",
  IVR: "Menu",
  AI: "AI receptionist"
};
var exportDate = (value) => {
  if (!value) return "";
  const parsed = new Date(String(value));
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toISOString().slice(0, 10);
};
var stateOf = (did) => {
  const person = String(did?.user_uuid || "").trim();
  const routed = Boolean(parseActions(did?.forward_call_actions));
  if (!person && !routed) return "Unused";
  return "In use";
};
var ownerOf = (did) => {
  const person = did?.User || did?.user;
  if (person?.first_name) {
    return {
      name: `${person.first_name}${person.last_name ? ` ${person.last_name}` : ""}`.trim(),
      kind: "Person"
    };
  }
  const line = lineOf(did);
  if (line) return { name: line.name, kind: OWNER_WORDS[line.type] || line.type };
  return { name: "", kind: "Nobody" };
};
var routesTo = (did) => {
  if (isFaxLine(did)) {
    const person = ownerOf(did);
    if (person.kind === "Person") return `Fax \u2014 ${person.name}'s Inbox`;
    return String(did?.user_uuid || "").trim() ? "Fax \u2014 its owner's Inbox" : "Fax \u2014 not assigned to anyone";
  }
  const hours = parseActions(did?.forward_call_actions)?.call_handling?.business_hours;
  const type = String(hours?.type || "").trim();
  if (!type) return "Nowhere \u2014 calls are dropped";
  const name = String(hours?.name || hours?.label || "").trim();
  const value = String(hours?.value || "").trim();
  if (type === "HANGUP") return "Hangs up";
  if (type === "VOICEMAIL") return name ? `Voicemail (${name})` : "Voicemail";
  if (type === "EXTENSION") return name ? `Extension ${value} \u2014 ${name}` : `Extension ${value}`;
  if (type === "PHONE") return value ? `Outside number ${value}` : "Outside number";
  const word = OWNER_WORDS[type] || type;
  return name ? `${word} \u2014 ${name}` : word;
};
var catchesUnanswered = (did) => {
  if (isFaxLine(did)) return "Not applicable \u2014 fax line";
  const hours = parseActions(did?.forward_call_actions)?.call_handling?.business_hours;
  const type = String(hours?.type || "").trim();
  if (!type) return "No \u2014 no call handling";
  if (type === "VOICEMAIL") return "Yes";
  const missed = String(hours?.missed_call_action?.type || "").trim();
  if (missed && missed !== "HANGUP") return "Yes";
  if (type === "QUEUE" || type === "IVR" || type === "DEPARTMENT") return "No mailbox set";
  return "No";
};
var TEXTING_WORDS = {
  yes: "Yes",
  no: "No",
  unknown: "Not recorded"
};
var numberExportRow = (did, mainNumber) => {
  const owner = ownerOf(did);
  return [
    did?.did_number ?? "",
    labelOf(did),
    numberTypeOf(did),
    stateOf(did),
    owner.name,
    owner.kind,
    routesTo(did),
    catchesUnanswered(did),
    TEXTING_WORDS[smsCapability(did)] ?? "Not recorded",
    isMainNumber(mainNumber, did) ? "Yes" : "",
    did?.Site?.name ?? did?.site_data?.name ?? "",
    did?.did_country ?? "",
    did?.did_state ?? "",
    did?.did_city ?? "",
    exportDate(did?.buy_date),
    exportDate(did?.renewal_date),
    did?.monthly_cost ?? ""
  ];
};
var numberExportRows = (dids, mainNumber) => (Array.isArray(dids) ? dids : []).map((did) => numberExportRow(did, mainNumber));
var numberExportFileName = (today = /* @__PURE__ */ new Date()) => `numbers-${today.toISOString().slice(0, 10)}.csv`;
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  NUMBER_EXPORT_HEAD,
  catchesUnanswered,
  exportDate,
  numberExportFileName,
  numberExportRow,
  numberExportRows,
  ownerOf,
  routesTo,
  stateOf
});
