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
var governedFieldGuard_exports = {};
__export(governedFieldGuard_exports, {
  GOVERNED_FIELD_ACTIONS: () => GOVERNED_FIELD_ACTIONS,
  LOCKED_MESSAGE: () => LOCKED_MESSAGE,
  applyStarterSettings: () => applyStarterSettings,
  decideDisplayNumberWrite: () => decideDisplayNumberWrite,
  isAdminRole: () => isAdminRole,
  lockDecisionFor: () => lockDecisionFor,
  lockModes: () => lockModes,
  lockedResponse: () => lockedResponse,
  materialNumber: () => materialNumber,
  numberBelongsToPerson: () => numberBelongsToPerson,
  numberCandidates: () => numberCandidates,
  parseSettings: () => parseSettings,
  preserveGovernedPaths: () => preserveGovernedPaths,
  recordGovernedField: () => recordGovernedField,
  storedDefaultCallerId: () => storedDefaultCallerId,
  withDefaultCallerId: () => withDefaultCallerId
});
module.exports = __toCommonJS(governedFieldGuard_exports);
const GOVERNED_FIELD_ACTIONS = {
  buyVirtual: "number.signup_purchase.locked_caller_id",
  bulkRole: "people.bulk_role.settings_template"
};
const LOCKED_MESSAGE = "Your company or office has locked these settings. Ask an admin to change them.";
const lockedResponse = (fields) => ({
  success: false,
  message: LOCKED_MESSAGE,
  locked_fields: fields
});
const text = (value) => String(value === null || value === void 0 ? "" : value).trim();
const isPlainObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);
const warnWith = (deps, message, detail) => {
  const sink = deps && typeof deps.warn === "function" ? deps.warn : console.error;
  sink(message, detail);
};
const isAdminRole = (role) => text(role).toUpperCase() === "ADMIN";
const parseSettings = (value) => {
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return isPlainObject(parsed) ? parsed : null;
    } catch (error) {
      return null;
    }
  }
  return isPlainObject(value) ? value : null;
};
const materialNumber = (value) => value === void 0 || value === null ? "" : String(value).trim().replace(/[^\d+]/g, "");
const withDefaultCallerId = (callForwarding, next) => {
  const blob = isPlainObject(callForwarding) ? { ...callForwarding } : {};
  const outgoing = isPlainObject(blob.outgoing_calls) ? { ...blob.outgoing_calls } : {};
  outgoing.default_caller_id = next;
  blob.outgoing_calls = outgoing;
  return blob;
};
const storedDefaultCallerId = (callForwarding) => {
  const blob = parseSettings(callForwarding);
  const outgoing = blob && isPlainObject(blob.outgoing_calls) ? blob.outgoing_calls : null;
  return outgoing ? text(outgoing.default_caller_id) : "";
};
const lockModes = (deps) => {
  const env = deps && deps.env || process.env;
  return {
    company: text(env.COMPANY_POLICY_LOCK || "report").toLowerCase(),
    office: text(env.OFFICE_POLICY_LOCK || "enforce").toLowerCase()
  };
};
const PROBES = ["__mcm_lock_probe__", { __mcm_lock_probe__: true, value: "__mcm_lock_probe__" }];
const UNLOCKED = { locked: false, known: true, enforced: false, tiers: [] };
const lockDecisionFor = async (args, deps) => {
  if (isAdminRole(args.auth && args.auth.role)) return UNLOCKED;
  if (args.feature === "role") return UNLOCKED;
  const stored = parseSettings(args.storedSettings) || {};
  const modes = lockModes(deps);
  const companyUuid = text(args.auth && args.auth.company_uuid);
  const tiers = [];
  try {
    for (const probe of PROBES) {
      const incoming = { ...stored, [args.settingsPath]: probe };
      const [company, office] = await Promise.all([
        deps.companyLockedViolations(args.auth, stored, incoming),
        deps.siteLockedViolations(companyUuid, text(args.siteUuid), stored, incoming)
      ]);
      if (Array.isArray(company) && company.indexOf(args.feature) !== -1 && tiers.indexOf("company") === -1) {
        tiers.push("company");
      }
      if (Array.isArray(office) && office.indexOf(args.feature) !== -1 && tiers.indexOf("office") === -1) {
        tiers.push("office");
      }
    }
  } catch (error) {
    warnWith(deps, `governedFieldGuard: could not read the ${args.feature} lock; the write was not refused.`, error);
    return { locked: false, known: false, enforced: false, tiers: [] };
  }
  const enforced = tiers.indexOf("company") !== -1 && modes.company === "enforce" || tiers.indexOf("office") !== -1 && modes.office === "enforce";
  return { locked: tiers.length > 0, known: true, enforced, tiers };
};
const decideDisplayNumberWrite = async (args, deps) => {
  const next = materialNumber(args.next);
  const changes = materialNumber(args.person && args.person.caller_id) !== next || materialNumber(storedDefaultCallerId(args.person && args.person.call_forwarding)) !== next;
  const lock = await lockDecisionFor(
    {
      feature: "display_number",
      settingsPath: "display_number",
      auth: args.auth,
      storedSettings: args.person && args.person.settings,
      siteUuid: args.person && args.person.site_uuid
    },
    deps
  );
  if (!changes || !lock.enforced) return { refuse: false, response: null, changes, lock };
  return { refuse: true, response: lockedResponse(["display_number"]), changes, lock };
};
const numberCandidates = (number) => {
  const raw = text(number);
  const digits = raw.replace(/\D/g, "");
  return Array.from(new Set([raw, digits ? `+${digits}` : "", digits].filter(Boolean)));
};
const numberBelongsToPerson = async (args, deps) => {
  if (!args.changes) return { ok: true, reason: "", known: true };
  const next = text(args.next);
  if (!next) return { ok: true, reason: "", known: true };
  const companyUuid = text(args.companyUuid) || text(args.person && args.person.company_uuid);
  if (!companyUuid) {
    return { ok: false, reason: "This number could not be checked against your account.", known: false };
  }
  if (!deps.DIDNumber || !deps.Op) {
    return { ok: false, reason: "This number could not be checked against your account.", known: false };
  }
  let row = null;
  try {
    row = await deps.DIDNumber.findOne({
      where: {
        company_uuid: companyUuid,
        did_number: { [deps.Op.in]: numberCandidates(next) }
      },
      attributes: ["did_number", "user_uuid"],
      raw: true
    });
  } catch (error) {
    warnWith(deps, "governedFieldGuard: could not check who this number belongs to; the change was refused.", error);
    return { ok: false, reason: "This number could not be checked against your account.", known: false };
  }
  if (!row) {
    return { ok: false, reason: "That number is not one of your account\u2019s numbers.", known: true };
  }
  const holder = text(row.user_uuid);
  const me = text(args.person && args.person.uuid);
  if (holder && me && holder !== me) {
    return { ok: false, reason: "That number belongs to somebody else in your account.", known: true };
  }
  return { ok: true, reason: "", known: true };
};
const preserveGovernedPaths = (fresh, rebuilt, paths) => {
  const source = parseSettings(fresh);
  const out = isPlainObject(rebuilt) ? { ...rebuilt } : {};
  if (!source) return out;
  paths.forEach((path) => {
    const keys = String(path).split(".");
    if (keys.some((key) => key === "__proto__" || key === "prototype" || key === "constructor")) return;
    let from = source;
    for (const key of keys) {
      from = isPlainObject(from) ? from[key] : void 0;
    }
    if (from === void 0) return;
    let target = out;
    for (let index = 0; index < keys.length - 1; index += 1) {
      const key = keys[index];
      target[key] = isPlainObject(target[key]) ? { ...target[key] } : {};
      target = target[key];
    }
    target[keys[keys.length - 1]] = from;
  });
  return out;
};
const applyStarterSettings = (args) => {
  const current = parseSettings(args.storedSettings) || {};
  const starter = parseSettings(args.starter);
  if (!starter) return { settings: null, applied: [], skippedLocked: [], skippedChosen: [] };
  const applied = [];
  const skippedLocked = [];
  const skippedChosen = [];
  Object.keys(starter).forEach((key) => {
    if (args.isLocked && args.isLocked(key)) {
      skippedLocked.push(key);
      return;
    }
    const held = current[key];
    if (held === void 0 || held === null) applied.push(key);
    else skippedChosen.push(key);
  });
  if (applied.length === 0) return { settings: null, applied, skippedLocked, skippedChosen };
  const settings = { ...current };
  applied.forEach((key) => {
    settings[key] = starter[key];
  });
  return { settings, applied, skippedLocked, skippedChosen };
};
const recordGovernedField = async (note, deps) => {
  try {
    const companyUuid = text(note.companyUuid) || text(note.auth && note.auth.company_uuid);
    if (!companyUuid || typeof deps.record !== "function") return false;
    await deps.record(
      {
        company_uuid: companyUuid,
        actor_uuid: text(note.auth && note.auth.uuid) || "system:governed-field",
        actor_role: note.auth && note.auth.role || "SYSTEM",
        acting_for_uuid: null,
        client_ip: null
      },
      {
        action: GOVERNED_FIELD_ACTIONS[note.action],
        entity_type: "user",
        entity_uuid: note.entityUuid === void 0 ? null : note.entityUuid,
        summary: note.summary,
        changes: note.changes
      }
    );
    return true;
  } catch (error) {
    warnWith(deps, "governedFieldGuard: could not record a governed field change; the write went ahead.", error);
    return false;
  }
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  GOVERNED_FIELD_ACTIONS,
  LOCKED_MESSAGE,
  applyStarterSettings,
  decideDisplayNumberWrite,
  isAdminRole,
  lockDecisionFor,
  lockModes,
  lockedResponse,
  materialNumber,
  numberBelongsToPerson,
  numberCandidates,
  parseSettings,
  preserveGovernedPaths,
  recordGovernedField,
  storedDefaultCallerId,
  withDefaultCallerId
});
