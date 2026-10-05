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

// src/services/session/permissions.ts
var permissions_exports = {};
__export(permissions_exports, {
  PERMISSION_ACTS: () => PERMISSION_ACTS,
  PERMISSION_DEFS: () => PERMISSION_DEFS,
  SYSTEM_ROLES: () => SYSTEM_ROLES,
  actFor: () => actFor,
  can: () => can,
  canAll: () => canAll,
  deniedCopy: () => deniedCopy,
  derivePermissions: () => derivePermissions,
  isKnownPermission: () => isKnownPermission,
  isSystemRole: () => isSystemRole,
  permissionDef: () => permissionDef,
  permissionDomains: () => permissionDomains,
  permissionsInDomain: () => permissionsInDomain,
  sensitivityLabels: () => sensitivityLabels,
  stateForRole: () => stateForRole,
  systemRole: () => systemRole,
  visibleNavSections: () => visibleNavSections
});
module.exports = __toCommonJS(permissions_exports);

// src/utils/readPath.ts
var readPath = (source, path) => path.split(".").reduce((current, key) => {
  if (current !== null && typeof current === "object") {
    return current[key];
  }
  return void 0;
}, source);
var firstOf = (source, paths) => {
  for (const path of paths) {
    const value = readPath(source, path);
    if (value !== void 0 && value !== null && value !== "") return value;
  }
  return void 0;
};
var asString = (value) => typeof value === "string" && value.length > 0 ? value : null;
var firstString = (source, paths) => asString(firstOf(source, paths));

