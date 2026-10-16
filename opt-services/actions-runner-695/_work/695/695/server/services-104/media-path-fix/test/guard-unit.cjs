#!/usr/bin/env node
/* Unit test for the validator, run against the copy's helpers/mediaPathGuard.js. */
const path = require("path");
const g = require(path.resolve(process.argv[2], "helpers/mediaPathGuard.js"));
const U = "00000000-0000-4000-8000-000000000000";
const T = "11111111-1111-4111-8111-111111111111";
let pass = 0, fail = 0;
function t(name, cond) { cond ? pass++ : (fail++, console.log("  FAIL " + name)); }

// traversal names refused on read/direct/default
const badNames = ["..%2F..%2Fx.wav", "../../x.wav", "..\\x.wav", "a/b.wav", "a%2fb.wav",
  "%2e%2e/x", ".hidden.wav", "", " ", "a b.wav", "a\u0000.wav", "a%00.wav", "x".repeat(205) + ".wav"];
for (const n of badNames) {
  t("read refuses name " + JSON.stringify(n), !g.validateMedia({ kind: "read", uuid: U, type: "recording", file_name: n, companyUuid: U }).ok);
  t("default refuses name " + JSON.stringify(n), !g.validateMedia({ kind: "default", type: "recording", file_name: n }).ok);
}
// good names accepted on read, and the built path is safe
for (const n of ["a.wav", "1697450000_" + T + ".json", "mcm-default-vm-default.mp3", "room-1_20261016-100000.webm", "A1.b-c_d.mp4"]) {
  const r = g.validateMedia({ kind: "read", uuid: U, type: "recording", file_name: n, companyUuid: U });
  t("read accepts " + n, r.ok && r.path === U + "/recording/" + encodeURIComponent(n) && !/\.\.|%2f|%5c/i.test(r.path));
}
// type allowlist
t("read refuses unknown type", !g.validateMedia({ kind: "read", uuid: U, type: "etc", file_name: "x.wav", companyUuid: U }).ok);
t("default refuses greeting type", !g.validateMedia({ kind: "default", type: "greeting", file_name: "x.wav" }).ok);
t("default accepts recording", g.validateMedia({ kind: "default", type: "recording", file_name: "x.wav" }).ok);
for (const ty of ["recording", "greeting", "voicemail", "profile", "logo", "fax", "video_recording", "mms", "chat", "prompt", "contact", "ai", "slider_image", "company_logo", "resource"])
  t("read accepts type " + ty, g.validateMedia({ kind: "read", uuid: U, type: ty, file_name: "x.wav", companyUuid: U }).ok);
// company scoping on read
t("read refuses cross-company (403)", g.validateMedia({ kind: "read", uuid: T, type: "recording", file_name: "x.wav", companyUuid: U }).status === 403);
t("read refuses missing uuid", !g.validateMedia({ kind: "read", uuid: "not-a-uuid", type: "recording", file_name: "x.wav", companyUuid: "not-a-uuid" }).ok);
// direct builds direct/ path, not company-checked
const d = g.validateMedia({ kind: "direct", uuid: U, type: "fax", file_name: "inbound-1.pdf" });
t("direct path shape", d.ok && d.path === "direct/" + U + "/fax/inbound-1.pdf");
// upload/delete: looser name (spaces ok) but still no separators/encoded
t("upload allows spaces/parens", g.validateMedia({ kind: "upload", uuid: U, type: "greeting", file_name: "My Greeting (final).mp3" }).ok);
t("upload refuses slash", !g.validateMedia({ kind: "upload", uuid: U, type: "greeting", file_name: "a/b.mp3" }).ok);
t("upload refuses ..", !g.validateMedia({ kind: "upload", uuid: U, type: "greeting", file_name: "..%2fb.mp3" }).ok);
t("delete refuses backslash", !g.validateMedia({ kind: "delete", uuid: U, type: "recording", file_name: "a\\b.wav" }).ok);
t("upload refuses unknown type", !g.validateMedia({ kind: "upload", uuid: U, type: "etc", file_name: "a.mp3" }).ok);
t("upload accepts recording type", g.validateMedia({ kind: "upload", uuid: U, type: "recording", file_name: "rec_1.wav" }).ok);

console.log(`guard-unit: pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
