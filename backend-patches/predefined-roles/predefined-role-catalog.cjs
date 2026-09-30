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

// backend-patches/predefined-roles/catalog.ts
var catalog_exports = {};
__export(catalog_exports, {
  DEFAULT_KEYS: () => DEFAULT_KEYS,
  defaults: () => defaults,
  keyForRole: () => keyForRole,
  permissionFor: () => permissionFor,
  planTree: () => planTree,
  roleId: () => roleId
});
module.exports = __toCommonJS(catalog_exports);
var import_node_crypto = require("node:crypto");

// src/lib/role-permission-defaults.ts
var TIERS = [
  {
    tier: "company_admin",
    label: "Company Admin",
    scope: "company",
    description: "The whole company, money included. Buys numbers, changes the plan, pays the bill, adds locations, and can do everything below.",
    boundary: "Nothing is held back. Give this to as few people as the company can manage with.",
    aliases: ["admin", "administrator", "owner", "company admin", "super admin"]
  },
  {
    tier: "location_admin",
    label: "Location Admin",
    scope: "location",
    description: "Runs one or more locations day to day: adds and removes people, sets up call handling, hands out numbers, connects other software, reads the reports.",
    boundary: "No spending and no changing the shape of the account \u2014 no buying numbers, no plan changes, no billing, no new locations.",
    aliases: ["sub admin", "subadmin", "location admin", "site admin", "branch admin"]
  },
  {
    tier: "department_admin",
    label: "Department Admin",
    scope: "department",
    description: "Runs one or more departments: their call handling, their opening hours, who is in them, and watching them work. Reads their reports and hears their recordings.",
    boundary: "Cannot create, delete or edit a person, cannot buy anything, and cannot connect other software.",
    aliases: [
      "manager",
      "department admin",
      "department manager",
      "group admin",
      "team manager",
      "team lead"
    ]
  },
  {
    tier: "supervisor",
    label: "Supervisor",
    scope: "department",
    description: "Watches and helps the people in their groups: sees their duty and reports, can change their duty when the company allows it. Configures nothing.",
    boundary: "Changes no settings at all. No call handling, no hours, no adding people. Watching, not configuring.",
    aliases: ["supervisor", "group supervisor", "floor supervisor", "team supervisor"]
  },
  {
    tier: "agent",
    label: "Agent",
    scope: "self",
    /* Two sentences, not four clauses and a list. The dialler, campaigns,
       messaging and the shared inbox are what "a department's tools" means, and
       naming all four under every Role dropdown on a form of ten people is more
       words than the choice needs. */
    description: "Takes and makes calls with a department\u2019s tools.",
    boundary: "Sees only their own calls. No supervision, recordings or settings.",
    aliases: ["agent", "contact centre agent", "contact center agent", "operator"]
  },
  {
    tier: "user",
    label: "User",
    scope: "self",
    description: "Somebody with a phone: calls, messages, chat, contacts, video, voicemail, and their own settings.",
    boundary: "Their own line and their own data. Nothing about anybody else, and nothing administrative.",
    aliases: ["user", "member", "employee", "standard user", "everyday user"]
  }
];
var TIER_BY_KEY = new Map(TIERS.map((info) => [info.tier, info]));
var ALL = [
  "company_admin",
  "location_admin",
  "department_admin",
  "supervisor",
  "agent",
  "user"
];
var ADMINS = ["company_admin", "location_admin"];
var WATCHERS = [
  "company_admin",
  "location_admin",
  "department_admin",
  "supervisor"
];
var CONFIGURERS = ["company_admin", "location_admin", "department_admin"];
var WORKERS = [
  "company_admin",
  "location_admin",
  "department_admin",
  "supervisor",
  "agent"
];
var low = (path) => path.map((part) => String(part).toLowerCase());
var module_ = (path) => low(path)[0] || "";
var leaf = (path) => low(path)[path.length - 1] || "";
var has = (path, ...names) => {
  const parts = low(path);
  return names.some((name) => parts.includes(name.toLowerCase()));
};
var WRITE_VERBS = ["add", "edit", "update", "delete", "remove", "create", "assign", "release"];
var isWrite = (path) => WRITE_VERBS.includes(leaf(path));
var RULES = [
  /* --- Question 1: does it cost money, or reshape the account? ----------- */
  {
    id: "money",
    area: "billing",
    principle: "money",
    title: "Spending and the plan",
    why: "Billing, plan changes and call rates. Anybody who can change these can change what the company pays, so it stays with the account holder.",
    tiers: ["company_admin"],
    match: (path) => ["billing", "calling_rates", "payment", "plan"].includes(module_(path))
  },
  {
    id: "buy_numbers",
    area: "numbers",
    principle: "money",
    title: "Buying and giving up numbers",
    why: "Every number bought is on the next bill, and a number given up cannot always be got back. Same reason as the bill itself.",
    tiers: ["company_admin"],
    match: (path) => module_(path) === "virtual_numbers" && has(path, "buy", "release", "port")
  },
  {
    id: "offices",
    area: "people",
    principle: "money",
    title: "Locations",
    why: "Adding or changing a location changes the shape of the account and usually the contract. It sits with the account holder.",
    tiers: ["company_admin"],
    match: (path) => module_(path) === "account_setting" && has(path, "site")
  },
  /* --- Question 2: does it change the person, or their place in a team? -- */
  {
    id: "people_manage",
    area: "people",
    principle: "identity",
    title: "Creating and removing people",
    why: "Creating somebody, removing them or changing their details changes who they are, not what one department does. It belongs with whoever owns the staff list.",
    tiers: ADMINS,
    match: (path) => module_(path) === "account_setting" && has(path, "user") && isWrite(path)
  },
  {
    id: "people_view",
    area: "people",
    principle: "identity",
    title: "Seeing the list of people",
    why: "A department admin or supervisor has to be able to find their own people. Looking at the staff list changes nothing.",
    tiers: WATCHERS,
    match: (path) => module_(path) === "account_setting" && has(path, "user")
  },
  {
    id: "account_rest",
    area: "people",
    principle: "money",
    title: "Company settings",
    why: "Everything else on the company record is a company-wide decision, so it stays with the account holder.",
    tiers: ["company_admin"],
    match: (path) => module_(path) === "account_setting"
  },
  {
    id: "numbers_assign",
    area: "numbers",
    principle: "identity",
    title: "Giving out numbers and forwarding",
    why: "Deciding whose phone a number rings is part of running a location. It costs nothing, so it does not need the account holder.",
    tiers: ADMINS,
    match: (path) => module_(path) === "virtual_numbers" && (isWrite(path) || has(
      path,
      "assign_number",
      "set_forwarding",
      "update_forwarding",
      "remove_forwarding"
    ))
  },
  {
    id: "numbers_view",
    area: "numbers",
    principle: "the_job",
    title: "Seeing the company\u2019s numbers",
    why: "Somebody setting up a queue needs to know which numbers exist. Looking at the list buys nothing.",
    tiers: CONFIGURERS,
    match: (path) => module_(path) === "virtual_numbers"
  },
  /* --- Question 3: configuration, or supervision? ------------------------ */
  {
    id: "supervision",
    area: "supervision",
    principle: "supervision",
    title: "Watching calls as they happen",
    why: "Listening in, whispering, taking a call over and seeing who is busy last one shift. This is the job of whoever is standing with the department, so it goes further down than any setting does.",
    tiers: WATCHERS,
    match: (path) => ["monitoring", "monitoring_features"].includes(module_(path))
  },
  {
    id: "phone_config",
    area: "call_handling",
    principle: "supervision",
    title: "Call handling, menus, queues and hours",
    why: "These last until somebody changes them back and affect every caller. Changing them is a department admin\u2019s job; a supervisor watches the department without reshaping it.",
    tiers: CONFIGURERS,
    match: (path) => module_(path) === "phone_system_action" && isWrite(path)
  },
  {
    id: "phone_view",
    area: "call_handling",
    principle: "the_job",
    title: "Seeing how calls are handled",
    why: "An agent should be able to see which queue they are in and when it is open, without being able to change it.",
    tiers: WORKERS,
    match: (path) => module_(path) === "phone_system_action"
  },
  {
    id: "integrations",
    area: "call_handling",
    principle: "money",
    title: "Connecting other software",
    why: "A connection sends the company\u2019s call data to somebody else\u2019s system. That is an account-wide decision even though it costs nothing here.",
    tiers: ADMINS,
    match: (path) => ["integration", "integrations"].includes(module_(path))
  },
  {
    id: "ai_setup",
    area: "call_handling",
    principle: "money",
    title: "Setting up the AI assistants",
    why: "An assistant answers the company\u2019s calls in the company\u2019s words, and reads whatever it is trained on. Setting one up is an account-wide decision.",
    tiers: ADMINS,
    match: (path) => module_(path) === "ai" && (has(path, "action") || isWrite(path))
  },
  {
    id: "ai_use",
    area: "call_handling",
    principle: "the_job",
    title: "Using the AI assistants",
    why: "Help on your own call is part of doing the job, so everybody gets it if the plan includes it.",
    tiers: ALL,
    match: (path) => module_(path) === "ai"
  },
  /* --- Question 4: whose data is it? ------------------------------------- */
  {
    id: "recordings",
    area: "reporting",
    principle: "own_data",
    title: "Other people\u2019s recordings and transcripts",
    why: "A recording is a conversation somebody else had. Hearing it is granted on purpose, to the few people whose job needs it, and never handed out with the phone.",
    tiers: WATCHERS,
    match: (path) => module_(path) === "advance_call_management" || has(path, "recording", "transcription", "call_recording_listen")
  },
  {
    id: "reports_all",
    area: "reporting",
    principle: "own_data",
    title: "Reports on the whole company",
    why: "Everybody\u2019s calls and messages in one place. That is a company-wide view and belongs with the people who run the company.",
    tiers: ADMINS,
    match: (path) => module_(path) === "reports" && leaf(path) === "all"
  },
  {
    id: "reports_team",
    area: "reporting",
    principle: "own_data",
    title: "Reports on a department",
    why: "A department admin and a supervisor need their own department\u2019s figures to do the job. They do not need the sales department\u2019s.",
    tiers: WATCHERS,
    match: (path) => module_(path) === "reports" && leaf(path) === "team"
  },
  {
    id: "reports_own",
    area: "reporting",
    principle: "the_job",
    title: "Your own reports",
    why: "Seeing how your own day went is not a privilege, and withholding it is the fastest way to be asked for it.",
    tiers: ALL,
    match: (path) => module_(path) === "reports"
  },
  /* --- Question 5: is it just doing the job? ----------------------------- */
  {
    id: "campaign_config",
    area: "call_handling",
    principle: "supervision",
    title: "Setting up campaigns and diallers",
    why: "A campaign decides who the company rings and how often. Building one is a department admin\u2019s job; working one is an agent\u2019s.",
    tiers: CONFIGURERS,
    match: (path) => ["campaign", "auto_dialer"].includes(module_(path)) && isWrite(path)
  },
  {
    id: "campaign_work",
    area: "call_handling",
    principle: "the_job",
    title: "Working a campaign",
    why: "The dialler is the tool of the job for an agent, so they get it without asking.",
    tiers: WORKERS,
    match: (path) => ["campaign", "auto_dialer"].includes(module_(path))
  },
  {
    id: "shared_inbox",
    area: "call_handling",
    principle: "the_job",
    title: "The shared inbox",
    why: "Answering the company\u2019s social and messaging channels is the job of the department that answers them.",
    tiers: WORKERS,
    match: (path) => module_(path) === "omni_channel"
  },
  {
    id: "the_job",
    area: "call_handling",
    principle: "the_job",
    title: "The phone, and the tools that go with it",
    why: "Calling, messaging, chat, contacts, video, voicemail and your own settings. Nobody needs permission for the thing they were hired to do.",
    tiers: ALL,
    match: (path) => [
      "chat",
      "contact",
      "contacts",
      "messages",
      "video",
      "settings",
      "phone_system",
      "phone_system_services",
      "voicemail",
      "meeting",
      "meetings"
    ].includes(module_(path))
  },
  /* --- The agent's workday (lib/workday-permissions.ts holds the keys) ---
     The same three questions again, over the `agent_workday` group: doing
     the job (own duty), supervision (other people's duty, their reports),
     configuration (reasons, allowances, timers, the lock, scheduling). The
     stored tree keys are the sentences' ids with underscores, and the
     server reads them by exactly these names. */
  {
    id: "workday_own",
    area: "workday",
    principle: "the_job",
    title: "Their own shift and breaks",
    why: "Starting and ending the shift and taking a break are the day itself. Everybody who works a queue gets them, unless the company lock says the supervisor sets them.",
    tiers: WORKERS,
    match: (path) => module_(path) === "agent_workday" && leaf(path) === "duty_own"
  },
  {
    id: "workday_supervise",
    area: "workday",
    principle: "supervision",
    title: "Other people\u2019s duty, and the agent reports",
    why: "Ending somebody\u2019s shift, putting them on a break, reading and exporting how their day went. This is done by the person standing with the team, so it reaches the supervisor.",
    tiers: WATCHERS,
    match: (path) => module_(path) === "agent_workday" && ["duty_others", "reports_agents_view", "reports_agents_export"].includes(leaf(path))
  },
  {
    id: "workday_configure",
    area: "workday",
    principle: "supervision",
    title: "Break reasons, allowances, campaign timers, the lock and scheduled reports",
    why: "Each of these lasts until somebody changes it back and applies to every agent. They stay with the account holder.",
    tiers: ["company_admin"],
    match: (path) => module_(path) === "agent_workday"
  }
];
var isPlainObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
var buildDefaultPermission = (companyFeatures, tier) => {
  const source = isPlainObject(companyFeatures) ? companyFeatures : {};
  const usedRules = /* @__PURE__ */ new Set();
  const blockedRules = /* @__PURE__ */ new Set();
  const undecided = [];
  let total = 0;
  let granted = 0;
  const walk = (node, path) => {
    const out = {};
    Object.keys(node).forEach((key) => {
      const value = node[key];
      const here = [...path, key];
      if (isPlainObject(value)) {
        out[key] = walk(value, here);
        return;
      }
      if (typeof value !== "boolean") {
        out[key] = value;
        return;
      }
      if (key === "IS_SHOW") {
        out[key] = false;
        return;
      }
      total += 1;
      if (value !== true) {
        out[key] = false;
        return;
      }
      const rule = RULES.find((candidate) => candidate.match(here));
      if (!rule) {
        out[key] = false;
        undecided.push(here.join("."));
        return;
      }
      if (rule.tiers.includes(tier)) {
        out[key] = true;
        granted += 1;
        usedRules.add(rule.id);
      } else {
        out[key] = false;
        blockedRules.add(rule.id);
      }
    });
    return out;
  };
  const permission = walk(source, []);
  Object.keys(permission).forEach((moduleKey) => {
    const branch = permission[moduleKey];
    if (!isPlainObject(branch) || !("IS_SHOW" in branch)) return;
    const planShows = source?.[moduleKey]?.IS_SHOW !== false;
    branch.IS_SHOW = planShows && hasAnyGrant(branch);
  });
  return {
    permission,
    total,
    granted,
    allowed: RULES.filter((rule) => usedRules.has(rule.id)),
    withheld: RULES.filter((rule) => blockedRules.has(rule.id) && !usedRules.has(rule.id)),
    undecided
  };
};
var hasAnyGrant = (node) => {
  if (!isPlainObject(node)) return node === true;
  return Object.keys(node).some((key) => {
    if (key === "IS_SHOW") return false;
    const value = node[key];
    return isPlainObject(value) ? hasAnyGrant(value) : value === true;
  });
};

