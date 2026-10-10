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

// src/lib/supervision-recording-policy.ts
var supervision_recording_policy_exports = {};
__export(supervision_recording_policy_exports, {
  BARGE_ANNOUNCE_OPTIONS: () => BARGE_ANNOUNCE_OPTIONS,
  EXTERNAL_TRANSFER_SCOPE_OPTIONS: () => EXTERNAL_TRANSFER_SCOPE_OPTIONS,
  EXTERNAL_TRANSFER_SCOPE_ROUTER_SPEC: () => EXTERNAL_TRANSFER_SCOPE_ROUTER_SPEC,
  FIELD_DEFAULTS: () => FIELD_DEFAULTS,
  FIELD_ENFORCEMENT: () => FIELD_ENFORCEMENT,
  RECORDING_DIRECTION_OPTIONS: () => RECORDING_DIRECTION_OPTIONS,
  RECORDING_ON_CONFERENCE_OPTIONS: () => RECORDING_ON_CONFERENCE_OPTIONS,
  SUPERVISION_FIELD_KEYS: () => SUPERVISION_FIELD_KEYS,
  SUPERVISION_VISIBLE_FIELD_KEYS: () => SUPERVISION_VISIBLE_FIELD_KEYS,
  enforcementNote: () => enforcementNote,
  isEnforced: () => isEnforced,
  readSupervisionValue: () => readSupervisionValue,
  resolveSupervisionField: () => resolveSupervisionField,
  supervisionFieldRenderMode: () => supervisionFieldRenderMode,
  supervisionFieldSaveGate: () => supervisionFieldSaveGate,
  supervisionSaveGateForFields: () => supervisionSaveGateForFields,
  writeSupervisionField: () => writeSupervisionField
});
module.exports = __toCommonJS(supervision_recording_policy_exports);

// src/lib/company-policy-fields.ts
var POLICY_FIELDS = {
  voicemail: "voicemail_pin.override",
  recording: "recording.override",
  transcription: "transcription.override",
  ai_call_monitoring: "ai_call_monitoring.override",
  display_number: "display_number.override",
  business_hours: "operational_hours.override",
  regional: "operational_hours.regional.override",
  role: "role.override",
  /* CA-B6, 24 Sep. Five new rows, same engine, same default/lock shape as the
     eight above. None is in the deployed server registry and none is acted on
     by anything yet - see ENFORCEMENT in company-supervision-policy.ts, which
     is the honesty gate a screen must ask before it lets one of these look
     like a working control. */
  barge_announce: "barge_announce.override",
  recording_direction: "recording_direction.override",
  recording_pause_allowed: "recording_pause_allowed.override",
  recording_on_conference: "recording_on_conference.override",
  external_transfer_scope: "external_transfer_scope.override"
};

// src/lib/company-rule-flags.ts
var LEGACY_FLAG_KEY = "override";
var APPLY_KEY = "apply";
var LOCKED_KEY = "locked";
var readPath = (source, path) => path.split(".").reduce((value, key) => value == null ? value : value[key], source);
var stripLegacyFlag = (path) => path.endsWith(`.${LEGACY_FLAG_KEY}`) ? path.slice(0, -(LEGACY_FLAG_KEY.length + 1)) : path;
var RULE_NODE_PATHS = Object.fromEntries(
  Object.entries(POLICY_FIELDS).map(([field, path]) => [field, stripLegacyFlag(path)])
);
var RULE_FIELDS = Object.keys(POLICY_FIELDS);
var ruleNodePath = (field) => Object.prototype.hasOwnProperty.call(RULE_NODE_PATHS, field) ? RULE_NODE_PATHS[field] : stripLegacyFlag(field);
var legacyFlags = (override) => {
  if (override === true) return { apply: true, locked: false };
  if (override === false) return { apply: false, locked: true };
  return { apply: false, locked: false };
};
var legacyOverrideFor = ({ apply }) => apply;
var readRuleFlags = (settings, field) => {
  if (settings == null) return { apply: false, locked: false, isLegacy: false };
  const nodePath = ruleNodePath(field);
  const node = readPath(settings, nodePath);
  const apply = node?.[APPLY_KEY];
  const locked = node?.[LOCKED_KEY];
  const explicitApply = typeof apply === "boolean" ? apply : null;
  const explicitLocked = typeof locked === "boolean" ? locked : null;
  const fallback = legacyFlags(node?.[LEGACY_FLAG_KEY]);
  return {
    apply: explicitApply ?? fallback.apply,
    locked: explicitLocked ?? fallback.locked,
    /* Only when neither new flag is there — including a node with no flags at all,
       which has never been looked at since the split either. A half-written node —
       one flag present, from an interrupted save or a hand edit — is not legacy; the
       flag that is there is honoured and the missing one comes from `override`. */
    isLegacy: explicitApply === null && explicitLocked === null
  };
};

