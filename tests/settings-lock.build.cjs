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

// src/lib/settings-lock.ts
var settings_lock_exports = {};
__export(settings_lock_exports, {
  COMPANY_LOCK_WORDING: () => COMPANY_LOCK_WORDING,
  FIELD_PRECEDENCE_EVIDENCE: () => FIELD_PRECEDENCE_EVIDENCE,
  LOCKABLE_OFFICE_SECTIONS: () => LOCKABLE_OFFICE_SECTIONS,
  LOCK_WORDING: () => LOCK_WORDING,
  OFFICE_LOCKABLE_FIELDS: () => OFFICE_LOCKABLE_FIELDS,
  OFFICE_LOCK_WORDING: () => OFFICE_LOCK_WORDING,
  OFFICE_SECTIONS_MATCH_API: () => OFFICE_SECTIONS_MATCH_API,
  companyNodeFor: () => companyNodeFor,
  describeLockPreview: () => describeLockPreview,
  officeNodeFor: () => officeNodeFor,
  previewLock: () => previewLock,
  resolveAllLocks: () => resolveAllLocks,
  resolveFieldLock: () => resolveFieldLock
});
module.exports = __toCommonJS(settings_lock_exports);

// src/lib/company-policy-fields.ts
var POLICY_FIELDS = {
  voicemail: "voicemail_pin.override",
  recording: "recording.override",
  transcription: "transcription.override",
  ai_call_monitoring: "ai_call_monitoring.override",
  display_number: "display_number.override",
  business_hours: "operational_hours.override",
  regional: "operational_hours.regional.override",
  role: "role.override"
};

// src/lib/company-rule-flags.ts
var LEGACY_FLAG_KEY = "override";
var readPath = (source, path) => path.split(".").reduce((value, key) => value == null ? value : value[key], source);
var stripLegacyFlag = (path) => path.endsWith(`.${LEGACY_FLAG_KEY}`) ? path.slice(0, -(LEGACY_FLAG_KEY.length + 1)) : path;
var RULE_NODE_PATHS = Object.fromEntries(
  Object.entries(POLICY_FIELDS).map(([field, path]) => [field, stripLegacyFlag(path)])
);
var RULE_FIELDS = Object.keys(POLICY_FIELDS);

// src/lib/recording-policy.ts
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

// src/lib/settings-lock.ts
var OFFICE_SOURCE = {
  voicemail: { section: "voicemail_pin", path: "" },
  recording: { section: "recording", path: "" },
  transcription: { section: "transcription", path: "" },
  ai_call_monitoring: { section: "ai_call_monitoring", path: "" },
  display_number: { section: "display_number", path: "" },
  business_hours: { section: "operational_hours", path: "" },
  regional: { section: "operational_hours", path: "regional" },
  /* `role` is governed by the admin screens that own it, never by an office
     policy. `CompanyPolicyLock` filters it out of both violation lists for the
     same reason. */
  role: null
};
var OFFICE_LOCKABLE_FIELDS = Object.keys(OFFICE_SOURCE).filter(
  (field) => OFFICE_SOURCE[field] !== null
);
var DEPLOYED = "dialplan_service.py:1958 + settingsHierarchy.js:22-49 + CompanyPolicyLock.js:82-98, read on 181, 20 Sep 2026";
var FIELD_PRECEDENCE_EVIDENCE = {
  voicemail: { platform: "deployed-verified", reference: "reference-unverified", where: DEPLOYED },
  recording: { platform: "deployed-verified", reference: "reference-unverified", where: DEPLOYED },
  transcription: { platform: "deployed-verified", reference: "reference-unverified", where: DEPLOYED },
  ai_call_monitoring: { platform: "deployed-verified", reference: "reference-unverified", where: DEPLOYED },
  display_number: { platform: "deployed-verified", reference: "reference-unverified", where: DEPLOYED },
  business_hours: { platform: "deployed-verified", reference: "reference-unverified", where: DEPLOYED },
  regional: { platform: "deployed-verified", reference: "reference-unverified", where: DEPLOYED },
  /* `role` is not resolved by this cascade at all. It is governed by the admin
     screens that own it and is filtered out of both violation lists in
     `CompanyPolicyLock`. It is also the field most likely to be affected by the
     reference role model, which is larger than this project's notes said — it
     includes a distinct Contact Center Admin alongside Company, Regional, Office
     and Department Admin, Supervisor and User. THIS MODULE ENCODES NO ROLE LIST
     and must not start: that belongs to the roles lane. */
  role: { platform: "assumed", reference: "reference-unverified", where: "not resolved here \u2014 see the roles lane" }
};
var COMPANY_LOCK_WORDING = "Set by your company, so you cannot change it here.";
var OFFICE_LOCK_WORDING = "Set by your office, so you cannot change it here.";
var LOCK_WORDING = {
  company: COMPANY_LOCK_WORDING,
  office: OFFICE_LOCK_WORDING
};
var UNLOCKED = {
  editable: true,
  lockedBy: null,
  reason: ""
};
var officeNodeFor = (officePolicies, field) => {
  const source = OFFICE_SOURCE[field];
  if (!source || !officePolicies) return void 0;
  const row = officePolicies[source.section];
  if (!row) return void 0;
  const settings = row.settings;
  if (settings === void 0 || settings === null) return void 0;
  return source.path ? readPath(settings, source.path) : settings;
};
var companyNodeFor = (companySettings, field) => {
  if (companySettings === void 0 || companySettings === null) return void 0;
  return readPath(companySettings, RULE_NODE_PATHS[field]);
};
var resolveFieldLock = ({
  companySettings,
  officePolicies = null,
  userSettings = null,
  field,
  enabled = true
}) => {
  const userNode = readPath(userSettings ?? null, RULE_NODE_PATHS[field]);
  const hasOwn = userNode !== void 0 && userNode !== null;
  if (!enabled) {
    return { ...UNLOCKED, source: hasOwn ? "user" : "none", freezesOwnValue: false };
  }
  const companyNode = companyNodeFor(companySettings, field);
  const officeNode = officeNodeFor(officePolicies, field);
  const { source, lockedBy } = resolvePolicyNode(
    companyNode ?? null,
    officeNode ?? null,
    userNode ?? null
  );
  if (!lockedBy) {
    return { ...UNLOCKED, source, freezesOwnValue: false };
  }
  return {
    editable: false,
    lockedBy,
    reason: LOCK_WORDING[lockedBy],
    source,
    /* Their own value is what is still in force, and the lock is freezing it
       rather than replacing it. Worth saying differently on screen: "you cannot
       change this" reads very differently from "you cannot change this, and what
       you set is what is running". */
    freezesOwnValue: source === "user" && hasOwn
  };
};
var resolveAllLocks = (input) => {
  const out = {};
  Object.keys(RULE_NODE_PATHS).forEach((field) => {
    out[field] = resolveFieldLock({ ...input, field });
  });
  return out;
};
var personName = (person) => {
  const stored = person?.user_info || person || {};
  const name = `${stored?.first_name ?? ""} ${stored?.last_name ?? ""}`.trim();
  return name || String(person?.uuid ?? stored?.uuid ?? "");
};
var asSettings = (person) => {
  const stored = person?.user_info || person || {};
  const raw = person?.settings ?? stored?.settings;
  if (typeof raw !== "string") return raw ?? null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};
