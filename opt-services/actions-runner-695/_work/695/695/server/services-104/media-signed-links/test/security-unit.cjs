#!/usr/bin/env node
/* MCM_MEDIA_SIGNED_LINKS_V1 - unit test of default-api/mcmSecurityRound.js decisions.
 * usage: security-unit.cjs <path to mcmSecurityRound.js> (its ./mediaLinkToken.js must sit beside it) */
const path = require("path");
const crypto = require("crypto");
const S = require(path.resolve(process.argv[2]));
const SECRET = crypto.randomBytes(24).toString("hex");
const env = { PRIVATE_CALL_SECRET: SECRET };
let pass = 0, fail = 0;
const ok = (n, c) => { console.log((c ? "  ok   " : "  FAIL ") + n); c ? pass++ : fail++; };
const r = (peer, headers, body) => ({ socket: { remoteAddress: peer }, headers: headers || {}, body: body || {} });

ok("G loopback v4 + secret in body -> ok", S.aiBotGate(r("127.0.0.1", {}, { token: SECRET }), env).ok === true);
ok("G loopback v4-mapped v6 + secret -> ok", S.aiBotGate(r("::ffff:127.0.0.1", {}, { token: SECRET }), env).ok === true);
ok("G loopback + bearer secret -> ok", S.aiBotGate(r("::1", { authorization: "Bearer " + SECRET }, { token: "x" }), env).ok === true);
ok("G public peer + secret -> refused", S.aiBotGate(r("203.0.113.5", {}, { token: SECRET }), env).ok === false);
ok("G loopback + X-Real-IP (nginx) -> refused", S.aiBotGate(r("127.0.0.1", { "x-real-ip": "203.0.113.5" }, { token: SECRET }), env).ok === false);
ok("G loopback + wrong token -> refused", S.aiBotGate(r("127.0.0.1", {}, { token: SECRET + "x" }), env).ok === false);
ok("G loopback + secret prefix only -> refused", S.aiBotGate(r("127.0.0.1", {}, { token: SECRET.slice(0, 10) }), env).ok === false);
ok("G no PRIVATE_CALL_SECRET configured -> refused", S.aiBotGate(r("127.0.0.1", {}, { token: "" }), {}).ok === false);
ok("G empty token vs empty secret -> refused", S.aiBotGate(r("127.0.0.1", {}, {}), { PRIVATE_CALL_SECRET: "" }).ok === false);
ok("safeEqual true/false", S.safeEqual("abc", "abc") === true && S.safeEqual("abc", "abd") === false && S.safeEqual("", "") === false);

ok("D key: uuid -> edit", S.phoneSystemKey({ body: { uuid: "x" } }) === "phone_system_action.action.edit");
ok("D key: no uuid -> add", S.phoneSystemKey({ body: {} }) === "phone_system_action.action.add" && S.phoneSystemKey({ body: { uuid: "  " } }) === "phone_system_action.action.add");
ok("D/E opts: default follows PERMISSION_ENFORCE ({})", Object.keys(S.greetPermOpts({})).length === 0);
ok("D/E opts: GREET_PERMISSION_MODE=report -> {mode:report}", S.greetPermOpts({ GREET_PERMISSION_MODE: "report" }).mode === "report");

const models = (company, plan) => ({ Company: { findOne: async () => company }, Plan: { findOne: async () => plan } });
(async () => {
  const c = { uuid: "c", plan_uuid: "p", extra_storage_space: 1 }, p = { free_storage: 2 };
  ok("F over quota (4 > 2+1) -> 422", (await S.storageGate({ companyUuid: "c", uploadType: "greeting", mediaResult: { get_bucket_size: { total_size_gb: 4 } } }, models(c, p))).status === 422);
  ok("F at quota (3 = 3) -> ok", (await S.storageGate({ companyUuid: "c", uploadType: "greeting", mediaResult: { get_bucket_size: { total_size_gb: 3 } } }, models(c, p))).ok === true);
  ok("F profile exempt", (await S.storageGate({ companyUuid: "c", uploadType: "profile", mediaResult: { get_bucket_size: { total_size_gb: 99 } } }, models(c, p))).ok === true);
  ok("F missing bucket figure counts as 0 (as MediaController)", (await S.storageGate({ companyUuid: "c", uploadType: "greeting", mediaResult: {} }, models(c, p))).ok === true);
  ok("F unknown company -> 404", (await S.storageGate({ companyUuid: "c", uploadType: "greeting", mediaResult: {} }, models(null, p))).status === 404);
  ok("F no plan -> 404", (await S.storageGate({ companyUuid: "c", uploadType: "greeting", mediaResult: {} }, models(c, null))).status === 404);
  console.log(`security-unit result: pass=${pass} fail=${fail}`);
  process.exit(fail ? 1 : 0);
})();
