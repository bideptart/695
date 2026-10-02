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

// src/services/session/reauthGate.ts
var reauthGate_exports = {};
__export(reauthGate_exports, {
  CLIENT_KEY: () => CLIENT_KEY,
  MAX_REPLAYS: () => MAX_REPLAYS,
  REAUTH_SAFETY_MS: () => REAUTH_SAFETY_MS,
  REAUTH_WINDOW_MS: () => REAUTH_WINDOW_MS,
  afterReplay: () => afterReplay,
  canReplay: () => canReplay,
  clientFor: () => clientFor,
  makeReauthPrompt: () => makeReauthPrompt,
  reauthIsFresh: () => reauthIsFresh,
  shouldReplay: () => shouldReplay
});
module.exports = __toCommonJS(reauthGate_exports);
var MAX_REPLAYS = 1;
var shouldReplay = (state, outcome) => {
  if (outcome !== "confirmed") return false;
  const replays = Number(state?.replays ?? 0);
  return replays < MAX_REPLAYS;
};
var afterReplay = (state) => ({
  replays: Number(state?.replays ?? 0) + 1
});
var makeReauthPrompt = (open) => {
  let waiting = null;
  return () => {
    if (waiting) return waiting;
    const started = open();
    waiting = started;
    const clear = () => {
      if (waiting === started) waiting = null;
    };
    started.then(clear, clear);
    return started;
  };
};
var CLIENT_KEY = "mcmClient";
var clientFor = (config) => {
  if (!config || typeof config !== "object") return null;
  const client = config[CLIENT_KEY];
  if (!client || typeof client !== "object") return null;
  const request = client["request"];
  return typeof request === "function" ? client : null;
};
var canReplay = (config) => clientFor(config) !== null;
var REAUTH_WINDOW_MS = 10 * 60 * 1e3;
var REAUTH_SAFETY_MS = 15 * 1e3;
var reauthIsFresh = (reauthAt, now = Date.now()) => {
  if (!reauthAt) return false;
  const stamped = Date.parse(String(reauthAt));
  if (!Number.isFinite(stamped)) return false;
  if (stamped - now > 60 * 1e3) return false;
  return now - stamped < REAUTH_WINDOW_MS - REAUTH_SAFETY_MS;
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  CLIENT_KEY,
  MAX_REPLAYS,
  REAUTH_SAFETY_MS,
  REAUTH_WINDOW_MS,
  afterReplay,
  canReplay,
  clientFor,
  makeReauthPrompt,
  reauthIsFresh,
  shouldReplay
});