var previewLock = ({
  companySettings,
  officePolicies = null,
  people,
  field
}) => {
  const frozen = [];
  const overridden = [];
  let unaffected = 0;
  (Array.isArray(people) ? people : []).forEach((person) => {
    const userSettings = asSettings(person);
    const userNode = readPath(userSettings ?? null, RULE_NODE_PATHS[field]);
    if (userNode === void 0 || userNode === null) {
      unaffected += 1;
      return;
    }
    const lock = resolveFieldLock({ companySettings, officePolicies, userSettings, field });
    if (!lock.lockedBy) {
      unaffected += 1;
      return;
    }
    const entry = {
      uuid: String(person?.uuid ?? (person?.user_info || {}).uuid ?? ""),
      name: personName(person),
      field
    };
    if (lock.source === "user") frozen.push(entry);
    else overridden.push(entry);
  });
  return { field, frozen, overridden, unaffected };
};
var LOCKABLE_OFFICE_SECTIONS = [
  "voicemail_pin",
  "recording",
  "transcription",
  "ai_call_monitoring",
  "display_number",
  "operational_hours"
];
var OFFICE_SECTIONS_MATCH_API = true;
var countPeople = (count) => `${count} ${count === 1 ? "person" : "people"}`;
var describeLockPreview = (preview) => {
  const parts = [];
  if (preview.overridden.length > 0) {
    parts.push(
      `${countPeople(preview.overridden.length)} had chosen their own and will now follow this setting instead.`
    );
  }
  if (preview.frozen.length > 0) {
    parts.push(
      `${countPeople(preview.frozen.length)} keep what they chose, and can no longer change it.`
    );
  }
  if (parts.length === 0) {
    return "Nobody has chosen their own setting for this, so locking it changes nothing today. It will stop people changing it from now on.";
  }
  parts.push("Nothing is deleted \u2014 unlocking gives everyone their own setting back.");
  return parts.join(" ");
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  COMPANY_LOCK_WORDING,
  FIELD_PRECEDENCE_EVIDENCE,
  LOCKABLE_OFFICE_SECTIONS,
  LOCK_WORDING,
  OFFICE_LOCKABLE_FIELDS,
  OFFICE_LOCK_WORDING,
  OFFICE_SECTIONS_MATCH_API,
  companyNodeFor,
  describeLockPreview,
  officeNodeFor,
  previewLock,
  resolveAllLocks,
  resolveFieldLock
});
