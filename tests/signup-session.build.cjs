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

// src/lib/signup-session.ts
var signup_session_exports = {};
__export(signup_session_exports, {
  SIGNUP_SESSION_EXPIRED_CODE: () => SIGNUP_SESSION_EXPIRED_CODE,
  SIGNUP_SESSION_EXPIRED_TEXT: () => SIGNUP_SESSION_EXPIRED_TEXT,
  SIGNUP_SESSION_MAX_AGE_MS: () => SIGNUP_SESSION_MAX_AGE_MS,
  decodeTokenPayload: () => decodeTokenPayload,
  isSignupSessionExpiredError: () => isSignupSessionExpiredError,
  msUntilExpiry: () => msUntilExpiry,
  savedFlowUsable: () => savedFlowUsable,
  setupSessionState: () => setupSessionState,
  tokenExpired: () => tokenExpired,
  tokenExpiresAt: () => tokenExpiresAt,
  usableSavedFlow: () => usableSavedFlow
});
module.exports = __toCommonJS(signup_session_exports);
var SIGNUP_SESSION_EXPIRED_CODE = "SIGNUP_SESSION_EXPIRED";
var SIGNUP_SESSION_MAX_AGE_MS = 2 * 60 * 60 * 1e3;
var SIGNUP_SESSION_EXPIRED_TEXT = {
  title: "Your set-up session has expired",
  body: "Your account is already created. Use Log in (reset your password if you have not received sign-in details yet), then add your main number under Numbers.",
  button: "Log in"
};
var fromBase64Url = (text) => {
  const base64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
  if (typeof atob === "function") return atob(padded);
  const nodeBuffer = globalThis.Buffer;
  return nodeBuffer ? nodeBuffer.from(padded, "base64").toString("binary") : "";
};
var decodeTokenPayload = (token) => {
  if (typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const payload = JSON.parse(fromBase64Url(parts[1]));
    return payload && typeof payload === "object" ? payload : null;
  } catch {
    return null;
  }
};
var tokenExpiresAt = (token) => {
  const exp = Number(decodeTokenPayload(token)?.exp);
  return Number.isFinite(exp) && exp > 0 ? exp * 1e3 : null;
};
var tokenExpired = (token, now = Date.now()) => {
  const at = tokenExpiresAt(token);
  return at !== null && at <= now;
};
var setupSessionState = (token, now = Date.now()) => {
  if (!token || typeof token !== "string") return "none";
  return tokenExpired(token, now) ? "expired" : "live";
};
var msUntilExpiry = (token, now = Date.now()) => {
  const at = tokenExpiresAt(token);
  return at === null ? null : Math.max(0, at - now);
};
var isSignupSessionExpiredError = (error) => {
  const status = Number(error?.response?.status ?? error?.status);
  if (status !== 401) return false;
  const data = error?.response?.data ?? error?.data ?? {};
  const code = String(data?.code || data?.error?.code || "");
  return code === SIGNUP_SESSION_EXPIRED_CODE;
};
var savedFlowUsable = (saved, now = Date.now()) => {
  if (!saved || typeof saved !== "object") return false;
  const savedAt = Number(saved.savedAt);
  if (!Number.isFinite(savedAt) || now - savedAt > SIGNUP_SESSION_MAX_AGE_MS) return false;
  const token = saved.result?.token;
  if (token && tokenExpired(token, now)) return false;
  return true;
};
var usableSavedFlow = (saved, now = Date.now()) => saved && savedFlowUsable(saved, now) ? saved : null;
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  SIGNUP_SESSION_EXPIRED_CODE,
  SIGNUP_SESSION_EXPIRED_TEXT,
  SIGNUP_SESSION_MAX_AGE_MS,
  decodeTokenPayload,
  isSignupSessionExpiredError,
  msUntilExpiry,
  savedFlowUsable,
  setupSessionState,
  tokenExpired,
  tokenExpiresAt,
  usableSavedFlow
});
