#!/usr/bin/env node
/* Does esl-manager answer callcenter.park.lots? (read-only self-check)

     node nats_park_lots_probe.cjs <esl-manager .env> <esl-manager node_modules>

   Sends the same request socket-api sends for the Parked strip, for a tenant
   that does not exist (park4-selftest.invalid), so the answer is an empty lot
   and nothing about any real tenant is read. The NATS address is read from
   the .env file's SERVER line and never printed. Exit 0 when esl-manager
   answers {response: {ok: true, ...}}. */
"use strict";
const fs = require("fs");
const path = require("path");

const [envFile, nodeModules] = process.argv.slice(2);
if (!envFile || !nodeModules) {
  console.error("usage: nats_park_lots_probe.cjs <.env> <node_modules>");
  process.exit(2);
}
const line = fs
  .readFileSync(envFile, "utf8")
  .split(/\r?\n/)
  .find((l) => /^\s*SERVER\s*=/.test(l));
const server = line ? line.replace(/^\s*SERVER\s*=\s*/, "").replace(/^["']|["']$/g, "").trim() : "";
if (!server) {
  console.log("park.lots probe: no SERVER in the .env");
  process.exit(1);
}
const { connect, JSONCodec } = require(path.join(path.resolve(nodeModules), "nats"));
(async () => {
  const jc = JSONCodec();
  let nc;
  try {
    nc = await connect({ servers: server, timeout: 5000 });
    const msg = await nc.request("callcenter.park.lots", jc.encode({ type: "park-lots", domain: "park4-selftest.invalid" }), {
      timeout: 8000,
    });
    const reply = jc.decode(msg.data);
    const r = (reply && reply.response) || {};
    console.log(`park.lots probe: ok=${r.ok} lot=${r.lot} rows=${Array.isArray(r.rows) ? r.rows.length : "?"}`);
    await nc.close();
    process.exit(r.ok === true ? 0 : 1);
  } catch (err) {
    console.log(`park.lots probe: no answer (${(err && err.code) || (err && err.message) || err})`);
    try {
      if (nc) await nc.close();
    } catch (_) {}
    process.exit(1);
  }
})();
