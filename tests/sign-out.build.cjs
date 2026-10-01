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

// src/lib/sign-out.ts
var sign_out_exports = {};
__export(sign_out_exports, {
  SIGN_OUT_WAIT_MS: () => SIGN_OUT_WAIT_MS,
  signOutBody: () => signOutBody,
  tellServerSignedOut: () => tellServerSignedOut
});
module.exports = __toCommonJS(sign_out_exports);
var SIGN_OUT_WAIT_MS = 4e3;
var clean = (value) => String(value ?? "").trim();
var signOutBody = (user) => {
  const source = user ?? {};
  const userUuid = clean(source.uuid) || clean(source.user_info?.uuid);
  const sessionUuid = clean(source.device_token);
  if (!userUuid || !sessionUuid) return null;
  return { type: "single", user_uuid: userUuid, device_securities: [sessionUuid] };
};
var tellServerSignedOut = async (user, send, waitMs = SIGN_OUT_WAIT_MS) => {
  const body = signOutBody(user);
  if (!body) return "no-session";
  let timer;
  const gaveUp = new Promise((resolve) => {
    timer = setTimeout(() => resolve("timed-out"), Math.max(0, waitMs));
  });
  const answered = Promise.resolve().then(() => send(body)).then(
    () => "told",
    () => "refused"
  );
  try {
    return await Promise.race([answered, gaveUp]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  SIGN_OUT_WAIT_MS,
  signOutBody,
  tellServerSignedOut
});
