#!/usr/bin/env node
/* MCM_MEDIA_SIGNED_LINKS_V1 - unit test of lib/mediaLinkToken.js (pure; no network).
 * usage: token-unit.cjs <path to mediaLinkToken.js>
 * Uses a throwaway secret generated here; nothing is printed but pass/fail lines. */
const path = require("path");
const crypto = require("crypto");
const L = require(path.resolve(process.argv[2]));

const SECRET = crypto.randomBytes(32).toString("hex");
const OTHER = crypto.randomBytes(32).toString("hex");
const env = { MEDIA_LINK_SECRET: SECRET };
const U = "00000000-0000-4000-8000-000000000000";
const T = "11111111-1111-4111-8111-111111111111";
const NOW = Date.UTC(2026, 9, 16, 12, 0, 0);
const nowS = Math.floor(NOW / 1000);
let pass = 0, fail = 0;
const ok = (name, cond) => { console.log((cond ? "  ok   " : "  FAIL ") + name); cond ? pass++ : fail++; };

const base = `https://695api.example.test/api/media/direct/${U}/fax/inbound-test.pdf`;
const signed = L.signDirectUrl(base, { env, now: NOW, ttlSeconds: 3600 });
const q = new URL(signed).searchParams;
const v = (o) => L.verifyDirect(Object.assign({ uuid: U, type: "fax", file_name: "inbound-test.pdf", exp: q.get("exp"), sig: q.get("sig"), env, now: NOW }, o));

ok("signDirectUrl adds exp and a 64-hex sig", /^[0-9]{10}$/.test(q.get("exp")) && /^[0-9a-f]{64}$/.test(q.get("sig")));
ok("exp = now + ttl", Number(q.get("exp")) === nowS + 3600);
ok("valid link verifies (signed)", v({}).ok === true && v({}).signed === true);
ok("uuid is case-insensitive", v({ uuid: U.toUpperCase() }).ok === true);
ok("unsigned (no exp, no sig) -> ok:true signed:false (mode decides)", v({ exp: undefined, sig: undefined }).ok === true && v({ exp: undefined, sig: undefined }).signed === false);
ok("expired refused", v({ now: NOW + 3601 * 1000 }).reason === "expired");
ok("tampered sig refused", v({ sig: q.get("sig").replace(/^./, (c) => (c === "a" ? "b" : "a")) }).reason === "bad_sig");
ok("tampered exp refused", v({ exp: String(Number(q.get("exp")) + 60) }).reason === "bad_sig");
ok("wrong company refused", v({ uuid: T }).reason === "bad_sig");
ok("wrong type refused", v({ type: "video_recording" }).reason === "bad_sig");
ok("wrong file refused", v({ file_name: "inbound-other.pdf" }).reason === "bad_sig");
ok("other secret refused", v({ env: { MEDIA_LINK_SECRET: OTHER } }).reason === "bad_sig");
ok("previous secret still accepted (rotation)", v({ env: { MEDIA_LINK_SECRET: OTHER, MEDIA_LINK_SECRET_PREVIOUS: SECRET } }).ok === true);
ok("sig without exp refused (malformed)", v({ exp: undefined }).reason === "malformed");
ok("exp without sig refused (malformed)", v({ sig: undefined }).reason === "malformed");
ok("array exp refused (malformed)", v({ exp: "__many__" }).reason === "malformed");
ok("uppercase hex sig refused (malformed)", v({ sig: q.get("sig").toUpperCase() }).reason === "malformed" || q.get("sig") === q.get("sig").toUpperCase());
ok("no secret on verifier -> 503 no_secret", v({ env: {} }).status === 503);
ok("type not signable refused", v({ type: "recording" }).ok === false);

