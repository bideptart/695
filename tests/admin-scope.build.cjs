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

// src/lib/admin-scope.ts
var admin_scope_exports = {};
__export(admin_scope_exports, {
  GROUP_ADMIN_IDENTITY_REASON: () => GROUP_ADMIN_IDENTITY_REASON,
  LEVELS: () => LEVELS,
  OUTSIDE_SCOPE_REASON: () => OUTSIDE_SCOPE_REASON,
  SUPERVISOR_REACH_REASON: () => SUPERVISOR_REACH_REASON,
  SUPERVISOR_REASON: () => SUPERVISOR_REASON,
  blankScope: () => blankScope,
  canSetScope: () => canSetScope,
  checkScope: () => checkScope,
  companyWide: () => companyWide,
  describeScope: () => describeScope,
  effectiveScope: () => effectiveScope,
  effectiveScopeOfRow: () => effectiveScopeOfRow,
  hasReach: () => hasReach,
  inReach: () => inReach,
  isAdminRole: () => isAdminRole,
  isLevel: () => isLevel,
  isScopeSaveable: () => isScopeSaveable,
  levelsFor: () => levelsFor,
  locksFor: () => locksFor,
  managedGroupUuids: () => managedGroupUuids,
  memberGroupUuids: () => memberGroupUuids,
  normaliseScope: () => normaliseScope,
  reachOf: () => reachOf,
  scopeSuffix: () => scopeSuffix
});
module.exports = __toCommonJS(admin_scope_exports);
var LEVELS = [
  {
    level: "company",
    label: "Whole company",
    description: "Every location, every group and every person. For a regional or whole-company admin; only the account owner can grant it."
  },
  {
    level: "location",
    label: "Chosen locations",
    description: "The people at the locations you pick. One location for a location admin, several for somebody who covers a region. Nothing saved means their own location."
  },
  {
    level: "group",
    label: "Chosen groups",
    description: "The members of the groups you pick, wherever those people sit. Nothing saved means the groups they run as manager."
  }
];
var levelInfo = (level) => LEVELS.find((item) => item.level === level);
var levelsFor = (role) => {
  if (role === "MANAGER") return [levelInfo("location"), levelInfo("company")];
  if (role === "SUB-ADMIN") return [levelInfo("group")];
  return [];
};
var isAdminRole = (role) => role === "ADMIN" || role === "MANAGER" || role === "SUB-ADMIN";
var hasReach = (role) => isAdminRole(role) || role === "SUPERVISOR";
var cleanList = (list) => {
  if (!Array.isArray(list)) return [];
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  list.forEach((item) => {
    const value = typeof item === "string" ? item.trim() : "";
    if (!value || seen.has(value)) return;
    seen.add(value);
    out.push(value);
  });
  return out;
};
var isLevel = (value) => value === "company" || value === "location" || value === "group";
var normaliseScope = (raw) => {
  const source = raw && typeof raw === "object" ? raw : null;
  if (!source || !isLevel(source.level)) return null;
  return {
    level: source.level,
    location_uuids: source.level === "location" ? cleanList(source.location_uuids) : [],
    group_uuids: source.level === "group" ? cleanList(source.group_uuids) : []
  };
};
var companyWide = (scope) => !scope || scope.level === "company";
var blankScope = () => ({ level: "company", location_uuids: [], group_uuids: [] });
var scopeOf = (level, uuids = []) => ({
  level,
  location_uuids: level === "location" ? uuids : [],
  group_uuids: level === "group" ? uuids : []
});
var effectiveScope = ({
  role,
  stored,
  site_uuid,
  managed_group_uuids,
  member_group_uuids
}) => {
  if (role === "ADMIN") {
    return { role, scope: scopeOf("company"), source: "role-default", origin: "owner" };
  }
  if (role === "MANAGER") {
    if (stored?.level === "company") return { role, scope: stored, source: "stored", origin: "stored" };
    if (stored?.level === "location" && stored.location_uuids.length > 0) {
      return { role, scope: stored, source: "stored", origin: "stored" };
    }
    if (stored?.level === "group" && stored.group_uuids.length > 0) {
      return { role, scope: stored, source: "stored", origin: "stored" };
    }
    const own = String(site_uuid || "").trim();
    return own ? { role, scope: scopeOf("location", [own]), source: "role-default", origin: "own-location" } : { role, scope: scopeOf("location"), source: "role-default", origin: "none" };
  }
  if (role === "SUB-ADMIN") {
    if (stored?.level === "group" && stored.group_uuids.length > 0) {
      return { role, scope: stored, source: "stored", origin: "stored" };
    }
    const managed = cleanList(managed_group_uuids);
    return managed.length > 0 ? { role, scope: scopeOf("group", managed), source: "role-default", origin: "managed-groups" } : { role, scope: scopeOf("group"), source: "role-default", origin: "none" };
  }
  if (role === "SUPERVISOR") {
    const member = cleanList(member_group_uuids);
    return member.length > 0 ? { role, scope: scopeOf("group", member), source: "role-default", origin: "member-groups" } : { role, scope: scopeOf("group"), source: "role-default", origin: "none" };
  }
  return null;
};
var originOf = (role, scope, source) => {
  if (role === "SUPERVISOR") return scope.group_uuids.length > 0 ? "member-groups" : "none";
  if (source === "stored") return "stored";
  if (role === "ADMIN") return "owner";
  if (scope.level === "company") return "stored";
  if (role === "MANAGER") return scope.location_uuids.length > 0 ? "own-location" : "none";
  return scope.group_uuids.length > 0 ? "managed-groups" : "none";
};
var effectiveScopeOfRow = (row, derive = {}) => {
  const role = row.system_role;
  if (!hasReach(role)) return null;
  const server = row.effective_scope ? normaliseScope(row.effective_scope) : null;
  const source = row.scope_source === "stored" || row.scope_source === "role-default" ? row.scope_source : null;
  if (server && source) {
    return { role, scope: server, source, origin: originOf(role, server, source) };
  }
  return effectiveScope({
    role,
    stored: row.admin_scope,
    site_uuid: derive.site_uuid,
    managed_group_uuids: Array.isArray(row.managed_group_uuids) ? row.managed_group_uuids : derive.managed_group_uuids,
    member_group_uuids: Array.isArray(row.member_group_uuids) ? row.member_group_uuids : derive.member_group_uuids
  });
};
var parseManager = (raw) => {
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw || "{}") : raw;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
};
var parseMemberList = (raw) => {
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw || "[]") : raw;
    return Array.isArray(parsed) ? parsed.filter((item) => Boolean(item) && typeof item === "object") : [];
  } catch {
    return [];
  }
};
var entryIsPerson = (entry, person) => {
  const entryUuid = String(entry.user_uuid || entry.uuid || "").trim();
  if (entryUuid) return Boolean(person.uuid) && entryUuid === person.uuid;
  const entryExtension = String(entry.value || entry.extension || "").trim();
  return Boolean(person.extension) && entryExtension === person.extension;
};
var memberGroupUuids = (person, groups) => {
  const uuid = String(person.uuid || "").trim();
  const extension = String(person.extension || "").trim();
  if (!uuid && !extension) return [];
  return cleanList(
    (Array.isArray(groups) ? groups : []).filter(
      (group) => parseMemberList(group?.members).some((member) => entryIsPerson(member, { uuid, extension }))
    ).map((group) => String(group?.uuid || ""))
  );
};
var managedGroupUuids = (person, groups) => {
  const uuid = String(person.uuid || "").trim();
  const extension = String(person.extension || "").trim();
  if (!uuid && !extension) return [];
  return cleanList(
    (Array.isArray(groups) ? groups : []).filter((group) => {
      const manager = parseManager(group?.manager);
      if (!manager) return false;
      const managerUuid = String(manager.user_uuid || "").trim();
      if (managerUuid) return Boolean(uuid) && managerUuid === uuid;
      return Boolean(extension) && String(manager.value || "").trim() === extension;
    }).map((group) => String(group?.uuid || ""))
  );
};
var nameIn = (list, uuid) => list.find((item) => item.uuid === uuid)?.name || "a deleted entry";
var namesOf = (scope, directory) => {
  const uuids = scope.level === "location" ? scope.location_uuids : scope.group_uuids;
  const list = scope.level === "location" ? directory.locations : directory.groups;
  return uuids.map((uuid) => nameIn(list, uuid));
};
var scopeSuffix = (effective, directory) => {
  if (!effective) return "";
  if (effective.origin === "owner") return "";
  if (effective.scope.level === "company") return "whole company";
  const names = namesOf(effective.scope, directory);
  if (names.length === 0) return effective.scope.level === "location" ? "no location yet" : "no groups yet";
  if (names.length <= 2) return names.join(", ");
  return `${names[0]} +${names.length - 1}`;
};
var describeScope = (effective, directory) => {
  if (!effective) return "Scope does not apply";
  const { scope, origin } = effective;
  if (origin === "owner") return "Whole company (account owner)";
  if (scope.level === "company") return "Whole company (set by the owner)";
  const names = namesOf(scope, directory);
  if (origin === "own-location") return `Their location: ${names.join(", ")}`;
  if (origin === "managed-groups") return `Their groups (as manager): ${names.join(", ")}`;
  if (origin === "member-groups") return `Their groups: ${names.join(", ")}`;
  if (effective.role === "SUPERVISOR") return "In no group yet \u2014 reaches nobody";
  if (origin === "none" || names.length === 0) {
    return scope.level === "location" ? "No location yet \u2014 reaches nobody" : "Runs no group yet \u2014 reaches nobody";
  }
  const what = scope.level === "location" ? "Location" : "Group";
  return `${names.length === 1 ? what : `${what}s`}: ${names.join(", ")}`;
};
var checkScope = (scope, directory) => {
  const problems = [];
  if (scope.level === "location") {
    if (scope.location_uuids.length === 0) {
      problems.push({
        field: "locations",
        message: "Pick at least one location, or this admin covers nobody at all.",
        blocking: true
      });
    }
    const known = new Set(directory.locations.map((item) => item.uuid));
    scope.location_uuids.filter((uuid) => !known.has(uuid)).forEach(
      (uuid) => problems.push({
        field: "locations",
        message: `A location on this list no longer exists (${uuid}). Remove it.`,
        blocking: true
      })
    );
    if (directory.locations.length > 0 && scope.location_uuids.length === directory.locations.length) {
      problems.push({
        field: "level",
        message: 'This covers every location you have, which is the same as the whole company. Choose "Whole company" so it stays true when you open the next location.',
        blocking: false
      });
    }
  }
  if (scope.level === "group") {
    if (scope.group_uuids.length === 0) {
      problems.push({
        field: "groups",
        message: "Pick at least one group, or this admin covers nobody at all.",
        blocking: true
      });
    }
    const known = new Set(directory.groups.map((item) => item.uuid));
    scope.group_uuids.filter((uuid) => !known.has(uuid)).forEach(
      (uuid) => problems.push({
        field: "groups",
        message: `A group on this list no longer exists (${uuid}). Remove it.`,
        blocking: true
      })
    );
  }
  return problems;
};
var isScopeSaveable = (problems) => !problems.some((problem) => problem.blocking);
var canSetScope = (me, them) => {
  if (!me.role) {
    return { allowed: false, reason: "Your role could not be determined." };
  }
  if (me.uuid === them.uuid) {
    return { allowed: false, reason: "You cannot change your own scope. Ask the account owner." };
  }
  if (me.role !== "ADMIN" && me.role !== "MANAGER") {
    return { allowed: false, reason: "Only the account owner or an account admin can set scopes." };
  }
  if (me.role !== "ADMIN" && !companyWide(me.scope)) {
    return {
      allowed: false,
      reason: "Only an administrator over the whole company can set scopes."
    };
  }
  if (them.role === "ADMIN") {
    return { allowed: false, reason: "The account owner always covers the whole company." };
  }
  if (them.role === "SUPERVISOR") {
    return { allowed: false, reason: SUPERVISOR_REACH_REASON };
  }
  if (them.role === "MANAGER" && me.role !== "ADMIN") {
    return { allowed: false, reason: "Only the account owner can change an account admin's scope." };
  }
  if (them.role !== "MANAGER" && them.role !== "SUB-ADMIN") {
    return { allowed: false, reason: "Scope applies to administrators only." };
  }
  return { allowed: true, reason: "" };
};
var inReach = (scope, target) => {
  if (scope.level === "company") return true;
  if (scope.level === "location") {
    return Boolean(target.locationUuid) && scope.location_uuids.includes(String(target.locationUuid));
  }
  const covered = new Set(scope.group_uuids);
  return (target.groupUuids || []).some((uuid) => covered.has(uuid));
};
var reachOf = (scope, people) => {
  const list = Array.isArray(people) ? people : [];
  if (scope.level === "company") return { people: list.length, unplaced: 0, totalPeople: list.length };
  const unplaced = scope.level === "location" ? list.filter((person) => !person.locationUuid).length : list.filter((person) => !(person.groupUuids || []).length).length;
  const reached = list.filter((person) => inReach(scope, person)).length;
  return { people: reached, unplaced, totalPeople: list.length };
};
var OUTSIDE_SCOPE_REASON = "Outside your scope. A location admin reaches their location; a group admin reaches the groups they run.";
var GROUP_ADMIN_IDENTITY_REASON = "A group admin changes duty, skills and group membership. Changing who a person is, their role, or removing them needs a location admin or the account owner.";
var SUPERVISOR_REASON = "A supervisor watches and helps the people in their groups. Changing a person's settings needs a group or location admin.";
var SUPERVISOR_REACH_REASON = "A supervisor's reach is the groups they belong to.";
var NO_LOCKS = { edit: null, identity: null };
var locksFor = (me, target) => {
  if (!me) return NO_LOCKS;
  if (me.role === "SUPERVISOR") return { edit: SUPERVISOR_REASON, identity: SUPERVISOR_REASON };
  if (me.scope.level === "company") return NO_LOCKS;
  if (!inReach(me.scope, target)) return { edit: OUTSIDE_SCOPE_REASON, identity: OUTSIDE_SCOPE_REASON };
  if (me.role === "SUB-ADMIN") return { edit: null, identity: GROUP_ADMIN_IDENTITY_REASON };
  return NO_LOCKS;
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  GROUP_ADMIN_IDENTITY_REASON,
  LEVELS,
  OUTSIDE_SCOPE_REASON,
  SUPERVISOR_REACH_REASON,
  SUPERVISOR_REASON,
  blankScope,
  canSetScope,
  checkScope,
  companyWide,
  describeScope,
  effectiveScope,
  effectiveScopeOfRow,
  hasReach,
  inReach,
  isAdminRole,
  isLevel,
  isScopeSaveable,
  levelsFor,
  locksFor,
  managedGroupUuids,
  memberGroupUuids,
  normaliseScope,
  reachOf,
  scopeSuffix
});