// src/lib/effective-policy.ts
var OFFICE_POLICY_SECTIONS = [
  "voicemail_pin",
  "recording",
  "transcription",
  "ai_call_monitoring",
  "display_number",
  "operational_hours"
];
var SECTION_FIELD = {
  voicemail_pin: "voicemail",
  recording: "recording",
  transcription: "transcription",
  ai_call_monitoring: "ai_call_monitoring",
  display_number: "display_number",
  operational_hours: "business_hours"
};
var OFFICE_GOVERNED_FIELDS = OFFICE_POLICY_SECTIONS.map((section) => SECTION_FIELD[section]);
var valueAt = (settings, field) => settings == null ? void 0 : readPath(settings, ruleNodePath(field));
var resolveEffectivePolicy = ({
  company,
  office,
  user,
  field,
  officeGoverned: officeGovernedInput
}) => {
  const officeGoverned = officeGovernedInput === void 0 ? OFFICE_GOVERNED_FIELDS.indexOf(field) !== -1 : officeGovernedInput === true;
  const companyFlags = readRuleFlags(company, field);
  const officeFlags = officeGoverned ? readRuleFlags(office, field) : { apply: false, locked: false };
  const companyValue = valueAt(company, field);
  const officeValue = officeGoverned ? valueAt(office, field) : void 0;
  const userValue = valueAt(user, field);
  const companyHasValue = companyValue !== void 0;
  const officeHasValue = officeValue !== void 0;
  const userHasValue = userValue !== void 0;
  let value = void 0;
  let source = "none";
  let lockedBy = null;
  if (companyFlags.apply && companyHasValue) {
    value = companyValue;
    source = "company";
  }
  if (companyFlags.locked) {
    lockedBy = "company";
    if (source === "none" && userHasValue) {
      value = userValue;
      source = "user";
    }
  } else {
    if (officeFlags.apply && officeHasValue) {
      value = officeValue;
      source = "office";
    }
    if (officeFlags.locked) {
      lockedBy = "office";
      if (source === "none" && userHasValue) {
        value = userValue;
        source = "user";
      }
    } else if (userHasValue) {
      value = userValue;
      source = "user";
    }
  }
  return {
    value: value === void 0 ? null : value,
    source,
    lockedBy,
    editable: lockedBy === null,
    company: {
      apply: companyFlags.apply,
      locked: companyFlags.locked,
      hasValue: companyHasValue
    },
    office: {
      apply: officeFlags.apply,
      locked: officeFlags.locked,
      hasValue: officeHasValue
    },
    userHasValue,
    officeGoverned
  };
};

