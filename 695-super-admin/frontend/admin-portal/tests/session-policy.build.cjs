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

// src/services/session/sessionPolicy.ts
var sessionPolicy_exports = {};
__export(sessionPolicy_exports, {
  GENERIC_DENIAL: () => GENERIC_DENIAL,
  KEEP_ON_SIGN_OUT: () => KEEP_ON_SIGN_OUT,
  PENDING_APPROVAL_MESSAGE: () => PENDING_APPROVAL_MESSAGE,
  REAUTH_CODE: () => REAUTH_CODE,
  REAUTH_MESSAGE: () => REAUTH_MESSAGE,
  SIGN_OUT_NOTICE: () => SIGN_OUT_NOTICE,
  accessDeniedMessage: () => accessDeniedMessage,
  decideAfterProbe: () => decideAfterProbe,
  decideFailure: () => decideFailure,
  decideSuccess: () => decideSuccess,
  isAuthEndpoint: () => isAuthEndpoint,
  isKeptOnSignOut: () => isKeptOnSignOut,
  isSignInAttempt: () => isSignInAttempt,
  makeOnce: () => makeOnce,
  makeSingleFlight: () => makeSingleFlight,
  meansAttemptFailed: () => meansAttemptFailed,
  meansDeadSession: () => meansDeadSession,
  pathOf: () => pathOf,
  pruneOnSignOut: () => pruneOnSignOut,
  safeReturnTo: () => safeReturnTo
});
module.exports = __toCommonJS(sessionPolicy_exports);
var SIGN_OUT_NOTICE = "Your session ended. Please sign in again.";
var PENDING_APPROVAL_MESSAGE = "Sent for approval. Another platform admin has to approve this before it takes effect.";
var REAUTH_MESSAGE = "Confirm your password again before doing this. Your session stays open.";
var GENERIC_DENIAL = "You do not have access to";
var REAUTH_CODE = "REAUTH_REQUIRED";
var DEAD_SESSION_CODES = [
  "NO_TOKEN",
  "SESSION_NOT_LIVE",
  "SESSION_MISMATCH",
  "SESSION_REVOKED",
  "SESSION_EXPIRED",
  "ADMIN_NOT_ACTIVE",
  "TOKEN_INVALID"
];
var ATTEMPT_FAILED_CODES = [
  "BAD_CREDENTIALS",
  "MFA_CODE_REJECTED",
  "MFA_REQUIRED",
  "TOO_MANY_ATTEMPTS",
  "CAPTCHA_MISSING",
  "CAPTCHA_REJECTED"
];
var meansDeadSession = (code) => Boolean(code) && DEAD_SESSION_CODES.includes(String(code));
var meansAttemptFailed = (code) => Boolean(code) && ATTEMPT_FAILED_CODES.includes(String(code));
var SIGN_IN_PATTERNS = [
  /(^|\/)auth\/login(\/|$)/,
  /(^|\/)auth\/mfa\/verify(\/|$)/,
  /(^|\/)auth\/mfa\/enrol(\/|$)/,
  /(^|\/)auth\/mfa\/activate(\/|$)/,
  /(^|\/)auth\/reauth(\/|$)/,
  /(^|\/)admin\/login(\/|$)/
];
var isSignInAttempt = (url) => {
  const path = pathOf(url);
  return Boolean(path) && SIGN_IN_PATTERNS.some((pattern) => pattern.test(path));
};
var AUTH_PATH_PATTERNS = [
  /(^|\/)admin\/login(\/|$)/,
  /(^|\/)admin\/logout(\/|$)/,
  /(^|\/)auth\/login(\/|$)/,
  /(^|\/)auth\/logout(\/|$)/,
  /(^|\/)auth\/me(\/|$)/,
  /(^|\/)auth\/mfa\/verify(\/|$)/,
  /(^|\/)auth\/reauth(\/|$)/,
  /(^|\/)auth\/refresh(\/|$)/
];
var pathOf = (url) => {
  if (!url) return "";
  const withoutQuery = String(url).split("?")[0].split("#")[0];
  const schemeAt = withoutQuery.indexOf("://");
  if (schemeAt === -1) return withoutQuery;
  const afterScheme = withoutQuery.slice(schemeAt + 3);
  const slashAt = afterScheme.indexOf("/");
  return slashAt === -1 ? "" : afterScheme.slice(slashAt);
};
var isAuthEndpoint = (url) => {
  const path = pathOf(url);
  if (!path) return false;
  return AUTH_PATH_PATTERNS.some((pattern) => pattern.test(path));
};
var accessDeniedMessage = (actLabel, serverMessage) => {
  if (actLabel) return `${GENERIC_DENIAL}: ${actLabel}.`;
  if (serverMessage) return `${GENERIC_DENIAL} this. ${serverMessage}`;
  return `${GENERIC_DENIAL} this.`;
};
var decideFailure = (failure, actLabel) => {
  const status = Number(failure?.status);
  const code = failure?.code ?? null;
  if (status === 403) {
    if (code === REAUTH_CODE) {
      return {
        kind: "reauth-required",
        toast: failure?.message || REAUTH_MESSAGE,
        inline: REAUTH_MESSAGE,
        permission: failure?.permission ?? null
      };
    }
    return {
      kind: "access-denied",
      toast: accessDeniedMessage(actLabel, failure?.message),
      inline: accessDeniedMessage(actLabel, null),
      permission: failure?.permission ?? null
    };
  }
  if (status === 401) {
    if (meansAttemptFailed(code) || isSignInAttempt(failure?.url) && !meansDeadSession(code)) {
      return { kind: "error", toast: failure?.message || "That was not accepted." };
    }
    if (meansDeadSession(code) || isAuthEndpoint(failure?.url)) {
      return { kind: "sign-out", reason: "auth-endpoint", notice: SIGN_OUT_NOTICE };
    }
    return { kind: "probe-session" };
  }
  return { kind: "error", toast: failure?.message || "Something went wrong" };
};
var decideAfterProbe = (probe, failure, actLabel) => {
  if (probe === "dead") {
    return { kind: "sign-out", reason: "probe-dead", notice: SIGN_OUT_NOTICE };
  }
  if (probe === "alive") {
    return {
      kind: "access-denied",
      toast: accessDeniedMessage(actLabel, failure?.message),
      inline: accessDeniedMessage(actLabel, null),
      permission: failure?.permission ?? null
    };
  }
  return {
    kind: "error",
    toast: failure?.message || "We could not load this, and could not check your session either. You are still signed in."
  };
};
var decideSuccess = (status, message, body) => {
  if (Number(status) !== 202) return { kind: "ignore" };
  const data = body && typeof body === "object" ? body["data"] : null;
  const text = (value) => typeof value === "string" && value ? value : null;
  return {
    kind: "pending-approval",
    toast: message || PENDING_APPROVAL_MESSAGE,
    inline: message || PENDING_APPROVAL_MESSAGE,
    approval: {
      approvalUuid: text(data?.["approval_request_uuid"]),
      permission: text(data?.["permission_key"]),
      expiresAt: text(data?.["expires_at"]),
      reason: text(data?.["reason"])
    }
  };
};
var KEEP_ON_SIGN_OUT = ["organisation_uuid", "organisation_name"];
var isKeptOnSignOut = (key) => KEEP_ON_SIGN_OUT.includes(key);
var pruneOnSignOut = (entries) => {
  const kept = {};
  Object.keys(entries || {}).forEach((key) => {
    if (isKeptOnSignOut(key)) kept[key] = entries[key];
  });
  return kept;
};
var makeSingleFlight = (run) => {
  let inFlight = null;
  return () => {
    if (inFlight) return inFlight;
    const started = run();
    inFlight = started;
    const clear = () => {
      if (inFlight === started) inFlight = null;
    };
    started.then(clear, clear);
    return started;
  };
};
var makeOnce = (run) => {
  let done = false;
  return () => {
    if (done) return;
    done = true;
    run();
  };
};
var safeReturnTo = (pathname, search) => {
  const path = String(pathname || "");
  if (!path.startsWith("/") || path.startsWith("//")) return null;
  if (path === "/") return null;
  const query = String(search || "");
  return query && query.startsWith("?") ? `${path}${query}` : path;
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  GENERIC_DENIAL,
  KEEP_ON_SIGN_OUT,
  PENDING_APPROVAL_MESSAGE,
  REAUTH_CODE,
  REAUTH_MESSAGE,
  SIGN_OUT_NOTICE,
  accessDeniedMessage,
  decideAfterProbe,
  decideFailure,
  decideSuccess,
  isAuthEndpoint,
  isKeptOnSignOut,
  isSignInAttempt,
  makeOnce,
  makeSingleFlight,
  meansAttemptFailed,
  meansDeadSession,
  pathOf,
  pruneOnSignOut,
  safeReturnTo
});