// src/pages/admin-settings/roles/add-new-role/role-presets.ts
var FEATURE_KEYS = {
  people: "account_setting",
  phoneSystem: "phone_system_action",
  numbers: "virtual_numbers",
  reports: "reports",
  monitoring: "monitoring",
  ai: "ai",
  chat: "chat",
  video: "video",
  contact: "contact",
  campaign: "campaign",
  billing: "billing",
  integration: "integration",
  settings: "settings",
  omniChannel: "omni_channel",
  callingRates: "calling_rates"
};
var ROLE_PRESETS = [
  {
    id: "full-access",
    name: "Full access",
    description: "Every feature the company has. A copy you own. The built-in Account owner role stays as it is.",
    features: null,
    parent: "MANAGER"
  },
  {
    id: "people-admin",
    name: "People admin",
    description: "Adds and removes people, and looks after numbers. No billing.",
    features: [FEATURE_KEYS.people, FEATURE_KEYS.numbers, FEATURE_KEYS.settings],
    parent: "SUB-ADMIN"
  },
  {
    /* "Account admin" and "Call reviewer" used to sit here as two presets with
       the same two features. One job, one preset. */
    id: "reports-and-monitoring",
    name: "Reports and monitoring",
    description: "Watches live calls, listens to recordings and reads reports. Changes no settings.",
    features: [FEATURE_KEYS.reports, FEATURE_KEYS.monitoring],
    parent: "MANAGER"
  },
  {
    id: "call-flow-builder",
    name: "Call flow builder",
    description: "Builds menus, AI agents and knowledge. Does not manage people.",
    features: [FEATURE_KEYS.ai, FEATURE_KEYS.phoneSystem],
    parent: "MANAGER"
  },
  {
    /* The role most companies create first and the one this list lacked: the
       person hired to take and make calls. Not named "Agent" because the
       server reserves the four built-in names, and a second "Agent" beside the
       built-in one would be two rows nobody could tell apart. "Contact centre
       agent" is what the job is called, and lib/role-permission-defaults.ts
       recognises the phrase, so Default permissions and the invite form read
       this role as an agent too. */
    id: "agent",
    name: "Contact centre agent",
    description: "Takes and makes calls, works campaigns, and answers chat and the shared inbox. Sees only their own calls. Changes no settings.",
    features: [],
    tier: "agent",
    parent: "AGENT"
  },
  {
    /* Not named "Supervisor" for the same reason the agent preset is not
           named "Agent": the built-in row already has that name. "Group
           supervisor" says what the reach is - the groups they belong to - and
           lib/role-permission-defaults.ts recognises the phrase as the supervisor
           tier. The SUPERVISOR parent is what gives the holder that reach on the
           server and puts their duty control behind Company › Duty policy.
    
           No plan has a SUPERVISOR row. The platform ships four built-in roles -
           ADMIN, MANAGER, SUB-ADMIN, AGENT - so this preset resolved to no parent
           at all and every attempt to save it was refused with "this company has
           no built-in role to base a new one on". One of the six ready-made roles
           could not be created. It now falls back to MANAGER (see
           PARENT_FALLBACK), which is the group-level reach a group supervisor is
           meant to have; what they can see still comes from the supervisor tier
           in lib/role-permission-defaults.ts, which is unchanged. */
    id: "supervisor",
    name: "Group supervisor",
    description: "Watches and helps the people in their groups. Sees their duty and reports, changes their duty when the company allows it. Configures nothing.",
    features: [],
    tier: "supervisor",
    parent: "SUPERVISOR"
  }
];
var buildPresetPermission = (preset, companyPlanFeatures) => {
  if (!companyPlanFeatures || typeof companyPlanFeatures !== "object") return {};
  if (preset.tier) return buildDefaultPermission(companyPlanFeatures, preset.tier).permission;
  const enableEverything = (node) => {
    if (typeof node === "boolean") return true;
    if (!node || typeof node !== "object" || Array.isArray(node)) return node;
    return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, enableEverything(v)]));
  };
  if (preset.features === null) return enableEverything(companyPlanFeatures);
  const disableEverything = (node) => {
    if (typeof node === "boolean") return false;
    if (!node || typeof node !== "object" || Array.isArray(node)) return node;
    return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, disableEverything(v)]));
  };
  const wanted = new Set(preset.features);
  return Object.fromEntries(
    Object.entries(companyPlanFeatures).map(([featureKey, featureValue]) => [
      featureKey,
      wanted.has(featureKey) ? enableEverything(featureValue) : disableEverything(featureValue)
    ])
  );
};

