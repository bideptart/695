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

// src/lib/number-row-actions.ts
var number_row_actions_exports = {};
__export(number_row_actions_exports, {
  FAX_LINE_NOBODY: () => FAX_LINE_NOBODY,
  RELEASED_TEXT: () => RELEASED_TEXT,
  canRename: () => canRename,
  faxLineDestination: () => faxLineDestination,
  holderName: () => holderName,
  isAssigned: () => isAssigned,
  numberRowActions: () => numberRowActions,
  reassignFaxLineBody: () => reassignFaxLineBody,
  reassignFaxLineIntro: () => reassignFaxLineIntro,
  reassignedFaxLineText: () => reassignedFaxLineText,
  releaseConfirmation: () => releaseConfirmation,
  releaseFailure: () => releaseFailure
});
module.exports = __toCommonJS(number_row_actions_exports);

// src/constants/forwarding-consts.ts
var FORWARD_TYPES = {
  DEVICE: "DEVICE",
  VOICEMAIL: "VOICEMAIL",
  GREETING: "GREETING",
  EXTENSION: "EXTENSION",
  PHONE: "PHONE",
  IVR: "IVR",
  QUEUE: "QUEUE",
  DEPARTMENT: "DEPARTMENT",
  MESSAGE: "MESSAGE",
  AI: "AI",
  HANGUP: "HANGUP"
};
var RING_TYPE_LABELS = {
  sequential: "Ring in order",
  simultaneously: "Ring all at once"
};
var RING_MODE_OPTIONS = [
  {
    label: RING_TYPE_LABELS.sequential,
    value: "sequential"
  },
  {
    label: RING_TYPE_LABELS.simultaneously,
    value: "simultaneously"
  }
];
var RINGING_OPTIONS = [
  {
    label: "6 times / 30 secs",
    value: "30"
  },
  {
    label: "3 times / 15 secs",
    value: "15"
  }
];
var DEVICE_OPTIONS_CONSTANT = {
  web: {
    status: true,
    value: RINGING_OPTIONS?.[0],
    options: {
      label: "",
      value: ""
    }
  }
};

