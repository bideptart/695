#!/usr/bin/env node
/* MCM_MEDIA_SIGNED_LINKS_V1 - sms-api signer test on a dist COPY (webpack bundle).
 *
 * Loads the REAL FaxRepository and FaxController modules from the copied
 * bundle (wp-harness; the entry point is never run), with the database models
 * and the carrier stubbed. Proves:
 *   - the document URL sendFax hands the carrier carries exp+sig that the
 *     default-api verifier (the kit's lib, same file) accepts, for this company,
 *     type fax, this file, valid <= 24 h; a tampered copy is refused;
 *   - FaxController answers (list rows, a webhook result) re-sign our own fax
 *     links and leave the carrier's links alone;
 *   - negative control: the unpatched bundle hands the carrier an unsigned URL.
 * usage: sms-api-test.cjs <dist copy> --expect patched|unpatched
 */
const path = require("path");
const crypto = require("crypto");
const { load } = require("./wp-harness.cjs");
const L = require(path.join(__dirname, "..", "lib", "mediaLinkToken.js"));

const DIST = path.resolve(process.argv[2]);
const EXPECT = process.argv[process.argv.indexOf("--expect") + 1] || "patched";
process.env.MEDIA_LINK_SECRET = crypto.randomBytes(32).toString("hex");
process.env.PUBLIC_API_URL = "https://695api.example.test";
process.env.WEBHOOK_URL = "https://695api.example.test/sms/webhook";

const U = "00000000-0000-4000-8000-000000000000";
const DOC = `https://695api.example.test/api/media/direct/${U}/fax/mcmprobe-doc.pdf`;
let sentTo = null;
const chain = (v) => ({ lean: async () => v, select() { return this; }, sort() { return this; }, skip() { return this; }, limit() { return this; } });
const model = (v) => new Proxy({}, { get: (t, k) => (k === "__esModule" ? false : () => chain(v)) });
const overrides = {
  "./src/models/FaxMessageModel.ts": { FaxMessageModel: model(null) },
  "./src/models/FaxSendClaimModel.ts": { FaxSendClaimModel: model(null) },
  "./src/models/FaxThreadModel.ts": { FaxThreadModel: model(null) },
  "./src/models/FaxAllowanceModel.ts": { FaxAllowanceModel: model(null) },
  "./src/services/FaxCarrierService.ts": {
    FaxCarrierError: class extends Error {},
    FaxCarrierService: { send: async (r) => { sentTo = r.mediaUrl; return { id: "fax-mcmprobe-1", status: "queued" }; }, download: async () => Buffer.from("") },
  },
  "./src/services/FaxDirectory.ts": { FaxDirectory: {} },
  "./src/services/FaxMediaStore.ts": { FaxMediaStore: { store: async () => ({ url: DOC, fileName: "x.pdf" }) } },
};
const bundle = load(path.join(DIST, "src", "index.js"), overrides);
const { FaxRepository } = bundle.require("./src/repositories/FaxRepository.ts");
FaxRepository.assertOwnFaxLine = async () => {};
FaxRepository.carrier = overrides["./src/services/FaxCarrierService.ts"].FaxCarrierService;

const verify = (u) => {
  const x = new URL(u); const p = L.parseDirectPath(x.pathname);
  return L.verifyDirect({ uuid: p.uuid, type: p.type, file_name: p.file_name, exp: x.searchParams.get("exp") || undefined, sig: x.searchParams.get("sig") || undefined, env: process.env });
};
let pass = 0, fail = 0, secFail = 0;
const ok = (n, c, d, sec) => { console.log((c ? "  ok   " : "  FAIL ") + n.padEnd(66) + (d || "")); if (c) pass++; else { fail++; if (sec) secFail++; } };

(async () => {
  const user = { companyUuid: U, userUuid: "u-1" };
  const body = { from: "+15550100001", to: "+15550100002", mediaUrl: DOC, telnyx_details: { telnyx_api_key: "test-key-not-real", telnyx_fax_connection_id: "conn-test" }, pageCount: 1 };
  await FaxRepository.sendFax(body, user);
  const v = sentTo ? verify(sentTo) : { ok: false };
  ok("carrier URL carries a signature", Boolean(sentTo) && /[?&]sig=[0-9a-f]{64}/.test(sentTo), "", true);
  ok("carrier URL verifies (company, fax, file)", v.ok === true && v.signed === true, "", true);
  const exp = sentTo ? Number(new URL(sentTo).searchParams.get("exp")) : 0;
  const left = exp - Math.floor(Date.now() / 1000);
  ok("carrier URL lifetime <= 24 h and > 23 h", left <= 86400 && left > 82800, `(${Math.round(left / 3600)} h)`, true);
  ok("tampered carrier URL is refused", sentTo ? verify(sentTo.replace(/sig=./, (s) => s.slice(0, -1) + (s.slice(-1) === "0" ? "1" : "0"))).ok === false : false, "", true);
  ok("a resend with an old signed link gets a fresh one (one exp, one sig)", await (async () => {
    sentTo = null; await FaxRepository.sendFax(Object.assign({}, body, { mediaUrl: DOC + "?exp=1000000000&sig=" + "0".repeat(64) }), user);
    const q = sentTo ? new URL(sentTo).searchParams : new URLSearchParams();
    return q.getAll("sig").length === 1 && verify(sentTo).ok === true;
  })(), "", true);

  /* the controller's answers */
  const { FaxController } = bundle.require("./src/controllers/FaxController.ts");
  const rows = [{ faxId: "f1", storedMediaUrl: DOC, mediaUrl: "https://carrier.example.test/doc.pdf", createdAt: new Date() }];
  FaxRepository.faxList = async () => ({ limit: 10, currentPage: 1, total: 1, totalPages: 1, rows });
  FaxRepository.handleWebhook = async () => ({ fax: { faxId: "f2", storedMediaUrl: DOC, mediaUrl: "https://carrier.example.test/in.pdf" }, billing: { action: "none" } });
  const ctl = new FaxController();
  const answer = (fn, b) => new Promise((resolve) => {
    const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, send(x) { resolve(x); return this; }, json(x) { resolve(x); return this; } };
    fn({ body: b || {}, user, headers: {} }, res);
  });
  const listed = await answer(ctl.faxList);
  const r0 = listed && listed.data && listed.data.result && listed.data.result.rows && listed.data.result.rows[0];
  ok("fax list: our storedMediaUrl is signed and verifies", Boolean(r0) && verify(r0.storedMediaUrl).ok === true && verify(r0.storedMediaUrl).signed === true, "", true);
  ok("fax list: carrier mediaUrl left alone", Boolean(r0) && r0.mediaUrl === "https://carrier.example.test/doc.pdf");
  ok("fax list: stored row object not changed", rows[0].storedMediaUrl === DOC);
  const hooked = await answer(ctl.webhook);
  const f = hooked && hooked.data && hooked.data.result && hooked.data.result.fax;
  ok("webhook answer: our link signed, billing kept", Boolean(f) && verify(f.storedMediaUrl).signed === true && hooked.data.result.billing.action === "none", "", true);

  console.log(`sms-api-test (${EXPECT}) result: pass=${pass} fail=${fail} (security assertions failed: ${secFail})`);
  if (EXPECT === "patched") process.exit(fail ? 1 : 0);
  process.exit(secFail ? 0 : 1);
})().catch((e) => { console.log("sms-api-test threw:", e && e.message); process.exit(EXPECT === "patched" ? 1 : 0); });
