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

// src/lib/role-selection.ts
var role_selection_exports = {};
__export(role_selection_exports, {
  displayedRoleSelection: () => displayedRoleSelection,
  storedRoleSelection: () => storedRoleSelection
});
module.exports = __toCommonJS(role_selection_exports);

// src/pages/admin-settings/roles/role-names.ts
var ROLE_DISPLAY = {
  ADMIN: {
    name: "Account owner",
    description: "Runs the whole account. Everything the company has, including billing."
  },
  MANAGER: {
    name: "Location admin",
    description: "Runs a location day to day: its people, numbers and call handling."
  },
  SUPERVISOR: {
    name: "Supervisor",
    description: "Watches and helps the people in their groups. Configures nothing."
  },
  AGENT: {
    name: "Agent",
    description: "Answers calls from queues and groups, and handles their own phone."
  },
  "SUB-ADMIN": {
    name: "Group admin",
    description: "Looks after one group of people: adds them, removes them, sets their phones."
  }
};
var normalise = (stored) => String(stored ?? "").trim().toUpperCase().replace(/[\s_]+/g, "-");
var looksLikeUuid = (value) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
var roleDisplayName = (stored) => {
  const raw = String(stored ?? "").trim();
  if (!raw) return "No role";
  if (looksLikeUuid(raw)) return "Unknown role";
  return ROLE_DISPLAY[normalise(raw)]?.name ?? raw;
};
var ROLE_NAMES = [
  ROLE_DISPLAY.ADMIN.name,
  ROLE_DISPLAY.MANAGER.name,
  ROLE_DISPLAY["SUB-ADMIN"].name,
  ROLE_DISPLAY.SUPERVISOR.name,
  ROLE_DISPLAY.AGENT.name
];

// src/lib/role-selection.ts
function storedRoleSelection(role) {
  const value = role?.type === "custom" ? role.uuid : role?.role_uuid;
  return role?.name && value ? { label: role.name, value } : { label: "", value: "" };
}
function displayedRoleSelection(value) {
  return value ? { ...value, label: roleDisplayName(value.label) } : null;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  displayedRoleSelection,
  storedRoleSelection
});
