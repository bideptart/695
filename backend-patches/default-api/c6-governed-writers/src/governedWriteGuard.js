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
var governedWriteGuard_exports = {};
__export(governedWriteGuard_exports, {
  GOVERNED_ROUTING_ACTIONS: () => GOVERNED_ROUTING_ACTIONS,
  GOVERNED_WRITE_ACTIONS: () => GOVERNED_WRITE_ACTIONS,
  applyCallerIdSet: () => applyCallerIdSet,
  callerIdCandidates: () => callerIdCandidates,
  changesCallerId: () => changesCallerId,
  displayNumberLocked: () => displayNumberLocked,
  nextCallerIdFrom: () => nextCallerIdFrom,
  noteGovernedOverwrite: () => noteGovernedOverwrite,
  noteRoutingRewrite: () => noteRoutingRewrite,
  readRoutingSlot: () => readRoutingSlot,
  releaseCallerId: () => releaseCallerId,
  setCallerId: () => setCallerId,
  systemActorFor: () => systemActorFor,
  withDefaultCallerId: () => withDefaultCallerId
});
module.exports = __toCommonJS(governedWriteGuard_exports);
const GOVERNED_WRITE_ACTIONS = {
  release: "number.release.locked_caller_id",
  unassign: "number.unassign.locked_caller_id",
  create: "number.create.locked_caller_id",
  import: "number.import.locked_caller_id",
  purge: "person.purge.locked_caller_id"
};
const text = (value) => String(value === null || value === void 0 ? "" : value).trim();
const warnWith = (deps, message, detail) => {
  const sink = deps && typeof deps.warn === "function" ? deps.warn : console.error;
  sink(message, detail);
};
const callerIdCandidates = (didNumber) => {
  const raw = text(didNumber);
  const digits = raw.replace(/\D/g, "");
  return Array.from(new Set([raw, digits ? `+${digits}` : "", digits].filter(Boolean)));
};
const withDefaultCallerId = (callForwarding, next) => {
  const blob = callForwarding && typeof callForwarding === "object" && !Array.isArray(callForwarding) ? { ...callForwarding } : {};
  const outgoing = blob.outgoing_calls && typeof blob.outgoing_calls === "object" && !Array.isArray(blob.outgoing_calls) ? { ...blob.outgoing_calls } : {};
  outgoing.default_caller_id = next;
  blob.outgoing_calls = outgoing;
  return blob;
};
const nextCallerIdFrom = (remaining) => {
  const number = text(remaining && remaining.did_number);
  return number ? number : null;
};
const changesCallerId = (before, after) => text(before) !== text(after);
const systemActorFor = (companyUuid, dbName) => ({
  uuid: "system:governed-write",
  company_uuid: companyUuid,
  db_name: dbName,
  role: "ADMIN"
});
const displayNumberLocked = async (auth, deps) => {
  try {
    const policy = await deps.readPolicy(auth);
    if (!policy || !policy.source || policy.source === "none") return { locked: false, known: true };
    return { locked: deps.lockedFieldsIn(policy.settings).indexOf("display_number") !== -1, known: true };
  } catch (error) {
    warnWith(deps, "governedWriteGuard: could not read the company policy; the write went ahead.", error);
    return { locked: false, known: false };
  }
};
const noteGovernedOverwrite = async (note, deps) => {
  try {
    if (!changesCallerId(note.before, note.after)) return false;
    const companyUuid = text(note.auth?.company_uuid) || text(note.person?.company_uuid);
    if (!companyUuid) return false;
    let auth = note.auth && text(note.auth.db_name) ? note.auth : null;
    if (!auth) {
      const company = await deps.Company.findOne({
        where: { uuid: companyUuid },
        attributes: ["uuid", "db_name"],
        raw: true
      });
      const dbName = text(company && company.db_name);
      if (!dbName) return false;
      auth = systemActorFor(companyUuid, dbName);
    }
    const { locked, known } = await displayNumberLocked(auth, deps);
    if (!locked && known) return false;
    await deps.record(
      {
        company_uuid: companyUuid,
        actor_uuid: text(note.auth?.uuid) || "system:governed-write",
        actor_role: note.auth?.role ?? "SYSTEM",
        acting_for_uuid: null,
        client_ip: null
      },
      {
        action: GOVERNED_WRITE_ACTIONS[note.action],
        entity_type: "user",
        entity_uuid: note.person?.uuid ?? null,
        summary: known ? `This changed a Default Caller ID that the company has locked.${note.why ? ` ${note.why}` : ""}` : `This changed a Default Caller ID and the company policy could not be read.${note.why ? ` ${note.why}` : ""}`,
        changes: {
          caller_id: { from: text(note.before) || null, to: text(note.after) || null },
          lock: known ? "locked" : "unknown"
        }
      }
    );
    return true;
  } catch (error) {
    warnWith(deps, "governedWriteGuard: could not record a locked caller-id change; the write went ahead.", error);
    return false;
  }
};
const releaseCallerId = async (request, deps) => {
  const outcome = { changed: [], handled: false };
  const candidates = callerIdCandidates(request.didNumber);
  if (!candidates.length) return outcome;
  const where = { caller_id: { [deps.Op.in]: candidates } };
  const companyUuid = text(request.companyUuid);
  if (companyUuid) where.company_uuid = companyUuid;
  let people;
  try {
    people = await deps.User.findAll({ where, attributes: ["uuid", "company_uuid", "caller_id", "call_forwarding"] });
  } catch (error) {
    warnWith(deps, "governedWriteGuard: could not read the people showing this number.", error);
    return outcome;
  }
  outcome.handled = true;
  for (const person of people) {
    const uuid = text(person.uuid);
    if (!uuid) continue;
    let remaining = null;
    try {
      remaining = await deps.DIDNumber.findOne({
        where: {
          user_uuid: uuid,
          did_number: { [deps.Op.not ?? "not"]: candidates },
          deleted_at: null
        }
      });
    } catch (error) {
      warnWith(deps, `governedWriteGuard: could not re-resolve a default number for ${uuid}.`, error);
    }
    const next = nextCallerIdFrom(remaining);
    const before = text(person.caller_id) || null;
    if (!changesCallerId(before, next)) continue;
    const audited = await noteGovernedOverwrite(
      { action: request.action, person, before, after: next, auth: request.auth, why: request.why },
      deps
    );
    try {
      await deps.User.update(
        { caller_id: next, call_forwarding: withDefaultCallerId(person.call_forwarding, next) },
        { where: { uuid } }
      );
    } catch (error) {
      warnWith(deps, `governedWriteGuard: could not update the displayed number for ${uuid}.`, error);
      outcome.handled = false;
      continue;
    }
    outcome.changed.push({ uuid, from: before, to: next, audited });
  }
  return outcome;
};
const applyCallerIdSet = async (args, deps) => {
  const uuid = text(args.userUuid);
  const next = text(args.next) || null;
  if (!uuid) return { handled: false, audited: false, from: null, to: next };
  let person = null;
  try {
    const rows = await deps.User.findAll({
      where: { uuid },
      attributes: ["uuid", "company_uuid", "caller_id", "call_forwarding"]
    });
    person = rows && rows.length ? rows[0] : null;
  } catch (error) {
    warnWith(deps, `governedWriteGuard: could not read ${uuid} before setting a displayed number.`, error);
    return { handled: false, audited: false, from: null, to: next };
  }
  if (!person) return { handled: false, audited: false, from: null, to: next };
  const before = text(person.caller_id) || null;
  const audited = await noteGovernedOverwrite(
    { action: args.action, person, before, after: next, auth: args.auth, why: args.why },
    deps
  );
  try {
    await deps.User.update(
      { caller_id: next, call_forwarding: withDefaultCallerId(person.call_forwarding, next) },
      { where: { uuid } }
    );
  } catch (error) {
    warnWith(deps, `governedWriteGuard: could not set the displayed number for ${uuid}.`, error);
    return { handled: false, audited, from: before, to: next };
  }
  return { handled: true, audited, from: before, to: next };
};
const setCallerId = async (args, deps) => {
  const next = text(args.next) || null;
  const audited = await noteGovernedOverwrite(
    { action: args.action, person: args.person, before: args.person?.caller_id ?? null, after: next, auth: args.auth, why: args.why },
    deps
  );
  return { caller_id: next, call_forwarding: withDefaultCallerId(args.person?.call_forwarding, next), audited };
};
const GOVERNED_ROUTING_ACTIONS = {
  removeRewroteLocked: "person.remove.locked_routing_rewritten"
};
const readRoutingSlot = (blob, path) => {
  const keys = String(path).split(".");
  if (keys.some((key) => key === "__proto__" || key === "prototype" || key === "constructor")) return void 0;
  let at = blob;
  for (const key of keys) {
    if (!at || typeof at !== "object" || Array.isArray(at)) return void 0;
    at = at[key];
  }
  return at;
};
const noteRoutingRewrite = async (note, deps) => {
  const sink = deps && typeof deps.warn === "function" ? deps.warn : console.error;
  try {
    const slots = Array.isArray(note.slots) ? note.slots.filter((slot) => text(slot)) : [];
    if (!slots.length) return false;
    const companyUuid = text(note.auth?.company_uuid) || text(note.person?.company_uuid);
    if (!companyUuid) return false;
    const { locked, known } = await deps.isFeatureLocked(note.feature);
    if (!locked && known) return false;
    const destination = {};
    slots.forEach((slot) => {
      destination[slot] = {
        from: readRoutingSlot(note.beforeBlob, slot),
        to: readRoutingSlot(note.afterBlob, slot)
      };
    });
    await deps.record(
      {
        company_uuid: companyUuid,
        actor_uuid: text(note.auth?.uuid) || "system:governed-write",
        actor_role: note.auth?.role ?? "SYSTEM",
        acting_for_uuid: null,
        client_ip: null
      },
      {
        action: GOVERNED_ROUTING_ACTIONS.removeRewroteLocked,
        entity_type: "user",
        /* WHOSE rule moved — the colleague, not the person being removed. */
        entity_uuid: note.person?.uuid ?? null,
        summary: known ? `Removing a colleague changed this person's ${note.feature} routing, which the company has locked.` : `Removing a colleague changed this person's ${note.feature} routing and the company policy could not be read.`,
        changes: {
          locked_rule: note.feature,
          slots,
          removed_person: text(note.removedUuid) || null,
          destination,
          lock: known ? "locked" : "unknown"
        }
      }
    );
    return true;
  } catch (error) {
    sink("governedWriteGuard: could not record a locked routing rewrite; the removal went ahead.", error);
    return false;
  }
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  GOVERNED_ROUTING_ACTIONS,
  GOVERNED_WRITE_ACTIONS,
  applyCallerIdSet,
  callerIdCandidates,
  changesCallerId,
  displayNumberLocked,
  nextCallerIdFrom,
  noteGovernedOverwrite,
  noteRoutingRewrite,
  readRoutingSlot,
  releaseCallerId,
  setCallerId,
  systemActorFor,
  withDefaultCallerId
});