// src/services/session/permissions.ts
var d = (key, act, domain, extra = {}) => ({ key, act, domain, ...extra });
var PERMISSION_DEFS = [
  // Customers
  d("company.view", "view companies", "Customers"),
  d("company.create", "create a company", "Customers"),
  d("company.edit", "amend a company, its sites and its people", "Customers"),
  d("company.suspend", "change a company's service state", "Customers"),
  d("company.purge", "request the destruction of a cancelled company", "Customers", {
    twoPerson: true
  }),
  // Pricing
  d("plan.view", "view plans", "Pricing"),
  d("plan.edit", "amend a draft plan", "Pricing"),
  d("plan.publish", "publish a plan version", "Pricing", { twoPerson: true }),
  /* Conditional: a migration that raises anybody's price needs a second
     platform admin and answers 202. One that does not, does not. */
  d("plan.migrate", "move companies between plan versions", "Pricing", {
    twoPerson: "conditional"
  }),
  d("rate.view", "view rate cards", "Pricing"),
  d("rate.edit", "amend a draft rate card", "Pricing"),
  d("rate.publish", "publish a rate card version", "Pricing", { twoPerson: true }),
  // Cost and margin
  d("cost.view", "view carrier and vendor cost", "Cost & margin", { topLevelOnly: true }),
  d("cost.edit", "amend the cost price book", "Cost & margin", { topLevelOnly: true }),
  d("margin.view", "view margin", "Cost & margin", { topLevelOnly: true }),
  // Money
  d("invoice.view", "view invoices", "Money", { topLevelOnly: true }),
  d("invoice.issue", "issue an invoice", "Money", { topLevelOnly: true }),
  d("invoice.void", "void an issued invoice", "Money", { twoPerson: true, topLevelOnly: true }),
  d("credit.issue", "issue a credit", "Money", { twoPerson: "conditional" }),
  d("payment.retry", "retry a payment", "Money"),
  d("dunning.override", "override a dunning step", "Money"),
  d("charging.enable", "turn real charging on for a company", "Money", { twoPerson: true }),
  d("billing.view", "view the billing screens", "Money"),
  // Numbers and carriers
  d("number.order", "order a number", "Numbers"),
  d("number.assign", "assign a number", "Numbers"),
  d("number.release", "release a number", "Numbers"),
  d("carrier.view", "view carriers", "Numbers"),
  d("carrier.edit", "amend a carrier", "Numbers"),
  d("did.view", "view number inventory", "Numbers"),
  d("did.edit", "amend number inventory", "Numbers"),
  d("did.import", "import numbers into inventory", "Numbers"),
  d("did.release", "release a number from inventory", "Numbers"),
  // Recordings, reports and personal data
  d("recording.play", "play a recording", "Reports", { reauth: true, auditAsRead: true }),
  d("recording.export", "download a recording", "Reports", { reauth: true, auditAsRead: true }),
  d("report.view", "view reports", "Reports"),
  d("report.export.pii", "export a report containing personal data", "Reports", {
    reauth: true,
    auditAsRead: true
  }),
  d("dashboard.view", "view the platform dashboard", "Reports"),
  d("call.view", "view call records", "Reports", { auditAsRead: true }),
  d("sms.view", "view message records", "Reports", { auditAsRead: true }),
  d("meeting.view", "view meeting records", "Reports", { auditAsRead: true }),
  // Support
  d("impersonate.start", "sign in as a customer's user", "Support", { reauth: true }),
  d("impersonate.stop", "end an impersonation", "Support"),
  d("impersonate.view", "view impersonation sessions", "Support"),
  d("support.trace", "trace one call across the platform", "Support", { auditAsRead: true }),
  d("provisioning.view", "view provisioning and database health", "Support"),
  d("provisioning.retry", "retry a provisioning job", "Support"),
  // People and access
  d("admin.view", "view platform admins", "People & access"),
  d("admin.invite", "invite a platform admin", "People & access"),
  d("admin.disable", "disable a platform admin", "People & access"),
  d("admin.grant", "grant or revoke a role", "People & access", {
    twoPerson: "conditional",
    topLevelOnly: true
  }),
  d("admin.role.edit", "create or amend a custom role", "People & access", {
    reauth: true,
    topLevelOnly: true
  }),
  d("audit.view", "view the audit log", "People & access", { topLevelOnly: true }),
  d("approval.view", "view approval requests", "People & access"),
  d("approval.decide", "approve or reject a request", "People & access"),
  d("security.allowlist.view", "view the staff IP allow list", "People & access", {
    topLevelOnly: true
  }),
  d("security.allowlist.edit", "amend the staff IP allow list", "People & access", {
    topLevelOnly: true
  }),
  d("otp.master", "use the master one-time passcode setting", "People & access", { reauth: true }),
  // Trust and safety
  d("fraud.view", "view fraud alerts", "Trust & safety"),
  d("fraud.act", "act on fraud alerts and rules", "Trust & safety"),
  d("retention.view", "view retention policies", "Trust & safety"),
  d("retention.edit", "set a retention policy", "Trust & safety"),
  d("legalhold.edit", "place or lift a legal hold", "Trust & safety"),
  d("dsr.export", "build a data-subject export manifest", "Trust & safety", {
    reauth: true,
    auditAsRead: true
  }),
  d("dsr.erase", "record a data-subject erasure", "Trust & safety", {
    twoPerson: true,
    topLevelOnly: true
  }),
  d("registry.view", "view the messaging registry", "Trust & safety"),
  d("registry.edit", "record a registry entry", "Trust & safety"),
  // The rest of the existing admin surface
  d("organisation.view", "view organisations", "System"),
  d("organisation.edit", "amend an organisation", "System"),
  d("addon.view", "view add-ons", "System"),
  d("addon.edit", "amend add-ons", "System"),
  d("ai.view", "view AI usage", "System"),
  d("ai.edit", "amend an AI agent", "System"),
  d("alert.view", "view alerts", "System"),
  d("alert.edit", "amend alert rules", "System"),
  d("notification.view", "view notifications", "System"),
  d("notification.edit", "amend notification templates", "System"),
  d("notification.send", "send or re-send a notification", "System"),
  d("dnc.view", "view do-not-call lists", "System"),
  d("dnc.edit", "amend do-not-call lists", "System"),
  /* The collector's own keys. Until they landed it borrowed the provisioning
     ones, which meant granting "retry provisioning" also granted collection. */
  d("rollup.view", "view rollup collection runs", "Reports"),
  d("rollup.run", "start or stop a rollup collection", "Reports")
];
var BY_KEY = new Map(PERMISSION_DEFS.map((def) => [def.key, def]));
var PERMISSION_ACTS = Object.fromEntries(
  PERMISSION_DEFS.map((def) => [def.key, def.act])
);
var permissionDef = (key) => key ? BY_KEY.get(key) ?? null : null;
var actFor = (permission) => permissionDef(permission)?.act ?? null;
var isKnownPermission = (permission) => Boolean(permission) && BY_KEY.has(String(permission));
var permissionDomains = () => {
  const seen = [];
  PERMISSION_DEFS.forEach((def) => {
    if (!seen.includes(def.domain)) seen.push(def.domain);
  });
  return seen;
};
var permissionsInDomain = (domain) => PERMISSION_DEFS.filter((def) => def.domain === domain);
var sensitivityLabels = (def) => {
  if (!def) return [];
  const labels = [];
  if (def.twoPerson === true) labels.push("Needs a second platform admin");
  if (def.twoPerson === "conditional") labels.push("Needs a second platform admin sometimes");
  if (def.reauth) labels.push("Asks for the password again");
  if (def.topLevelOnly) labels.push("Not available on a scoped grant");
  if (def.auditAsRead) labels.push("Recorded as a read of personal data");
  return labels;
};
var SUPPORT_L1 = [
  "company.view",
  "dashboard.view",
  "report.view",
  "call.view",
  "sms.view",
  "meeting.view",
  "did.view",
  "carrier.view",
  "alert.view",
  "notification.view",
  "organisation.view",
  "impersonate.start",
  "impersonate.stop",
  "impersonate.view",
  "support.trace",
  "provisioning.view"
];
var SYSTEM_ROLES = [
  {
    key: "break_glass",
    name: "Break-glass owner",
    description: "Restores admin rights and nothing else. Every use raises an alert.",
    permissions: ["admin.grant"],
    alertsOnUse: true
  },
  {
    key: "platform_owner",
    name: "Platform owner",
    description: "Everything, including granting roles.",
    permissions: PERMISSION_DEFS.map((def) => def.key)
  },
  {
    key: "finance",
    name: "Finance",
    description: "Plans, rates, cost, invoices, credits, dunning. No customer data, no recordings.",
    permissions: [
      "company.view",
      "dashboard.view",
      "report.view",
      "billing.view",
      "plan.view",
      "plan.edit",
      "plan.publish",
      "plan.migrate",
      "rate.view",
      "rate.edit",
      "rate.publish",
      "carrier.view",
      "cost.view",
      "cost.edit",
      "margin.view",
      "invoice.view",
      "invoice.issue",
      "invoice.void",
      "credit.issue",
      "payment.retry",
      "dunning.override",
      "charging.enable",
      "addon.view",
      "addon.edit",
      "fraud.view",
      "fraud.act"
    ]
  },
  {
    key: "support_l1",
    name: "Support L1",
    description: "Reads a company and its calls, starts an impersonation. Changes nothing commercial.",
    permissions: SUPPORT_L1
  },
  {
    key: "support_l2",
    name: "Support L2",
    description: "Support L1 plus numbers, re-sends and a bounded credit.",
    permissions: [
      ...SUPPORT_L1,
      "number.order",
      "number.assign",
      "number.release",
      "did.edit",
      "notification.send",
      "credit.issue",
      "payment.retry",
      "fraud.view",
      "registry.view"
    ]
  },
  {
    key: "network_ops",
    name: "Network operations",
    description: "Carriers, numbers, quality, alerts. No money, no personal data.",
    permissions: [
      "company.view",
      "dashboard.view",
      "report.view",
      "organisation.view",
      "carrier.view",
      "carrier.edit",
      "did.view",
      "did.edit",
      "did.import",
      "did.release",
      "number.order",
      "number.assign",
      "number.release",
      "alert.view",
      "alert.edit",
      "call.view",
      "fraud.view",
      "fraud.act",
      "provisioning.view",
      "provisioning.retry",
      "rollup.view",
      "rollup.run",
      "registry.view",
      "registry.edit",
      "support.trace"
    ]
  },
  {
    key: "compliance",
    name: "Compliance",
    description: "Retention, legal hold, the audit log. Cannot change configuration.",
    permissions: [
      "audit.view",
      "company.view",
      "report.view",
      "report.export.pii",
      "recording.play",
      "recording.export",
      "dnc.view",
      "impersonate.view",
      "approval.view",
      "fraud.view",
      "retention.view",
      "retention.edit",
      "legalhold.edit",
      "dsr.export",
      "dsr.erase",
      "registry.view",
      "registry.edit"
    ]
  },
  {
    key: "read_only",
    name: "Read only",
    description: "Sees; touches nothing. The default for a new hire and for auditors.",
    permissions: [
      "company.view",
      "dashboard.view",
      "report.view",
      "plan.view",
      "rate.view",
      "did.view",
      "carrier.view",
      "addon.view",
      "ai.view",
      "alert.view",
      "notification.view",
      "dnc.view",
      "organisation.view",
      "call.view",
      "sms.view",
      "meeting.view",
      "fraud.view",
      "provisioning.view",
      "rollup.view",
      "retention.view",
      "registry.view"
    ]
  }
];
var systemRole = (key) => SYSTEM_ROLES.find((role) => role.key === key) ?? null;
var isSystemRole = (key) => Boolean(systemRole(key));
var stateForRole = (key) => ({
  mode: "keys",
  keys: [...systemRole(key)?.permissions ?? []],
  roles: [key],
  scope: "all",
  email: null,
  adminUuid: null,
  lastReauthAt: null
});
var deniedCopy = (permission, message) => {
  if (message) return message;
  const act = actFor(permission);
  return act ? `You do not have access to: ${act}.` : "You do not have access to this.";
};
var LEGACY_ROLES = ["SA", "AD"];
var derivePermissions = (session) => {
  const permissions = firstOf(session, [
    "permissions",
    "data.permissions",
    "result.permissions",
    "admin.permissions",
    "data.result.permissions"
  ]);
  if (Array.isArray(permissions)) {
    const roles = firstOf(session, ["roles", "data.roles", "result.roles"]);
    return {
      mode: "keys",
      keys: permissions.filter((key) => typeof key === "string"),
      roles: Array.isArray(roles) ? roles.filter((r) => typeof r === "string") : [],
      scope: firstOf(session, ["scope", "data.scope", "result.scope"]) ?? null,
      email: firstString(session, ["email", "data.email", "admin.email"]),
      adminUuid: firstString(session, ["uuid", "data.uuid", "admin.uuid"]),
      lastReauthAt: firstString(session, ["last_reauth_at", "data.last_reauth_at"])
    };
  }
  const role = firstString(session, [
    "role",
    "admin.role",
    "result.role",
    "data.result.role",
    "user.role"
  ]);
  const legacy = {
    mode: "legacy-all",
    keys: [],
    roles: role ? [role] : [],
    scope: null,
    email: firstString(session, ["email", "result.email", "data.result.email"]),
    adminUuid: firstString(session, ["uuid", "result.uuid"]),
    lastReauthAt: null
  };
  if (role && LEGACY_ROLES.includes(role.toUpperCase())) return legacy;
  return legacy;
};
var can = (state, permission) => {
  if (!state) return true;
  if (state.mode === "legacy-all") return true;
  if (!permission) return true;
  return state.keys.includes(permission);
};
var canAll = (state, permissions) => (permissions || []).every((key) => can(state, key));
var visibleNavSections = (sections, state) => (sections || []).map((section) => ({
  ...section,
  items: (section?.items || []).filter((item) => can(state, item?.permission))
})).filter((section) => section.items.length > 0);
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  PERMISSION_ACTS,
  PERMISSION_DEFS,
  SYSTEM_ROLES,
  actFor,
  can,
  canAll,
  deniedCopy,
  derivePermissions,
  isKnownPermission,
  isSystemRole,
  permissionDef,
  permissionDomains,
  permissionsInDomain,
  sensitivityLabels,
  stateForRole,
  systemRole,
  visibleNavSections
});
