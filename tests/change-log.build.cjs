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

// src/lib/change-log.ts
var change_log_exports = {};
__export(change_log_exports, {
  NOT_RECORDED: () => NOT_RECORDED,
  auditArea: () => auditArea,
  buildChangeLog: () => buildChangeLog,
  changeLogToCsv: () => changeLogToCsv,
  diffSettings: () => diffSettings,
  entriesForAuditLog: () => entriesForAuditLog,
  entriesForSection: () => entriesForSection,
  entriesForSecurityAudit: () => entriesForSecurityAudit,
  filterChangeLog: () => filterChangeLog,
  sectionLabel: () => sectionLabel,
  showValue: () => showValue
});
module.exports = __toCommonJS(change_log_exports);
var isPlainObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);
var showValue = (value, max = 120) => {
  if (value === void 0) return "\u2014";
  if (value === null) return "empty";
  if (typeof value === "boolean") return value ? "on" : "off";
  if (typeof value === "string") return value === "" ? "empty" : clip(value, max);
  if (typeof value === "number") return String(value);
  try {
    return clip(JSON.stringify(value), max);
  } catch {
    return clip(String(value), max);
  }
};
var clip = (text, max) => text.length > max ? `${text.slice(0, max - 1)}\u2026` : text;
var diffSettings = (before, after, prefix = "") => {
  const out = [];
  if (isPlainObject(before) && isPlainObject(after)) {
    const keys = /* @__PURE__ */ new Set([...Object.keys(before), ...Object.keys(after)]);
    Array.from(keys).sort().forEach((key) => {
      const path = prefix ? `${prefix}.${key}` : key;
      const a = before[key];
      const b = after[key];
      if (isPlainObject(a) && isPlainObject(b)) {
        out.push(...diffSettings(a, b, path));
      } else if (!sameValue(a, b)) {
        out.push({ field: path, before: a, after: b });
      }
    });
    return out;
  }
  if (!sameValue(before, after)) out.push({ field: prefix, before, after });
  return out;
};
var sameValue = (a, b) => {
  if (a === b) return true;
  if (a == null || b == null) return a == null && b == null;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
};
var SECTION_LABELS = {
  operational_hours: "Phone rules \xB7 business hours",
  recording: "Phone rules \xB7 call recording",
  transcription: "Phone rules \xB7 transcription",
  ai_call_monitoring: "Phone rules \xB7 AI call monitoring",
  display_number: "Phone rules \xB7 display number",
  voicemail_pin: "Phone rules \xB7 voicemail",
  role: "Phone rules \xB7 role",
  greetings: "Greetings",
  holidays: "Holidays",
  company_holidays: "Holidays",
  emergency_address: "Emergency address",
  messaging: "Messaging",
  policies: "Policies",
  break_reasons: "Break reasons",
  duty_policy: "Duty policy",
  campaign_timers: "Campaign timers",
  alerts: "Alerts",
  security: "Security",
  desk_phones: "Desk phones",
  numbers: "Numbers",
  company_calling_permissions: "Calling permissions",
  people: "People",
  roles: "Roles",
  sites: "Locations",
  "desk-phones": "Desk phones",
  recordings: "Recordings",
  retention: "Retention",
  user_profile: "User profiles",
  company_profile: "Company profile",
  office_policy: "Office policies"
};
var sectionLabel = (section) => SECTION_LABELS[section] || section.replace(/[_-]+/g, " ").replace(/^\w/, (c) => c.toUpperCase());
var actorOf = (row) => row.updated_by_name?.trim() || row.changed_by_name?.trim() || row.updated_by || row.changed_by || "Unknown";
var entriesForSection = (section, rows) => {
  const sorted = [...rows].sort((a, b) => {
    const va = Number(a.version ?? 0);
    const vb = Number(b.version ?? 0);
    if (va !== vb) return va - vb;
    return String(a.updated_at || a.changed_at || "").localeCompare(String(b.updated_at || b.changed_at || ""));
  });
  const out = [];
  sorted.forEach((row, index) => {
    const at = String(row.updated_at || row.changed_at || "");
    const base = {
      at,
      section,
      actor: actorOf(row),
      actor_uuid: row.updated_by || row.changed_by,
      version: row.version,
      source: "settings"
    };
    if (index === 0) {
      out.push({ ...base, field: "", before: "\u2014", after: "Section saved (earliest version kept)" });
      return;
    }
    const changes = diffSettings(sorted[index - 1].settings, row.settings);
    if (!changes.length) {
      out.push({ ...base, field: "", before: "\u2014", after: "Saved with no field changed" });
      return;
    }
    changes.forEach((change) => {
      out.push({
        ...base,
        field: change.field,
        before: showValue(change.before),
        after: showValue(change.after)
      });
    });
  });
  return out;
};
var SECURITY_ACTIONS = {
  add: "IP allowlist entry added",
  remove: "IP allowlist entry removed",
  enable: "IP allowlist switched on",
  disable: "IP allowlist switched off",
  break_glass_armed: "Break-glass window armed",
  break_glass_cleared: "Break-glass window cleared"
};
var entriesForSecurityAudit = (rows) => rows.filter((row) => row && row.at).map((row) => ({
  at: String(row.at),
  section: "security",
  field: SECURITY_ACTIONS[row.action] || row.action,
  before: "\u2014",
  after: String(row.detail || ""),
  actor: row.actor_name && row.actor_name.trim() || row.actor_uuid || "Unknown",
  actor_uuid: row.actor_uuid,
  source: "security"
}));
var auditArea = (action) => String(action || "").split(".")[0] || "other";
var NOT_RECORDED = "not recorded";
var entriesForAuditLog = (rows) => {
  const out = [];
  rows.filter((row) => row && row.action).forEach((row) => {
    const at = String(row.created_at || "");
    const area = auditArea(row.action);
    const actor = row.actor_name && row.actor_name.trim() || row.actor_uuid || "Unknown";
    const base = {
      at,
      section: area,
      actor,
      actor_uuid: row.actor_uuid || void 0,
      source: row.source === "central" ? "central" : "audit",
      version: row.version,
      correlation_id: row.correlation_id,
      event_id: row.uuid,
      entity_uuid: row.entity_uuid || void 0,
      evidence: row.evidence
    };
    const changes = row.changes && typeof row.changes === "object" ? row.changes : null;
    const keys = changes ? Object.keys(changes) : [];
    if (!keys.length) {
      out.push({ ...base, field: row.summary || row.action, before: "\u2014", after: row.entity_uuid ? `${row.entity_type || "item"} ${row.entity_uuid}` : row.action });
      return;
    }
    keys.forEach((key) => {
      const change = changes[key] || { from: null, to: null };
      out.push({
        ...base,
        field: `${row.summary || row.action} \xB7 ${key}`,
        before: !row.before_recorded && (change.from === null || change.from === void 0) ? NOT_RECORDED : showValue(change.from),
        after: showValue(change.to)
      });
    });
  });
  return out;
};
var buildChangeLog = (histories, securityAudit = [], auditLog = []) => {
  const all = [];
  Object.keys(histories).forEach((section) => {
    all.push(...entriesForSection(section, histories[section] || []));
  });
  all.push(...entriesForSecurityAudit(securityAudit));
  all.push(...entriesForAuditLog(auditLog));
  return all.sort((a, b) => b.at.localeCompare(a.at));
};
var filterChangeLog = (entries, filter) => {
  const text = (filter.text || "").trim().toLowerCase();
  return entries.filter((entry) => {
    if (filter.section && entry.section !== filter.section) return false;
    if (filter.actor && entry.actor !== filter.actor) return false;
    if (text) {
      const hay = `${entry.field} ${entry.before} ${entry.after} ${entry.actor} ${sectionLabel(
        entry.section
      )} ${entry.correlation_id || ""} ${entry.entity_uuid || ""} ${entry.event_id || ""}`.toLowerCase();
      if (!hay.includes(text)) return false;
    }
    return true;
  });
};
var changeLogToCsv = (entries) => {
  const q = (value) => {
    const raw = String(value ?? "");
    let start = 0;
    while (start < raw.length && (raw.charCodeAt(start) <= 32 || /\s/.test(raw[start]))) start++;
    const safe = /^[=+@-]/.test(raw.slice(start)) || /^[\t\r\n]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const lines = [["When", "Section", "Setting", "Before", "After", "Who", "Source", "Version", "Correlation", "Event", "Subject", "Evidence"].map(q).join(",")];
  entries.forEach((entry) => {
    lines.push(
      [
        entry.at,
        sectionLabel(entry.section),
        entry.field,
        entry.before,
        entry.after,
        entry.actor,
        entry.source,
        String(entry.version ?? ""),
        entry.correlation_id || "",
        entry.event_id || "",
        entry.entity_uuid || "",
        entry.evidence || ""
      ].map(q).join(",")
    );
  });
  return lines.join("\r\n");
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  NOT_RECORDED,
  auditArea,
  buildChangeLog,
  changeLogToCsv,
  diffSettings,
  entriesForAuditLog,
  entriesForSection,
  entriesForSecurityAudit,
  filterChangeLog,
  sectionLabel,
  showValue
});
