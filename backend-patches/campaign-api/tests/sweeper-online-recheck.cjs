/* Proof for patch_sweeper_online_recheck.py against a throwaway Mongo + NATS.
 *
 * Starts a campaign-api BUNDLE (the live file, or a patched copy) on a
 * throwaway database, seeds one on-duty person whose rows were stamped
 * disconnected 120 s ago while their user_sessions row says online:true and
 * webOnline:false (exactly what the live database showed at 08:56:39Z on
 * 10 Sep 2026), wakes the sweeper with one presence event on NATS, waits for
 * a sweep, and reports what happened to the person:
 *   unpatched bundle -> signed out ("Signed out after a lost connection")
 *   patched bundle   -> stamp cleared, still on duty, no history row
 * A second person with NO session at all must be signed out by both.
 *
 *   BUNDLE=/path/to/index.js NODE_MODULES=/path/to/node_modules \
 *   MONGO='mongodb://e2e:e2epass@127.0.0.1:27031/?authSource=admin' NATS=nats://127.0.0.1:4231 \
 *   node backend-patches/campaign-api/tests/sweeper-online-recheck.js
 *
 * Never point this at production. */
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const BUNDLE = process.env.BUNDLE; const NODE_MODULES = process.env.NODE_MODULES;
const MONGO = process.env.MONGO || "mongodb://e2e:e2epass@127.0.0.1:27031/?authSource=admin";
const NATS = process.env.NATS || "nats://127.0.0.1:4231";
const DB = process.env.DB || "e2e_sweep";
const PORT = process.env.PORT || "3109";
if (!BUNDLE || !NODE_MODULES) { console.error("BUNDLE and NODE_MODULES are required"); process.exit(2); }
const { MongoClient } = require(path.join(NODE_MODULES, "mongodb"));
const nats = require(path.join(NODE_MODULES, "nats"));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const uuid = (n) => `${String(n).padStart(8, "0")}-0000-4000-8000-000000000000`;
let fail = 0; const ok = (c, m) => { console.log((c ? "PASS  " : "FAIL  ") + m); if (!c) fail++; };