// src/lib/settings-features.ts
var inSettings = (path) => ({
  column: "settings",
  path,
  settingsPath: path,
  compare: "material"
});
var definition = (key, noun, levels, officeSection, personPaths, {
  lockable = true,
  inheritValue = true,
  personOwner = "users.settings",
  homes
} = {}) => ({
  key,
  noun,
  levels,
  lockable,
  owners: {
    company: levels.includes("company") ? "company_settings" : null,
    office: officeSection ? "site_policy_sections" : key === "regional" ? "sites.timezone" : null,
    person: levels.includes("person") ? personOwner : null
  },
  officeSection,
  personPaths,
  inheritValue,
  ...homes ? { homes } : {}
});
var SETTING_FEATURES = {
  voicemail: definition("voicemail", "the voicemail rule", ["company", "office", "person"], "voicemail_pin", [
    inSettings("voicemail_pin"),
    /* The recording, not the PIN. Compared as a SLOT against the company's
       greetings record, the way the switch reads it (greeting_file_for). */
    { column: "greetings", path: "voicemail", settingsPath: null, compare: "slot" }
  ]),
  recording: definition("recording", "call recording", ["company", "office", "person"], "recording", [
    inSettings("recording")
  ]),
  transcription: definition("transcription", "automatic transcription", ["company", "office", "person"], "transcription", [
    inSettings("transcription")
  ]),
  ai_call_monitoring: definition("ai_call_monitoring", "AI call monitoring", ["company", "office", "person"], "ai_call_monitoring", [
    inSettings("ai_call_monitoring")
  ]),
  /* THREE homes, and the audit found the table listing one. My Phone and the
     People drawer both save the Default Caller ID, and that one save writes
     `call_forwarding.outgoing_calls.default_caller_id` AND `users.caller_id`
     (AuthController.js:4080-4095 on 181). Both are leaf comparisons because
     `materialDisplayNumber` reads neither. */
  display_number: definition("display_number", "the number people show", ["company", "office", "person"], "display_number", [
    inSettings("display_number"),
    {
      column: "call_forwarding",
      path: "outgoing_calls.default_caller_id",
      settingsPath: null,
      compare: "leaf"
    },
    { column: "caller_id", path: "", settingsPath: null, compare: "leaf" }
  ]),
  business_hours: definition("business_hours", "opening hours", ["company", "office", "person"], "operational_hours", [
    inSettings("operational_hours"),
    /* The second door, hung at its FULL settings path. `materialBusinessHours`
       reads `node.closed_hour_action`, so a node hung at `operational_hours`
       was read as the hours type and the week schedule instead. */
    {
      column: "call_forwarding",
      path: "incoming_calls.closed_hour_action",
      settingsPath: "operational_hours.closed_hour_action",
      compare: "material"
    }
  ]),
  /* An office schedule belongs to `site_policy_sections`, but the office clock
     belongs to `sites.timezone`, so the registry gives `regional` no office
     section. Transcribed, not decided here. */
  regional: definition("regional", "country and time zone", ["company", "person"], null, [
    inSettings("operational_hours.regional")
  ]),
  /* A company may lock the EDITING of a role and never assign one, which is why
     `inherit_value` is false in the deployed registry too. */
  role: definition("role", "the role", ["company", "person"], null, [inSettings("role")], {
    inheritValue: false,
    personOwner: "authorization"
  }),
  /* NOT IN THE DEPLOYED REGISTRY, AND DELIBERATELY DIFFERENT.
   *
   * §3.1 names this as the feature where the person level carries the value.
   * The switch reads `settings.international_calling` off the PERSON
   * (`international_refusal`), the company's choice is a seed for NEW people
   * only (`seedInternationalCalling` in CompanyPolicyService.js: it is skipped
   * entirely whenever the caller sent a value for this person), and no lock
   * flag for it exists anywhere in the platform. So: one level, not lockable.
   * Declaring it here is what stops a future "company always wins" pass from
   * quietly taking it over. */
  international_calling: definition(
    "international_calling",
    "international dialling",
    ["person"],
    null,
    [inSettings("international_calling")],
    { lockable: false, inheritValue: false }
  ),
  /* ---- C10: the four voicemail settings that cascade ---------------------
   *
   * §6.1 of the specification lists six voicemail settings. Two of them do NOT
   * cascade and so have no row here: the mailbox itself ("no — each has its own,
   * or none") and who else may listen ("per mailbox, no"). Those two live in
   * `voicemail-mailbox.ts`. The other four are cascade features and belong in
   * this table, which is why C10 adds them here rather than building a second
   * resolver of its own.
   *
   * ALL FOUR SHARE ONE OFFICE SECTION. `voicemail_pin` is already one of the six
   * `OFFICE_POLICY_SECTIONS`, here, in `effective-policy.ts`, in
   * `dist/services/policyRegistry.js:73` and in `dialplan_service.py:1781` on 181
   * (read 21 Sep 2026). Putting retention and the PIN policy inside that existing
   * section means no seventh section has to be added to four lists on two hosts.
   *
   * THE PATHS BELOW ARE NORMALISED NAMES, NOT STORAGE PATHS. Each of these four
   * is stored somewhere different at each level — the company PIN minimum lives
   * at `company_policies.voicemail.min_pin_length`, the office one in the
   * `voicemail_pin` policy row, retention at `company_policies.data_retention
   * .voicemails`. `voicemail-cascade.ts` reads each level from where it really
   * is and hands the resolver one common shape. That normaliser is the ONLY
   * place that knows the storage, which is the point. */
  voicemail_pin_policy: definition(
    "voicemail_pin_policy",
    "the voicemail PIN rule",
    /* No person level on purpose: the admin sets the RULE, the person sets the
       PIN. A person holding their own minimum length would be no minimum. */
    ["company", "office"],
    "voicemail_pin",
    [],
    {
      /* TWO HOMES AT THE COMPANY, and the live one is not the obvious one. The
         minimum that is actually enforced today sits under `company_policies`,
         nowhere near the `voicemail_pin` node that holds everything else about
         voicemail. Two readers on 181 go straight to it and neither consults a
         cascade: VoicemailPinPolicy.js:57 and dialplan_service.py:1912. */
      homes: [
        {
          level: "company",
          store: 'company_settings / user_template "Company Default"',
          path: "company_policies.voicemail.min_pin_length",
          writer: "Company \u203A Policies \u203A Voicemail policy (POST /api/tenant/user/company-settings/save)"
        },
        {
          level: "company",
          store: 'company_settings / user_template "Company Default"',
          path: "voicemail_pin.pin_policy",
          writer: "Company \u203A Ringing & voicemail (C10; not deployed)"
        },
        {
          level: "office",
          store: "site_policy_sections",
          path: "section 'voicemail_pin' \u2192 pin_policy",
          writer: "Office policy (POST /api/site/policy/save; C10 fields not deployed)"
        }
      ]
    }
  ),
  voicemail_to_email: definition(
    "voicemail_to_email",
    "emailing a copy of a voicemail",
    ["company", "office", "person"],
    "voicemail_pin",
    [inSettings("voicemail_notify")],
    {
      /* `voicemail_notify` is a key of its own rather than a field inside
         `voicemail_pin`, and deliberately so: that block is copied wholesale
         onto a person when an admin sets them up, and forty people provisioned
         from one record would all mail their voicemail to one inbox. The
         comment in company-voicemail.tsx is where that decision is written. */
      homes: [
        {
          level: "company",
          store: 'company_settings / user_template "Company Default"',
          path: "voicemail_notify",
          writer: "Company \u203A Ringing & voicemail (POST /api/tenant/user/company-settings/save)"
        },
        {
          level: "office",
          store: "site_policy_sections",
          path: "section 'voicemail_pin' \u2192 voicemail_notify",
          writer: "Office policy (POST /api/site/policy/save; C10 field not deployed)"
        },
        {
          level: "person",
          store: "users.settings",
          path: "voicemail_notify",
          writer: "POST /api/user/update/:uuid and POST /api/update-user-setting"
        }
      ]
    }
  ),
  voicemail_to_text: definition(
    "voicemail_to_text",
    "the written copy of a voicemail",
    ["company", "office", "person"],
    "voicemail_pin",
    [inSettings("voicemail_pin.voicemail_to_text")],
    {
      /* FOUR WRITERS, not three. Besides the two save endpoints and the office
         policy, `newUserSeeds.js` writes this onto a NEW person from the
         company block at creation time, and `voicemail_to_text_chosen` beside
         it is what tells the sender a stored 'NO' was a choice rather than a
         seed. A cascade that ignores the seeding writer reads every new
         person as having opted out. */
      homes: [
        {
          level: "company",
          store: 'user_template "Company Default"',
          path: "voicemail_pin.voicemail_to_text",
          writer: "Company \u203A Ringing & voicemail (POST /api/tenant/user/company-settings/save)"
        },
        {
          level: "office",
          store: "site_policy_sections",
          path: "section 'voicemail_pin' \u2192 voicemail_to_text",
          writer: "Office policy (POST /api/site/policy/save) \u2014 LIVE key, validated at policyRegistry.js:134"
        },
        {
          level: "person",
          store: "users.settings",
          path: "voicemail_pin.voicemail_to_text",
          writer: "the shared voicemail dialog, via POST /api/user/update/:uuid and POST /api/update-user-setting"
        },
        {
          level: "person",
          store: "users.settings",
          path: "voicemail_pin.voicemail_to_text_chosen",
          writer: "the same dialog \u2014 the flag that distinguishes a choice from a seed"
        },
        {
          level: "person",
          store: "users.settings",
          path: "voicemail_pin.voicemail_to_text",
          writer: "newUserSeeds.js, at person creation, from the company block"
        }
      ]
    }
  ),
  /* Retention is the one with a fourth level — a department or contact centre
     sits between the office and the person. The deployed three-tier resolvers
     cannot carry it, so `resolveVoicemailRetention` interposes that one level
     around this row rather than a fourth copy of the cascade being written. */
  voicemail_retention: definition(
    "voicemail_retention",
    "how long a voicemail is kept",
    ["company", "office", "person"],
    "voicemail_pin",
    [inSettings("voicemail_pin.retention")],
    {
      /* THE LIVE HOME IS UNDER `company_policies`, and it is the only one
         anything reads today: RetentionSweepService.js:90 and :116 on 181. The
         four levels below it are C10's and none of them is deployed. The
         GROUP level has no row in this table at all, because the table has
         three levels and a department is a fourth — `voicemail-retention.ts`
         interposes it and says so. Its home is listed here anyway, because the
         point of this field is that no home goes unlisted. */
      homes: [
        {
          level: "company",
          store: "company_settings section company_policies",
          path: "company_policies.data_retention.voicemails",
          writer: "Company \u203A Policies \u203A Data retention (POST /api/tenant/user/company-settings/save) \u2014 the LIVE key the nightly sweep reads"
        },
        {
          level: "company",
          store: 'company_settings / user_template "Company Default"',
          path: "voicemail_pin.retention",
          writer: "Company \u203A Ringing & voicemail (C10; not deployed)"
        },
        {
          level: "office",
          store: "site_policy_sections",
          path: "section 'voicemail_pin' \u2192 retention",
          writer: "Office policy (POST /api/site/policy/save; C10 field not deployed)"
        },
        {
          level: "person",
          store: "users.settings",
          path: "voicemail_pin.retention",
          writer: "POST /api/user/update/:uuid and POST /api/update-user-setting"
        },
        {
          /* Not a level this table has. Recorded so it is not a home nobody
             listed; `resolveVoicemailRetention` is what reads it. */
          level: "office",
          store: "ring_groups (tenant DB) \u2014 the DEPARTMENT level, between office and person",
          path: "settings.voicemail.retention",
          writer: "the department editor (POST /api/tenant/department/upsert/:uuid?)"
        }
      ]
    }
  ),
  /* ---- CA-B6: supervisor barge, recording refinements and transfer scope --
   *
   * Five rows, 24 Sep 2026. NOT in the deployed registry (REGISTRY_VERSION 4
   * knows nothing of them) and NOT READ BY ANYTHING today - unlike the C10 rows
   * above, which the switch or default-api already resolve for other reasons,
   * these five have no live consumer at all yet. See company-supervision-
   * policy.ts's ENFORCEMENT table: a screen must not present one as a working
   * control until its own row there says 'live'.
   *
   * `effective_recording_policy()` and its siblings on 181 read a company/office/
   * person rule by SECTION NAME through `effective_policy_node(db_name,
   * company_uuid, site_uuid, section, user_node)` - the same generic function for
   * "recording", "display_number" and "operational_hours" alike
   * (dialplan_service.py:1988, read 23 Sep 2026). So a top-level settings key
   * named for the field, exactly like the eight above, is what a future reader
   * would ask for; nothing new has to be invented on the switch side to make
   * these readable, only a caller that asks.
   *
   * No office level is declared for any of them: `OFFICE_POLICY_SECTIONS` is the
   * deployed list of `site_policy_sections` rows a server will accept, and none
   * of these five has a row there. Declaring `office` in `levels` before that
   * exists would let this table promise an office admin a control the server
   * has nowhere to save. Person is left out for the same reason as
   * `voicemail_pin_policy`: these are policy DECISIONS about a call, not a
   * personal preference, and nothing on this platform lets a person override
   * them. */
  barge_announce: definition(
    "barge_announce",
    "whether a supervisor barge announces itself to the call",
    ["company"],
    null,
    [],
    {
      homes: [
        {
          level: "company",
          store: 'company_settings / user_template "Company Default"',
          path: "barge_announce.value",
          writer: "Company \u203A Call supervision policy (CA-B6; enforcement: none)"
        }
      ]
    }
  ),
  recording_direction: definition(
    "recording_direction",
    "which direction of a call the company records",
    ["company"],
    null,
    [],
    {
      homes: [
        {
          level: "company",
          store: 'company_settings / user_template "Company Default"',
          path: "recording_direction.value",
          writer: "Company \u203A Call supervision policy (CA-B6; enforcement: none)"
        }
      ]
    }
  ),
  /* Registry-only: no on-call pause control exists on this platform yet, so
     nothing renders this even as a disabled row. See supervisionFieldRenderMode
     in company-supervision-policy.ts. */
  recording_pause_allowed: definition(
    "recording_pause_allowed",
    "whether a person may pause their own recording",
    ["company"],
    null,
    [],
    {
      homes: [
        {
          level: "company",
          store: 'company_settings / user_template "Company Default"',
          path: "recording_pause_allowed.value",
          writer: "Company \u203A Call supervision policy (CA-B6; registry-only, not rendered)"
        }
      ]
    }
  ),
  recording_on_conference: definition(
    "recording_on_conference",
    "what happens to a recording when a conference changes",
    ["company"],
    null,
    [],
    {
      homes: [
        {
          level: "company",
          store: 'company_settings / user_template "Company Default"',
          path: "recording_on_conference.value",
          writer: "Company \u203A Call supervision policy (CA-B6; enforcement: none)"
        }
      ]
    }
  ),
  /* Single-level on purpose: this field does not cascade a VALUE, it chooses
     which existing rule (transfers.allow_external, company-wide today) governs
     external transfers - company-wide, or resolved per office. Not lockable,
     the same reasoning as `international_calling`: one level has nothing to be
     locked against. */
  external_transfer_scope: definition(
    "external_transfer_scope",
    "whether external-transfer permission is decided company-wide or per office",
    ["company"],
    null,
    [],
    {
      lockable: false,
      homes: [
        {
          level: "company",
          store: 'company_settings / user_template "Company Default"',
          path: "external_transfer_scope.value",
          writer: "Company \u203A Call supervision policy (CA-B6; enforcement: none)"
        }
      ]
    }
  )
};
var FEATURE_KEYS = Object.keys(SETTING_FEATURES);
var featureFor = (key) => Object.prototype.hasOwnProperty.call(SETTING_FEATURES, key) ? SETTING_FEATURES[key] : null;
var isLockable = (key) => featureFor(key)?.lockable === true;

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

