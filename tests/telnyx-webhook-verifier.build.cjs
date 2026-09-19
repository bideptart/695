var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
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
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// backend-patches/fax-hardening/default-api/src/helpers/TelnyxWebhookVerifier.ts
var TelnyxWebhookVerifier_exports = {};
__export(TelnyxWebhookVerifier_exports, {
  DEFAULT_TOLERANCE_SECONDS: () => DEFAULT_TOLERANCE_SECONDS,
  verifyTelnyxSignature: () => verifyTelnyxSignature
});
module.exports = __toCommonJS(TelnyxWebhookVerifier_exports);
var import_crypto = __toESM(require("crypto"), 1);
var DEFAULT_TOLERANCE_SECONDS = 300;
var ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
var toKeyObject = (publicKey) => {
  const trimmed = String(publicKey || "").trim();
  if (!trimmed) return null;
  try {
    if (trimmed.includes("BEGIN PUBLIC KEY")) {
      return import_crypto.default.createPublicKey(trimmed);
    }
    const raw = Buffer.from(trimmed, "base64");
    if (raw.length !== 32) return null;
    return import_crypto.default.createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, raw]),
      format: "der",
      type: "spki"
    });
  } catch {
    return null;
  }
};
var verifyTelnyxSignature = ({
  publicKey,
  signature,
  timestamp,
  rawBody,
  toleranceSeconds = DEFAULT_TOLERANCE_SECONDS,
  now = Date.now()
}) => {
  if (!publicKey) return { valid: false, reason: "missing_public_key" };
  if (!signature) return { valid: false, reason: "missing_signature" };
  if (!timestamp) return { valid: false, reason: "missing_timestamp" };
  if (rawBody === null || rawBody === void 0 || rawBody.length === 0) {
    return { valid: false, reason: "missing_raw_body" };
  }
  const sentAt = Number(String(timestamp).trim());
  if (!Number.isFinite(sentAt) || sentAt <= 0) {
    return { valid: false, reason: "malformed_timestamp" };
  }
  const ageSeconds = Math.abs(now / 1e3 - sentAt);
  if (ageSeconds > toleranceSeconds) {
    return { valid: false, reason: "stale_timestamp" };
  }
  const key = toKeyObject(publicKey);
  if (!key) return { valid: false, reason: "malformed_public_key" };
  let signatureBytes;
  try {
    signatureBytes = Buffer.from(String(signature).trim(), "base64");
  } catch {
    return { valid: false, reason: "bad_signature" };
  }
  if (signatureBytes.length !== 64) return { valid: false, reason: "bad_signature" };
  const body = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), "utf8");
  const signed = Buffer.concat([
    Buffer.from(`${String(timestamp).trim()}|`, "utf8"),
    body
  ]);
  try {
    const valid = import_crypto.default.verify(null, signed, key, signatureBytes);
    return valid ? { valid: true } : { valid: false, reason: "bad_signature" };
  } catch {
    return { valid: false, reason: "bad_signature" };
  }
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  DEFAULT_TOLERANCE_SECONDS,
  verifyTelnyxSignature
});