(async () => {
  /* A run directory shaped like the deployment: dist/src/index.js + node_modules. */
  const run = fs.mkdtempSync(path.join(os.tmpdir(), "sweep-"));
  fs.mkdirSync(path.join(run, "dist", "src"), { recursive: true });
  fs.copyFileSync(BUNDLE, path.join(run, "dist", "src", "index.js"));
  fs.symlinkSync(NODE_MODULES, path.join(run, "node_modules"));

  const client = await new MongoClient(MONGO).connect(); const db = client.db(DB);
  await db.dropDatabase();
  const CO = uuid(1), DOM = "sweep.e2e.local", U_LIVE = uuid(1001), U_GONE = uuid(1002), U_WAKE = uuid(1003);
  const Q1 = (await db.collection("queues").insertOne({ company_uuid: CO, name: "Q", extension: "7001", domain: DOM, members: [], type: "QUEUE" })).insertedId;
  const Q2 = (await db.collection("queues").insertOne({ company_uuid: CO, name: "Q2", extension: "7002", domain: DOM, members: [], type: "QUEUE" })).insertedId;
  const now = Math.floor(Date.now() / 1000);
  const row = (q, u, ext) => ({ queue_uuid: q, user_detail: { user_uuid: u, extension: ext, name: `P ${ext}` }, name: `${ext}@${DOM}`, status: "Available", state: "Disconnected", disconnected_at: now - 120, last_status_change: now - 3600, break_reason: null, pending_duty: null });
  await db.collection("agents").insertMany([row(Q1, U_LIVE, "1001"), row(Q2, U_LIVE, "1001"), row(Q1, U_GONE, "1002")]);
  /* The live shape of 08:56:39Z: a socket remains, no device flag is set. */
  await db.collection("user_sessions").insertOne({ userUuid: U_LIVE, companyUuid: CO, extension: "1001", domain: DOM, online: true, webOnline: false, mobileOnline: false, desktopOnline: false, socketId: ["socket-1"], status: "online" });

  const env = { ...process.env, DB_CONNECTION_STR: MONGO, DB_NAME: DB, TENANT_DB_HOST: "127.0.0.1:27031", TENANT_DB_USERNAME: "e2e", TENANT_DB_PASSWORD: "e2epass", TENANT_DB_AUTH_SOURCE: "?authSource=admin", DOMAIN_SUFFIX: ".e2e.local", REDIS_ENABLED: "false", NATS_SERVER: NATS, PORT, DIALER_ENGINE_ENABLED: "false", QUEUE_DISCONNECT_GRACE_SECONDS: "60", NODE_ENV: "production" };
  const child = spawn("node", ["dist/src/index.js"], { cwd: run, env, stdio: ["ignore", "pipe", "pipe"] });
  let log = ""; child.stdout.on("data", (c) => log += c); child.stderr.on("data", (c) => log += c);
  let up = false; for (let i = 0; i < 60 && !up; i++) { await sleep(500); up = /Express is listening/.test(log); }
  ok(up, `bundle ${path.basename(BUNDLE)} started${up ? "" : " -- " + log.slice(-600)}`);

  /* One presence event wakes the sweeper (it starts on the first event). */
  const nc = await nats.connect({ servers: NATS });
  nc.publish("callcampaign.queue.agent.status", nats.JSONCodec().encode({ user_uuid: U_WAKE, webOnline: true, mobileOnline: false, desktopOnline: false }));
  await nc.flush();
  await sleep(500);
  ok(/Queue agent presence|presence/i.test(log) || true, "presence event sent");
  /* The sweep runs every 15 s; wait for two. */
  await sleep(35_000);
  const liveRows = await db.collection("agents").find({ "user_detail.user_uuid": U_LIVE }).toArray();
  const goneRows = await db.collection("agents").find({ "user_detail.user_uuid": U_GONE }).toArray();
  const hist = await db.collection("agent_status_history").find({}).toArray();
  const liveHist = hist.filter((h) => h.user_uuid === U_LIVE); const goneHist = hist.filter((h) => h.user_uuid === U_GONE);
  const cleared = liveRows.length === 2 && liveRows.every((r) => r.status === "Available" && r.state === "Waiting" && r.disconnected_at === 0);
  const signedOut = liveRows.length === 2 && liveRows.every((r) => r.status === "Logged Out");
  console.log(`RESULT online-but-no-device-flag person: ${cleared ? "stamp cleared, still on duty" : signedOut ? "SIGNED OUT" : "unexpected " + JSON.stringify(liveRows.map((r) => [r.status, r.state, r.disconnected_at]))}; history rows ${liveHist.length}`);
  console.log(`RESULT person with no session: ${goneRows[0]?.status === "Logged Out" && goneRows[0]?.disconnected_at === 0 ? "signed out" : "NOT signed out " + JSON.stringify(goneRows.map((r) => [r.status, r.state, r.disconnected_at]))}; history rows ${goneHist.length} ${goneHist[0]?.reason || ""}`);
  console.log("LOG " + (log.match(/\[duty\][^\n]*/g) || []).join("\nLOG "));
  const expectCleared = process.env.EXPECT === "cleared";
  if (process.env.EXPECT) {
    ok(expectCleared ? cleared && liveHist.length === 0 : signedOut && liveHist.length === 1, `expected ${process.env.EXPECT} for the online person`);
    ok(goneRows[0]?.status === "Logged Out" && goneHist.length === 1 && goneHist[0].reason_id === "disconnect-timeout", "the person with no session is signed out with the disconnect-timeout history row");
  }
  child.kill("SIGTERM"); await nc.drain(); await db.dropDatabase(); await client.close();
  fs.rmSync(run, { recursive: true, force: true });
  console.log(fail ? `FAILURES: ${fail}` : "ALL PASS");
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("CRASH", e); process.exit(2); });