// src/lib/settings-resolver.ts
var NO_AUTHOR = { name: null, when: null };
var asSource = (source) => source === "user" ? "person" : source === "none" ? "default" : source;
var RULE_FLAG_KEYS = ["apply", "locked", "override"];
var isPlainObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);
var stripRuleFlags = (value) => {
  if (Array.isArray(value)) return value.map(stripRuleFlags);
  if (!isPlainObject(value)) return value;
  const out = {};
  Object.keys(value).forEach((key) => {
    if (RULE_FLAG_KEYS.includes(key)) return;
    out[key] = stripRuleFlags(value[key]);
  });
  return out;
};
var resolveSetting = ({
  key,
  company = null,
  office = null,
  person = null,
  companyLockAuthor = null,
  officeLockAuthor = null,
  enabled = true
}) => {
  const feature = featureFor(key);
  const lockable = isLockable(key);
  if (!feature) {
    return {
      key,
      value: null,
      source: "default",
      locked: false,
      lockedAt: null,
      lockedBy: null,
      editable: true,
      freezesOwnValue: false,
      lockable: false
    };
  }
  const mayUse = (level, blob) => feature.levels.includes(level) ? blob : null;
  const settingsPath = ruleNodePath(key);
  const personBlob = mayUse("person", person);
  const personNode = personBlob == null ? void 0 : readPath(personBlob, settingsPath);
  const personHasValue = personNode !== void 0 && personNode !== null;
  const resolved = resolveEffectivePolicy({
    company: mayUse("company", company),
    office: mayUse("office", office),
    /* Correction 1, applied by handing the cascade what it would have been
       handed if the null had never been written. The cascade itself is
       unchanged and still answers exactly as 181 answers. */
    user: personHasValue ? personBlob : null,
    /* The cascade is keyed by the governed-field name, which every feature in
       the deployed registry shares with its table row. A person-only feature
       reaches here with both parent blobs already nulled, so the cascade can
       only answer `person` or `default` for it whatever the key resolves to. */
    field: key,
    /* The table answers for its own rows. For the nine features that are also
       in the deployed registry this is identical to the list the resolver would
       have consulted, and a test pins that; for C10's voicemail rows, which are
       not `PolicyField`s at all, it is the only correct answer. */
    officeGoverned: feature.levels.includes("office")
  });
  const lockedAt = lockable ? resolved.lockedBy : null;
  const locked = lockedAt !== null && enabled;
  let value = resolved.value;
  let source = asSource(resolved.source);
  if (lockedAt !== null && source !== lockedAt && personHasValue) {
    value = personNode;
    source = "person";
  }
  return {
    key,
    value: stripRuleFlags(value),
    source,
    locked,
    lockedAt: locked ? lockedAt : null,
    lockedBy: locked ? (lockedAt === "company" ? companyLockAuthor : officeLockAuthor) ?? NO_AUTHOR : null,
    editable: !locked,
    freezesOwnValue: locked && source === "person" && personHasValue,
    lockable
  };
};

