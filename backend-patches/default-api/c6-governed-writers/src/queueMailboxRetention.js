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
var queueMailboxRetention_exports = {};
__export(queueMailboxRetention_exports, {
  fallbackRule: () => fallbackRule,
  knownToC10: () => knownToC10,
  levelsForMailbox: () => levelsForMailbox,
  loadQueueRules: () => loadQueueRules,
  longerOf: () => longerOf,
  mergeQueues: () => mergeQueues,
  selectionCutoff: () => selectionCutoff,
  shouldPurge: () => shouldPurge
});
module.exports = __toCommonJS(queueMailboxRetention_exports);
const text = (value) => String(value === null || value === void 0 ? "" : value).trim();
const KEEP = { mode: "indefinite", days: null };
const longerOf = (a, b) => {
  if (!a && !b) return KEEP;
  if (!a) return b;
  if (!b) return a;
  if (a.mode === "indefinite" || b.mode === "indefinite") return KEEP;
  if (a.mode === "immediate") return b;
  if (b.mode === "immediate") return a;
  return (a.days ?? 0) >= (b.days ?? 0) ? a : b;
};
const officeOf = (snapshot, siteUuid) => {
  const office = (snapshot && snapshot.offices || {})[text(siteUuid)];
  return office ? { retention: office.retention || null, locked: office.locked === true } : null;
};
const knownToC10 = (snapshot, extension) => {
  const ext = text(extension);
  if (!ext) return false;
  return Boolean((snapshot && snapshot.people || {})[ext] || (snapshot && snapshot.groups || {})[ext]);
};
const mergeQueues = (snapshot, load) => {
  const merged = snapshot || {};
  merged.queues = load.queues || {};
  merged.queuesUnreadable = load.unreadable || null;
  merged.mailboxHolds = merged.mailboxHolds || {};
  Object.keys(merged.queues).forEach((ext) => {
    const hold = merged.queues[ext].hold;
    if (hold && !merged.mailboxHolds[ext]) merged.mailboxHolds[ext] = hold;
  });
  return merged;
};
const levelsForMailbox = (snapshot, extension, c10) => {
  const levels = c10.levelsForMailbox(snapshot, extension);
  const ext = text(extension);
  if (!ext || knownToC10(snapshot, ext)) return levels;
  const queue = (snapshot && snapshot.queues || {})[ext];
  if (!queue) return levels;
  levels.group = queue.retention || null;
  const office = officeOf(snapshot, queue.site_uuid);
  if (office) {
    levels.office = office.retention;
    levels.officeLocked = office.locked;
  }
  return levels;
};
const fallbackRule = (snapshot, extension, c10) => {
  const levels = c10.levelsForMailbox(snapshot, extension);
  const offices = snapshot && snapshot.offices || {};
  let longest = levels.office || null;
  Object.keys(offices).forEach((key) => {
    longest = longerOf(longest, offices[key].retention || null);
  });
  return longerOf(longest, levels.company || null);
};
const shouldPurge = (message, snapshot, c10, now) => {
  const ext = text(message && message.vm_target_extension);
  const hold = c10.holdForMailbox(snapshot, ext);
  if (hold) return c10.shouldPurge(message, levelsForMailbox(snapshot, ext, c10), hold, now);
  const unreadable = snapshot && snapshot.queuesUnreadable;
  if (unreadable && ext && !knownToC10(snapshot, ext)) {
    const rule = fallbackRule(snapshot, ext, c10);
    return {
      purge: false,
      reason: `contact centre rules unreadable (${unreadable}); kept at the longer of office and company (${c10.describeRule(rule)}) and skipped this run`,
      rule,
      source: "queue-fallback",
      skipped: true
    };
  }
  const verdict = c10.shouldPurge(message, levelsForMailbox(snapshot, ext, c10), null, now);
  if (verdict.source === "group" && (snapshot && snapshot.queues || {})[ext] && !knownToC10(snapshot, ext)) {
    return { ...verdict, source: "contact_centre" };
  }
  return verdict;
};
const selectionCutoff = (snapshot, c10, now) => {
  const base = c10.selectionCutoff(snapshot, now);
  const queues = snapshot && snapshot.queues || {};
  const rules = Object.keys(queues).map((ext) => queues[ext].retention).filter(Boolean);
  if (!rules.length) return base;
  const at = now || /* @__PURE__ */ new Date();
  if (rules.some((rule) => rule.mode === "immediate")) return at;
  const days = rules.filter((rule) => rule.mode === "days").map((rule) => rule.days);
  if (!days.length) return base;
  const queueCutoff = new Date(at.getTime() - Math.min.apply(null, days) * 86400 * 1e3);
  if (!base) return queueCutoff;
  return queueCutoff.getTime() > base.getTime() ? queueCutoff : base;
};
const loadQueueRules = async (company, Queue, c10) => {
  const load = { queues: {}, unreadable: null };
  try {
    const rows = await Queue.find(
      { company_uuid: company && company.uuid },
      { extension: 1, site_uuid: 1, settings: 1 }
    ).lean();
    (rows || []).forEach((row) => {
      const ext = text(row.extension);
      if (!ext) return;
      const voicemail = c10.asObject(c10.asObject(row.settings).voicemail);
      const hold = c10.asObject(voicemail.legal_hold);
      load.queues[ext] = {
        site_uuid: text(row.site_uuid) || null,
        retention: c10.readRetentionNode(voicemail.retention),
        hold: hold.active === true ? { scope: "mailbox", mailbox: ext, reason: text(hold.reason) || "contact centre legal hold" } : null
      };
    });
  } catch (error) {
    load.queues = {};
    load.unreadable = text(error && error.message) || "MongoDB could not be read";
  }
  return load;
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  fallbackRule,
  knownToC10,
  levelsForMailbox,
  loadQueueRules,
  longerOf,
  mergeQueues,
  selectionCutoff,
  shouldPurge
});
