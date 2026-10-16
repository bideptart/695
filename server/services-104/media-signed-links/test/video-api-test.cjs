#!/usr/bin/env node
/* MCM_MEDIA_SIGNED_LINKS_V1 - video-api signer test on a dist COPY (webpack bundle).
 * The REAL MeetingRepository module, models and axios stubbed. Proves both
 * places that build a recording link (meeting detail, admin meeting list) hand
 * out a link the default-api verifier accepts (video_recording, <= 2 h), and
 * that the size probe (HEAD) uses the signed link. Negative control: the
 * unpatched bundle builds unsigned links.
 * usage: video-api-test.cjs <dist copy> --expect patched|unpatched */
const path = require("path");
const crypto = require("crypto");
const { load } = require("./wp-harness.cjs");
const L = require(path.join(__dirname, "..", "lib", "mediaLinkToken.js"));
const DIST = path.resolve(process.argv[2]);
const EXPECT = process.argv[process.argv.indexOf("--expect") + 1] || "patched";
process.env.MEDIA_LINK_SECRET = crypto.randomBytes(32).toString("hex");
process.env.MAIN_API_URL = "http://127.0.0.1:3000";

const U = "00000000-0000-4000-8000-000000000000";
const VID = "mcmprobe-room_1760600000000.webm";
const heads = [];
const axiosStub = { head: async (u) => { heads.push(u); return { headers: { "content-length": "1234" } }; }, get: async (u) => { heads.push(u); return { headers: {} }; }, post: async () => ({ data: {} }) };
axiosStub.default = axiosStub; axiosStub.__esModule = true;
const chain = (v) => { const c = { lean: async () => v, select() { return c; }, sort() { return c; }, skip() { return c; }, limit() { return c; }, exec: async () => v, then: (a, b) => Promise.resolve(v).then(a, b) }; return c; };
const anyModel = (v) => new Proxy({}, { get: (t, k) => (k === "__esModule" ? false : k === "then" ? undefined : () => chain(v)) });
const meeting = { meetingId: "m-mcmprobe", companyId: U, video_recordings: [{ _id: "r1", name: VID, companyId: U }] };
const overrides = {
  axios: axiosStub,
  "./src/models/MeetingModel.ts": { Meeting: { aggregate: async (pipeline) => (JSON.stringify(pipeline).indexOf("$facet") !== -1 ? [{ totalCount: [{ total: 1 }], data: [JSON.parse(JSON.stringify(meeting))] }] : [JSON.parse(JSON.stringify(meeting))]), find: () => chain([]), findOne: () => chain(null), countDocuments: async () => 1 } },
  "./src/models/MeetingInviteModel.ts": { MeetingInvite: anyModel([]) },
  "./src/models/VideoRecordingModel.ts": { VideoRecording: anyModel([]) },
  "./src/models/CalendarModel.ts": { Calendar: anyModel([]) },
  "./src/models/SharedVideoModel.ts": { SharedVideo: anyModel([]) },
  "./src/controllers/NatsController.ts": { NatsController: new Proxy({}, { get: () => async () => ({}) }) },
};
const bundle = load(path.join(DIST, "src", "index.js"), overrides);
const { MeetingRepository } = bundle.require("./src/repositories/MeetingRepository.ts");
const verify = (u) => {
  const x = new URL(u); const p = L.parseDirectPath(x.pathname);
  return L.verifyDirect({ uuid: p.uuid, type: p.type, file_name: p.file_name, exp: x.searchParams.get("exp") || undefined, sig: x.searchParams.get("sig") || undefined, env: process.env });
};
let pass = 0, fail = 0, secFail = 0;
const ok = (n, c, d, sec) => { console.log((c ? "  ok   " : "  FAIL ") + n.padEnd(62) + (d || "")); if (c) pass++; else { fail++; if (sec) secFail++; } };
const life = (u) => Number(new URL(u).searchParams.get("exp")) - Math.floor(Date.now() / 1000);

(async () => {
  const detail = await MeetingRepository.getMeetingDetail({}, { meetingId: "m-mcmprobe" });
  const fu = detail && detail[0] && detail[0].video_recordings[0].fileUrl;
  ok("meeting detail: recording link signed and verifies", Boolean(fu) && verify(fu).signed === true, "", true);
  ok("meeting detail: lifetime <= 2 h", Boolean(fu) && life(fu) <= 7200 && life(fu) > 7000, fu ? `(${life(fu)} s)` : "", true);
  ok("meeting detail: size probe used the signed link", heads.length > 0 && heads[0] === fu, "", true);
  heads.length = 0;
  let list = null;
  try { list = await MeetingRepository.listingMeetingAdmin({ company_uuid: U, page: 1, limit: 10, listType: "all" }, {}, { companyUuid: U, userId: "u-1" }); } catch (e) { list = { error: e.message }; }
  const rows = list && (list.data || list.rows || list.meetings || (list.result && list.result.data));
  const flat = JSON.stringify(list || {});
  const m = flat.match(/"fileUrlRecording":"([^"]+)"/);
  const lu = m ? JSON.parse('"' + m[1] + '"') : null;
  ok("admin meeting list: recording link signed and verifies", Boolean(lu) && verify(lu).signed === true, lu ? "" : ` (list answer: ${flat.slice(0, 80)})`, true);
  ok("admin meeting list: size probe used the signed link", Boolean(lu) && heads.indexOf(lu) !== -1, "", true);
  ok("type in the signed link is video_recording", Boolean(lu) && L.parseDirectPath(new URL(lu).pathname).type === "video_recording");
  void rows;
  console.log(`video-api-test (${EXPECT}) result: pass=${pass} fail=${fail} (security assertions failed: ${secFail})`);
  if (EXPECT === "patched") process.exit(fail ? 1 : 0);
  process.exit(secFail ? 0 : 1);
})().catch((e) => { console.log("video-api-test threw:", e && e.message); process.exit(EXPECT === "patched" ? 1 : 0); });