// src/lib/supervision-recording-policy.ts
var SUPERVISION_FIELD_KEYS = [
  "barge_announce",
  "recording_direction",
  "recording_pause_allowed",
  "recording_on_conference",
  "external_transfer_scope"
];
var FIELD_ENFORCEMENT = {
  barge_announce: { status: "none", by: "esl-manager tone, Section 7" },
  recording_direction: { status: "none", by: "the switch recording policy" },
  recording_pause_allowed: {
    status: "none",
    by: "socket-api e32 relay read",
    hidden: true
  },
  recording_on_conference: { status: "none", by: "the switch recording policy" },
  external_transfer_scope: { status: "none", by: "the router's per-office resolution" }
};
var isEnforced = (key, enforcement = FIELD_ENFORCEMENT[key]) => enforcement.status === "live";
var enforcementNote = (key, enforcement = FIELD_ENFORCEMENT[key]) => `Not yet enforced \u2014 will be honoured by ${enforcement.by} when it ships.`;
var supervisionFieldRenderMode = (key, enforcement = FIELD_ENFORCEMENT[key]) => {
  if (enforcement.hidden) return { visible: false, editable: false, note: "" };
  const editable = isEnforced(key, enforcement);
  return { visible: true, editable, note: editable ? "" : enforcementNote(key, enforcement) };
};
var supervisionFieldSaveGate = (key, enforcement = FIELD_ENFORCEMENT[key]) => isEnforced(key, enforcement) ? null : { code: "not-enforced", field: key };
var supervisionSaveGateForFields = (keys) => {
  for (const key of keys) {
    const refusal = supervisionFieldSaveGate(key);
    if (refusal) return refusal;
  }
  return null;
};
var FIELD_DEFAULTS = {
  barge_announce: "announce",
  recording_direction: "both",
  recording_pause_allowed: true,
  recording_on_conference: "continue",
  external_transfer_scope: "company"
};
var BARGE_ANNOUNCE_OPTIONS = [
  { value: "announce", label: "Announce the supervisor to the call (recommended)" },
  { value: "silent", label: "Silent \u2014 no announcement" }
];
var RECORDING_DIRECTION_OPTIONS = [
  { value: "both", label: "Both directions" },
  { value: "inbound", label: "Inbound only" },
  { value: "outbound", label: "Outbound only" }
];
var RECORDING_ON_CONFERENCE_OPTIONS = [
  { value: "continue", label: "Continue recording" },
  { value: "restart", label: "Restart the recording" },
  { value: "stop", label: "Stop the recording" }
];
var EXTERNAL_TRANSFER_SCOPE_OPTIONS = [
  { value: "company", label: "Company-wide (today\u2019s behaviour)" },
  { value: "office", label: "Resolved per office" }
];
var nodeAt = (settings, key) => settings && typeof settings === "object" ? settings[key] : void 0;
var readSupervisionValue = (settings, key) => {
  const node = nodeAt(settings, key);
  return node && typeof node === "object" ? node.value : void 0;
};
var writeSupervisionField = (settings, key, { apply, locked, value }) => {
  const current = nodeAt(settings, key);
  const node = current && typeof current === "object" && !Array.isArray(current) ? { ...current } : {};
  node.apply = apply;
  node.locked = locked;
  node.override = legacyOverrideFor({ apply, locked });
  node.value = value;
  return { ...settings && typeof settings === "object" ? settings : {}, [key]: node };
};
var resolveSupervisionField = (key, inputs = {}) => {
  const resolved = resolveSetting({
    key,
    company: inputs.company ?? null,
    /* No office source is wired anywhere for these five fields yet — see the
       "No office level" note in settings-features.ts. Passed through anyway,
       rather than hard-coded null, so a future office reader needs no change
       here. */
    office: inputs.office ?? null,
    person: null
  });
  const stored = resolved.value && typeof resolved.value === "object" ? resolved.value.value : void 0;
  const effectiveValue = stored === void 0 ? FIELD_DEFAULTS[key] : stored;
  return { key, resolved, effectiveValue, enforcement: FIELD_ENFORCEMENT[key] };
};
var SUPERVISION_VISIBLE_FIELD_KEYS = SUPERVISION_FIELD_KEYS.filter(
  (key) => !FIELD_ENFORCEMENT[key].hidden
);
var EXTERNAL_TRANSFER_SCOPE_ROUTER_SPEC = `external_transfer_allowed(db_name) at dialplan_service.py:4206, called once from build_user_dialplan at :4629, would need a site_uuid parameter and a new "company_calling_permissions" OFFICE_POLICY_SECTIONS row to honour external_transfer_scope='office' \u2014 not built, see the comment above this constant.`;
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  BARGE_ANNOUNCE_OPTIONS,
  EXTERNAL_TRANSFER_SCOPE_OPTIONS,
  EXTERNAL_TRANSFER_SCOPE_ROUTER_SPEC,
  FIELD_DEFAULTS,
  FIELD_ENFORCEMENT,
  RECORDING_DIRECTION_OPTIONS,
  RECORDING_ON_CONFERENCE_OPTIONS,
  SUPERVISION_FIELD_KEYS,
  SUPERVISION_VISIBLE_FIELD_KEYS,
  enforcementNote,
  isEnforced,
  readSupervisionValue,
  resolveSupervisionField,
  supervisionFieldRenderMode,
  supervisionFieldSaveGate,
  supervisionSaveGateForFields,
  writeSupervisionField
});