// backend-patches/predefined-roles/catalog.ts
var DEFAULT_KEYS = ["full-access", "people-admin", "reports-and-monitoring", "call-flow-builder", "agent"];
var defaults = DEFAULT_KEYS.map((key) => {
  const preset = ROLE_PRESETS.find((row) => row.id === key);
  if (!preset || preset.parent === "ADMIN") throw new Error("Invalid predefined role catalogue");
  return preset;
});
var roleId = (company, key) => {
  const bytes = (0, import_node_crypto.createHash)("sha256").update("unified:predefined-roles:v1:" + company + ":" + key).digest().subarray(0, 16);
  bytes[6] = bytes[6] & 15 | 80;
  bytes[8] = bytes[8] & 63 | 128;
  const hex = bytes.toString("hex");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
};
var keyForRole = (company, uuid) => company && uuid ? DEFAULT_KEYS.find((key) => roleId(company, key) === uuid) || null : null;
function planTree(input) {
  let node = input;
  for (let n = 0; n < 8; n++) {
    if (typeof node === "string") {
      try {
        node = JSON.parse(node);
      } catch {
        return null;
      }
    } else if (node && typeof node === "object" && !Array.isArray(node) && "plan_features" in node) node = node.plan_features;
    else if (node && typeof node === "object" && !Array.isArray(node) && "permission" in node) node = node.permission;
    else break;
  }
  if (!node || typeof node !== "object" || Array.isArray(node)) return null;
  const walk = (value) => {
    if (value && typeof value === "object" && !Array.isArray(value))
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v)]));
    return value === true || value === 1 || value === "1" || value === "true";
  };
  return walk(node);
}
function permissionFor(key, ceiling) {
  const preset = defaults.find((row) => row.id === key);
  if (!preset) throw new Error("Unknown predefined role");
  const workdayKeys = [
    "duty_own",
    "duty_others",
    "breaks_reasons_manage",
    "breaks_limits_manage",
    "campaign_timers_manage",
    "reports_agents_view",
    "reports_agents_export",
    "reports_agents_schedule",
    "duty_lock"
  ];
  const plan = { ...ceiling, agent_workday: { IS_SHOW: true, action: Object.fromEntries(workdayKeys.map((k) => [k, true])) } };
  const desired = buildPresetPermission(preset, plan);
  const clamp = (wanted, allowed) => {
    if (allowed && typeof allowed === "object" && !Array.isArray(allowed))
      return Object.fromEntries(Object.entries(allowed).map(([k, v]) => [k, clamp(wanted?.[k], v)]));
    return allowed === true && wanted === true;
  };
  return { plan_features: clamp(desired, plan) };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  DEFAULT_KEYS,
  defaults,
  keyForRole,
  permissionFor,
  planTree,
  roleId
});
