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

// src/lib/contact-blocking.ts
var contact_blocking_exports = {};
__export(contact_blocking_exports, {
  BLOCK_REASONS: () => BLOCK_REASONS,
  DEFAULT_BLOCK_CHOICE: () => DEFAULT_BLOCK_CHOICE,
  KIND_LABELS: () => KIND_LABELS,
  LINE_LABELS: () => LINE_LABELS,
  SCOPE_LABELS: () => SCOPE_LABELS,
  TREATMENT_DESCRIPTIONS: () => TREATMENT_DESCRIPTIONS,
  TREATMENT_LABELS: () => TREATMENT_LABELS,
  addRequest: () => addRequest,
  appliesTo: () => appliesTo,
  canBlock: () => canBlock,
  contactName: () => contactName,
  contactsForNumber: () => contactsForNumber,
  describeChoice: () => describeChoice,
  entryTitle: () => entryTitle,
  filterRows: () => filterRows,
  isAlreadyBlocked: () => isAlreadyBlocked,
  isEmergencyNumber: () => isEmergencyNumber,
  isSameNumber: () => isSameNumber,
  isShortCode: () => isShortCode,
  lineChoices: () => lineChoices,
  lineKey: () => lineKey,
  matchKey: () => matchKey,
  numberDigits: () => numberDigits,
  planBlock: () => planBlock,
  prettyNumber: () => prettyNumber,
  rowsFromContacts: () => rowsFromContacts,
  rowsFromEntries: () => rowsFromEntries,
  rowsToCsv: () => rowsToCsv,
  splitNumbers: () => splitNumbers
});
module.exports = __toCommonJS(contact_blocking_exports);
var DEFAULT_BLOCK_CHOICE = {
  kind: "number",
  scope: "both",
  treatment: "reject",
  line: "personal",
  dids: [],
  label: "",
  reason: "",
  note: ""
};
var TREATMENT_LABELS = {
  reject: "Block everything",
  voicemail: "Send to voicemail",
  spam: "Mark as spam"
};
var TREATMENT_DESCRIPTIONS = {
  reject: "The caller hears the out-of-service tones and the call ends. Nothing reaches you.",
  voicemail: "Calls go straight to voicemail without ringing. You still see them in your call history.",
  spam: "Calls go straight to voicemail, and the record is marked as spam so you can tell it apart."
};
var SCOPE_LABELS = {
  both: "Calls, faxes and texts",
  calls: "Calls and faxes",
  messages: "Texts"
};
var KIND_LABELS = {
  number: "A number",
  prefix: "Every number starting with\u2026",
  anonymous: "Callers who withhold their number"
};
var LINE_LABELS = {
  personal: "My numbers",
  shared: "Lines I run",
  company: "Every number the company owns"
};
var lineChoices = (reach) => {
  const out = ["personal"];
  if (reach?.lines?.length) out.push("shared");
  if (reach?.level === "company") out.push("company");
  return out;
};
var lineKey = (dids) => (Array.isArray(dids) ? dids : []).map(numberDigits).filter(Boolean).sort().join(",");
var BLOCK_REASONS = [
  "Spam or robocall",
  "Telemarketing",
  "Fraud attempt",
  "Harassment or abuse",
  "Wrong number",
  "Other"
];
var EMERGENCY_NUMBERS = /* @__PURE__ */ new Set([
  "000",
  "100",
  "101",
  "102",
  "108",
  "110",
  "111",
  "112",
  "113",
  "117",
  "118",
  "119",
  "911",
  "912",
  "933",
  "999"
]);
var SHORT_CODE_MAX_DIGITS = 6;
var PREFIX_MAX_DIGITS = 8;
var numberDigits = (raw) => String(raw ?? "").replace(/\D/g, "");
var matchKey = (raw) => {
  const digits = numberDigits(raw);
  return digits.length > 9 ? digits.slice(-9) : digits;
};
var isSameNumber = (a, b) => {
  const left = matchKey(a);
  const right = matchKey(b);
  return Boolean(left) && left === right;
};
var isEmergencyNumber = (raw) => EMERGENCY_NUMBERS.has(numberDigits(raw));
var isShortCode = (raw) => {
  const digits = numberDigits(raw);
  return digits.length > 0 && digits.length <= SHORT_CODE_MAX_DIGITS;
};
var splitNumbers = (text) => String(text ?? "").split(/[\n,;]+/).map((part) => part.trim()).filter(Boolean);
var contactName = (contact) => `${contact?.name?.first || ""} ${contact?.name?.last || ""}`.trim();
var contactsForNumber = (contacts, number) => {
  const key = matchKey(number);
  if (!key) return [];
  return contacts.filter(
    (contact) => matchKey(contact?.contact?.phone) === key || (contact?.contact?.phones || []).some((extra) => matchKey(extra?.number) === key)
  );
};
var canBlock = (plan) => !plan.problems.some((problem) => problem.blocking);
var isAlreadyBlocked = (entries, number, kind, line, dids = []) => {
  const digits = numberDigits(number);
  return entries.some((entry) => {
    if (entry.line !== line || entry.kind !== kind) return false;
    if (line === "shared" && lineKey(entry.dids) !== lineKey(dids)) return false;
    if (kind === "anonymous") return true;
    if (kind === "prefix") return numberDigits(entry.number) === digits;
    return isSameNumber(entry.number, number);
  });
};
var planBlock = (choice, entries, ownNumbers = [], reach = null) => {
  const problems = [];
  const numbers = [];
  const already = [];
  if (choice.line === "company" && reach && reach.level !== "company") {
    problems.push({
      blocking: true,
      message: "Only the account owner can block a number for the whole company."
    });
  }
  if (choice.line === "shared") {
    const chosen = (choice.dids || []).map(numberDigits).filter(Boolean);
    if (!chosen.length) {
      problems.push({ blocking: true, message: "Choose at least one line to block this number on." });
    } else if (reach) {
      const allowed = new Set(reach.lines.map((line) => numberDigits(line.number)));
      const outside = chosen.filter((d) => !allowed.has(d));
      if (outside.length) {
        problems.push({ blocking: true, message: `You cannot block for +${outside.join(", +")}.` });
      }
    }
  }
  if (choice.kind === "anonymous") {
    if (isAlreadyBlocked(entries, "", "anonymous", choice.line, choice.dids)) {
      problems.push({ blocking: true, message: "Anonymous callers are already blocked here." });
    }
    return { problems, numbers, already };
  }
  const typed = splitNumbers(choice.numbers);
  if (!typed.length) {
    problems.push({ blocking: true, message: "Enter a number to block." });
    return { problems, numbers, already };
  }
  for (const raw of typed) {
    const digits = numberDigits(raw);
    if (!digits) {
      problems.push({ blocking: true, message: `"${raw}" is not a number.` });
    } else if (isEmergencyNumber(raw)) {
      problems.push({ blocking: true, message: `${raw}: emergency numbers cannot be blocked.` });
    } else if (choice.kind === "prefix") {
      if (digits.length > PREFIX_MAX_DIGITS) {
        problems.push({
          blocking: true,
          message: `${raw}: a prefix is the country code and area code, at most ${PREFIX_MAX_DIGITS} digits.`
        });
      } else if (isAlreadyBlocked(entries, raw, "prefix", choice.line, choice.dids)) {
        already.push(raw);
      } else {
        numbers.push(raw);
      }
    } else if (isShortCode(raw)) {
      problems.push({
        blocking: true,
        message: `${raw}: short codes and service numbers cannot be blocked.`
      });
    } else if (ownNumbers.some((own) => isSameNumber(own, raw))) {
      problems.push({ blocking: true, message: `${raw} is one of your own numbers.` });
    } else if (isAlreadyBlocked(entries, raw, "number", choice.line, choice.dids)) {
      already.push(raw);
    } else {
      numbers.push(raw);
    }
  }
  if (!numbers.length && already.length) {
    problems.push({
      blocking: true,
      message: already.length === 1 ? `${already[0]} is already blocked.` : "Those numbers are already blocked."
    });
  } else if (already.length) {
    problems.push({
      blocking: false,
      message: `Already blocked, so skipped: ${already.join(", ")}.`
    });
  }
  if (choice.kind === "prefix" && numbers.length) {
    problems.push({
      blocking: false,
      message: "A prefix stops every caller whose number starts with it - a whole area, or a whole country."
    });
  }
  return { problems, numbers, already };
};
var addRequest = (choice, plan, country) => ({
  numbers: choice.kind === "anonymous" ? [] : plan.numbers,
  kind: choice.kind,
  scope: choice.scope,
  treatment: choice.treatment,
  line: choice.line,
  ...choice.line === "shared" ? { dids: choice.dids } : {},
  label: choice.label.trim(),
  reason: choice.reason.trim(),
  note: choice.note.trim(),
  source: "directory",
  ...country ? { country } : {}
});
var describeChoice = (choice) => {
  const what = SCOPE_LABELS[choice.scope].toLowerCase();
  const who = choice.kind === "anonymous" ? "callers who withhold their number" : choice.kind === "prefix" ? "every number starting with this prefix" : splitNumbers(choice.numbers).length > 1 ? "these numbers" : "this number";
  const where = choice.line === "company" ? "every number the company owns" : choice.line === "shared" ? choice.dids.length === 1 ? prettyNumber(choice.dids[0]) : `${choice.dids.length} lines` : "your numbers";
  const outcome = choice.scope === "messages" ? "Their texts are not delivered." : TREATMENT_DESCRIPTIONS[choice.treatment] + (choice.scope === "both" ? " Their texts are not delivered." : "");
  return `${what.charAt(0).toUpperCase()}${what.slice(1)} from ${who} to ${where} will be blocked. ${outcome}`;
};
var prettyNumber = (raw) => {
  const text = String(raw ?? "").trim();
  const digits = numberDigits(text);
  if (!digits) return text;
  if (digits.length === 11 && digits.startsWith("1")) {
    return `+1 ${digits.slice(1, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
  }
  if (digits.length === 10 && !text.startsWith("+")) {
    return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
  }
  return `+${digits}`;
};
var entryTitle = (entry) => {
  if (entry.label) return entry.label;
  if (entry.kind === "anonymous") return "Anonymous callers";
  if (entry.kind === "prefix") return `Every number starting ${prettyNumber(entry.number)}`;
  return prettyNumber(entry.number);
};
var rowsFromEntries = (entries, currentUserUuid, isAdmin) => entries.map((entry) => ({
  key: `entry:${entry._id}`,
  id: entry._id,
  title: entryTitle(entry),
  number: entry.kind === "anonymous" ? "" : entry.number,
  kind: entry.kind,
  scope: entry.scope,
  treatment: entry.treatment,
  line: entry.line,
  dids: entry.dids || [],
  reason: entry.reason || "",
  note: entry.note || "",
  blockedBy: entry.created_by?.name || "",
  blockedAt: entry.createdAt || "",
  hits: Number(entry.hits) || 0,
  lastHit: entry.last_hit_at || "",
  mine: isAdmin || entry.line === "personal" && String(entry.user_uuid || "") === currentUserUuid || entry.line === "shared" && String(entry.created_by?.uuid || "") === currentUserUuid
}));
var rowsFromContacts = (contacts, isAdmin) => contacts.filter((contact) => contact?.is_blocked).map((contact) => ({
  key: `contact:${contact._id || contact.contact?.phone}`,
  contactId: contact._id,
  title: contactName(contact) || prettyNumber(contact.contact?.phone),
  number: contact.contact?.phone || "",
  kind: "contact",
  scope: "calls",
  treatment: "reject",
  line: "company",
  dids: [],
  reason: "Contact tagged Blocked",
  note: "",
  blockedBy: "",
  blockedAt: "",
  hits: 0,
  lastHit: "",
  mine: isAdmin
}));
var filterRows = (rows, search) => {
  const needle = search.trim().toLowerCase();
  if (!needle) return rows;
  const digits = numberDigits(needle);
  return rows.filter(
    (row) => [row.title, row.reason, row.note, row.blockedBy].some(
      (value) => String(value || "").toLowerCase().includes(needle)
    ) || digits.length > 0 && numberDigits(row.number).includes(digits)
  );
};
var appliesTo = (row) => row.line === "company" ? "Whole company" : row.line === "shared" ? row.dids.length === 1 ? prettyNumber(row.dids[0]) : `${row.dids.length} lines` : "My numbers";
var rowsToCsv = (rows) => {
  const cell = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;
  const header = ["Number", "Label", "Type", "Stops", "Caller gets", "Applies to", "Reason", "Note", "Blocked by", "Blocked on", "Times stopped", "Last stopped"];
  const lines = rows.map(
    (row) => [
      row.number,
      row.title === row.number || row.title === prettyNumber(row.number) ? "" : row.title,
      row.kind,
      SCOPE_LABELS[row.scope],
      TREATMENT_LABELS[row.treatment],
      row.line === "shared" ? row.dids.map(prettyNumber).join(" ") : LINE_LABELS[row.line],
      row.reason,
      row.note,
      row.blockedBy,
      row.blockedAt,
      row.hits,
      row.lastHit
    ].map(cell).join(",")
  );
  return [header.map(cell).join(","), ...lines].join("\n");
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  BLOCK_REASONS,
  DEFAULT_BLOCK_CHOICE,
  KIND_LABELS,
  LINE_LABELS,
  SCOPE_LABELS,
  TREATMENT_DESCRIPTIONS,
  TREATMENT_LABELS,
  addRequest,
  appliesTo,
  canBlock,
  contactName,
  contactsForNumber,
  describeChoice,
  entryTitle,
  filterRows,
  isAlreadyBlocked,
  isEmergencyNumber,
  isSameNumber,
  isShortCode,
  lineChoices,
  lineKey,
  matchKey,
  numberDigits,
  planBlock,
  prettyNumber,
  rowsFromContacts,
  rowsFromEntries,
  rowsToCsv,
  splitNumbers
});
