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

// src/lib/wrapup-rule.ts
var wrapup_rule_exports = {};
__export(wrapup_rule_exports, {
  UNLABELLED_WRAPUP_OUTCOME: () => UNLABELLED_WRAPUP_OUTCOME,
  WRAPUP_DEFAULT_MODE: () => WRAPUP_DEFAULT_MODE,
  WRAPUP_MODES: () => WRAPUP_MODES,
  holdsForLabel: () => holdsForLabel,
  maySkipWrapup: () => maySkipWrapup,
  readWrapupMode: () => readWrapupMode,
  systemOutcomeOnTimeout: () => systemOutcomeOnTimeout,
  wrapupVerdict: () => wrapupVerdict
});
module.exports = __toCommonJS(wrapup_rule_exports);
var WRAPUP_MODES = {
  /** The agent may leave whenever they like. */
  OPTIONAL: "OPTIONAL",
  /** They must label the call, and nothing hurries them. */
  MANDATORY: "MANDATORY",
  /** They must label it, but the timer eventually moves them on. */
  MANDATORY_TIMEOUT: "MANDATORY_TIMEOUT",
  /** As above, and the wrap-up is closed for them when time runs out. */
  MANDATORY_FORCED_TIMEOUT: "MANDATORY_FORCED_TIMEOUT",
  /** No wrap-up at all unless the agent asks for one. */
  AGENT_REQUESTED: "AGENT_REQUESTED"
};
var WRAPUP_DEFAULT_MODE = WRAPUP_MODES.MANDATORY_TIMEOUT;
var KNOWN = new Set(Object.values(WRAPUP_MODES));
var readWrapupMode = (raw) => {
  const text = String(raw ?? "").trim().toUpperCase();
  return KNOWN.has(text) ? text : WRAPUP_DEFAULT_MODE;
};
var holdsForLabel = (raw) => readWrapupMode(raw) === WRAPUP_MODES.MANDATORY;
var maySkipWrapup = (raw) => readWrapupMode(raw) === WRAPUP_MODES.OPTIONAL;
var UNLABELLED_WRAPUP_OUTCOME = "No Disposition";
var systemOutcomeOnTimeout = (raw) => {
  const mode = readWrapupMode(raw);
  return mode === WRAPUP_MODES.MANDATORY_TIMEOUT || mode === WRAPUP_MODES.MANDATORY_FORCED_TIMEOUT ? UNLABELLED_WRAPUP_OUTCOME : null;
};
var outOfTime = (state) => state.totalSeconds > 0 && state.elapsedSeconds >= state.totalSeconds;
var wrapupVerdict = (state) => {
  const mode = readWrapupMode(state.mode);
  const needsLabel = "Choose how the call went before you finish.";
  if (mode === WRAPUP_MODES.AGENT_REQUESTED && !state.requested) {
    return {
      active: false,
      mayLeave: true,
      showCountdown: false,
      autoClose: false,
      blockedReason: ""
    };
  }
  if (mode === WRAPUP_MODES.OPTIONAL) {
    return {
      active: true,
      mayLeave: true,
      showCountdown: state.totalSeconds > 0,
      autoClose: outOfTime(state),
      blockedReason: ""
    };
  }
  const labelled = Boolean(state.hasDisposition);
  if (mode === WRAPUP_MODES.MANDATORY) {
    return {
      active: true,
      mayLeave: labelled,
      /* No countdown: this mode exists precisely so nobody is hurried, and a
         ticking clock says the opposite of what the supervisor chose. */
      showCountdown: false,
      autoClose: false,
      blockedReason: labelled ? "" : needsLabel
    };
  }
  const expired = outOfTime(state);
  if (mode === WRAPUP_MODES.MANDATORY_FORCED_TIMEOUT) {
    return {
      active: true,
      mayLeave: labelled,
      showCountdown: true,
      /* Closed for them whether or not they labelled it. "Forced" is the
         difference between this and the mode above. */
      autoClose: expired,
      blockedReason: labelled ? "" : needsLabel
    };
  }
  return {
    active: true,
    mayLeave: labelled || expired,
    showCountdown: true,
    autoClose: expired,
    blockedReason: labelled || expired ? "" : needsLabel
  };
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  UNLABELLED_WRAPUP_OUTCOME,
  WRAPUP_DEFAULT_MODE,
  WRAPUP_MODES,
  holdsForLabel,
  maySkipWrapup,
  readWrapupMode,
  systemOutcomeOnTimeout,
  wrapupVerdict
});