// max lifetime
const far = nowS + 48 * 3600;
const farSig = L.sign({ uuid: U, type: "fax", file_name: "inbound-test.pdf", exp: far, env });
ok("fax link longer than 24 h refused even with a correct sig", L.verifyDirect({ uuid: U, type: "fax", file_name: "inbound-test.pdf", exp: String(far), sig: farSig, env, now: NOW }).reason === "too_long");
const v3 = nowS + 3 * 3600;
const v3Sig = L.sign({ uuid: U, type: "video_recording", file_name: "room_1.webm", exp: v3, env });
ok("video link longer than 2 h refused", L.verifyDirect({ uuid: U, type: "video_recording", file_name: "room_1.webm", exp: String(v3), sig: v3Sig, env, now: NOW }).reason === "too_long");
const cap = new URL(L.signDirectUrl(`http://127.0.0.1:3000/api/media/direct/${U}/video_recording/room_1.webm`, { env, now: NOW, ttlSeconds: 99999 })).searchParams;
ok("signer caps video ttl at 2 h", Number(cap.get("exp")) === nowS + 7200);

// re-signing, foreign links, missing secret
const resigned = L.signDirectUrl(signed + "&x=1", { env, now: NOW + 1000 * 1000 });
const rq = new URL(resigned).searchParams;
ok("re-sign replaces exp/sig (one of each) and keeps other params", rq.getAll("exp").length === 1 && rq.getAll("sig").length === 1 && rq.get("x") === "1" && rq.get("exp") !== q.get("exp"));
ok("carrier link left alone", L.signDirectUrl("https://carrier.example/faxes/abc.pdf", { env }) === "https://carrier.example/faxes/abc.pdf");
ok("non-direct media route left alone", L.signDirectUrl(`https://h.example/api/media/${U}/fax/a.pdf`, { env }) === `https://h.example/api/media/${U}/fax/a.pdf`);
ok("non-public type left alone", L.signDirectUrl(`https://h.example/api/media/direct/${U}/recording/a.wav`, { env }) === `https://h.example/api/media/direct/${U}/recording/a.wav`);
const origWarn = console.warn; let warned = 0; console.warn = () => { warned++; };
ok("no secret on signer -> unchanged url (grace)", L.signDirectUrl(base, { env: {} }) === base);
console.warn = origWarn;
ok("  ...and one warning logged", warned === 1);
const enc = `https://h.example/api/media/direct/${U}/fax/My%20Fax.pdf`;
const encq = new URL(L.signDirectUrl(enc, { env, now: NOW })).searchParams;
ok("encoded name signs over the DECODED name (what Express hands the route)", L.verifyDirect({ uuid: U, type: "fax", file_name: "My Fax.pdf", exp: encq.get("exp"), sig: encq.get("sig"), env, now: NOW }).ok === true);

// deep signer
const answer = { rows: [{ faxId: "f1", storedMediaUrl: base, mediaUrl: "https://carrier.example/x.pdf", createdAt: new Date(NOW), nested: { previewUrl: base } }], total: 1 };
const out = L.signFaxLinksDeep(answer, { env, now: NOW });
ok("deep: storedMediaUrl signed", L.verifyDirect(Object.assign({ uuid: U, type: "fax", file_name: "inbound-test.pdf", env, now: NOW }, Object.fromEntries(new URL(out.rows[0].storedMediaUrl).searchParams))).ok === true);
ok("deep: carrier mediaUrl untouched", out.rows[0].mediaUrl === "https://carrier.example/x.pdf");
ok("deep: nested previewUrl signed", /sig=/.test(out.rows[0].nested.previewUrl));
ok("deep: Date kept as Date, input not mutated", out.rows[0].createdAt instanceof Date && answer.rows[0].storedMediaUrl === base);
ok("deep: non-object passes through", L.signFaxLinksDeep("x") === "x" && L.signFaxLinksDeep(null) === null);

ok("linkMode default is log", L.linkMode({}) === "log" && L.linkMode({ MEDIA_LINK_MODE: "enforce" }) === "enforce");

console.log(`token-unit result: pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