// src/lib/number-labels.ts
var parseActions = (raw) => {
  if (!raw) return null;
  if (typeof raw === "object") return raw;
  try {
    const parsed = JSON.parse(String(raw));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
};
var normaliseLabel = (raw) => String(raw ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
var isFaxLine = (did) => {
  const flag = did?.is_fax_enabled;
  return flag === true || flag === 1 || flag === "1" || flag === "true";
};
var LINE_TYPES = [
  FORWARD_TYPES.DEPARTMENT,
  FORWARD_TYPES.QUEUE,
  FORWARD_TYPES.IVR,
  FORWARD_TYPES.AI
];
var TYPE_WORDS = {
  DEPARTMENT: "Department",
  QUEUE: "Queue",
  IVR: "Menu",
  AI: "AI receptionist"
};
var OWNER_TO_ROUTE = {
  group: "DEPARTMENT",
  queue: "QUEUE",
  menu: "IVR",
  ai: "AI"
};
var lineOf = (did) => {
  const hours = parseActions(did?.forward_call_actions)?.call_handling?.business_hours;
  const ownerType = String(did?.owner_type || "").trim();
  const ownerRoute = OWNER_TO_ROUTE[ownerType];
  if (ownerType && !ownerRoute) return null;
  const type = ownerRoute || String(hours?.type || "").trim();
  if (!LINE_TYPES.includes(type)) return null;
  const value = (ownerRoute ? String(did?.owner_uuid || "").trim() : "") || String(hours?.value || "").trim();
  if (!value) return null;
  return {
    key: `${type}:${value}`,
    type,
    value,
    name: normaliseLabel(hours?.name || hours?.label) || value
  };
};
var canAssignToPerson = (did) => {
  if (isFaxLine(did)) {
    return {
      ok: false,
      reason: "A fax line is not a call number, so it is not assigned as one. Use Assign fax line or Reassign fax line on its row."
    };
  }
  const type = String(did?.did_type ?? "").trim().toUpperCase();
  if (type === "T") {
    return {
      ok: false,
      reason: "A toll-free number is a company line. Point it at a menu, a queue or a group rather than one person."
    };
  }
  const line = lineOf(did);
  if (line) {
    const word = TYPE_WORDS[line.type] || "shared line";
    return {
      ok: false,
      reason: `This number already rings ${line.name} (${word}). A number goes to one place: remove its call handling first, or give the person a different number.`
    };
  }
  return { ok: true };
};
var canEditLabel = (did) => {
  if (!did?.uuid) return { ok: false, reason: "This number has no record to save against." };
  if (!parseActions(did?.forward_call_actions)) {
    return {
      ok: false,
      reason: "Point this number somewhere first. A number with no call handling has nowhere to keep a label."
    };
  }
  return { ok: true };
};

// src/lib/number-row-actions.ts
var clean = (value) => String(value ?? "").trim();
var holderOf = (did) => did?.User || did?.user || null;
var holderName = (did) => {
  const person = holderOf(did);
  return [clean(person?.first_name), clean(person?.last_name)].filter(Boolean).join(" ");
};
var isAssigned = (did) => Boolean(holderOf(did)) || Boolean(clean(did?.user_uuid));
var canRename = (did) => {
  if (isFaxLine(did)) {
    return did?.uuid ? { ok: true } : { ok: false, reason: "This number has no record to save against." };
  }
  return canEditLabel(did);
};
var mayMoveFaxLine = (did, may) => Boolean(may.buy) && Boolean(may.assign_number) && Boolean(clean(did?.uuid));
var numberRowActions = (did, permissions, context = {}) => {
  const may = permissions || {};
  if (isFaxLine(did)) {
    return [
      ...mayMoveFaxLine(did, may) ? [isAssigned(did) ? "reassign-fax-line" : "assign-fax-line"] : [],
      ...may.update_forwarding && canRename(did).ok ? ["edit-label"] : [],
      ...may.release ? ["release"] : []
    ];
  }
  const assigned = Boolean(holderOf(did));
  const hasCallHandling = Boolean(did?.forward_call_actions);
  const actions = [];
  if (assigned && may.assign_number) actions.push("swap-number", "remove-assignment");
  const canAssign = !assigned && Boolean(may.assign_number) && canAssignToPerson(did).ok;
  if (!hasCallHandling && !assigned) {
    if (may.set_forwarding) actions.push("set-forwarding");
    if (canAssign) actions.push("assign-number");
  }
  if (!assigned && hasCallHandling) {
    if (may.update_forwarding) actions.push("update-forwarding");
    if (may.remove_forwarding) actions.push("remove-forwarding");
  }
  if (canRename(did).ok && may.update_forwarding) actions.push("edit-label");
  if (!context.isMainNumber && may.set_forwarding) actions.push("make-main");
  if (may.release) actions.push("release");
  return actions;
};
var faxLineDestination = (did) => {
  const name = holderName(did);
  if (name) return { text: `Faxes go to ${name}'s Inbox`, assigned: true };
  if (isAssigned(did)) return { text: "Faxes go to its owner's Inbox", assigned: true };
  return { text: "Not assigned to anyone, so its faxes reach no Inbox", assigned: false };
};
var releaseConfirmation = (did) => {
  if (isFaxLine(did)) {
    const number = clean(did?.did_number) || "this fax number";
    const name = holderName(did);
    const loses = name ? `${name} loses this fax line at once and can no longer send or receive faxes on it.` : isAssigned(did) ? "The person it is assigned to loses this fax line at once and can no longer send or receive faxes on it." : "Nobody is assigned to it at the moment.";
    return {
      blocked: false,
      text: `Release ${number}? ${loses} The number is kept for 30 days, during which you can bring it back from the Released tab; it comes back unassigned. After that it is given back to the carrier and cannot be recovered. Its fax licence becomes spare, and is still billed until you remove it on the Add-ons page.`
    };
  }
  const blocked = Boolean(holderOf(did)) || Boolean(did?.forward_call_actions);
  return {
    blocked,
    text: blocked ? " You must remove the assignment or forwarding before releasing this number." : "Release this number? It stops taking calls now and is kept for 30 days, during which you can bring it back from the Released tab. After that it goes back to the carrier and may be issued to somebody else, so you cannot get it back. To stop it taking calls but keep the number, use Remove forwarding instead."
  };
};
var RELEASED_TEXT = "Number released. It is kept for 30 days in case you need it back, then given back to the carrier.";
var releaseFailure = (did, serverMessage, status) => {
  const detail = clean(serverMessage);
  if (status === 404) return `${detail || "That number is not on this account."} Nothing was released.`;
  if (isFaxLine(did)) {
    const number = clean(did?.did_number) || "The fax number";
    return `${number} was NOT released. It is still on your account, and nothing about it has changed.${detail ? ` (${detail})` : ""}`;
  }
  return detail || "The number could not be released with the carrier. It has NOT been given back - please try again.";
};
var FAX_LINE_NOBODY = "__nobody__";
var reassignFaxLineBody = (did, choice) => ({
  uuid: clean(did?.uuid),
  assign_to_user_uuid: choice === FAX_LINE_NOBODY ? null : clean(choice)
});
var reassignFaxLineIntro = (did) => {
  const number = clean(did?.did_number) || "This fax line";
  const name = holderName(did);
  const now = name ? `${number} is ${name}'s fax line.` : isAssigned(did) ? `${number} is somebody's fax line.` : `${number} is not assigned to anyone, so its faxes reach no Inbox.`;
  return `${now} This changes who it belongs to and nothing else: the number, its label and its licence stay as they are. From then on its faxes arrive in the new person's Inbox, and only they can send from it.`;
};
var reassignedFaxLineText = (did, personName) => {
  const number = clean(did?.did_number) || "The fax line";
  return personName ? `${number} is now ${personName}'s fax line.` : `${number} is no longer assigned to anyone. Its faxes reach no Inbox until it is given to somebody.`;
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  FAX_LINE_NOBODY,
  RELEASED_TEXT,
  canRename,
  faxLineDestination,
  holderName,
  isAssigned,
  numberRowActions,
  reassignFaxLineBody,
  reassignFaxLineIntro,
  reassignedFaxLineText,
  releaseConfirmation,
  releaseFailure
});
