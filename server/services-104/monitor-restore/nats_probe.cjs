"use strict";
/* MCM_MONITOR_RESTORE_V1 - ask the LIVE callcenter.monitor responder a request
   it must refuse before touching the switch ({mode:"listen"} with no domain),
   and print what came back. Never rings anyone, never prints the NATS address.
     node nats_probe.cjs /opt/esl-manager
   exit 0 = our responder answered (marker present)
   exit 3 = nobody answers callcenter.monitor
   exit 4 = something else answered (no marker)
   exit 2 = could not connect / no SERVER in .env */
const path = require("path");
const app = process.argv[2] || "/opt/esl-manager";
const need = (m) => require(require.resolve(m, { paths: [app] }));

(async () => {
  const env = need("dotenv").parse(require("fs").readFileSync(path.join(app, ".env")));
  if (!env.SERVER) { console.log("probe: no SERVER in " + app + "/.env"); process.exit(2); }
  const { connect, JSONCodec } = need("nats");
  const jc = JSONCodec();
  let nc;
  try {
    nc = await connect({ servers: env.SERVER, timeout: 4000, reconnect: false });
  } catch (e) {
    console.log("probe: could not connect to NATS (" + ((e && e.code) || "error") + ")");
    process.exit(2);
  }
  let code = 0;
  try {
    const msg = await nc.request("callcenter.monitor", jc.encode({ mode: "listen", type: "call-monitor", probe: "MCM_MONITOR_RESTORE_V1" }), { timeout: 4000 });
    const body = jc.decode(msg.data);
    const r = (body && body.response) || body || {};
    console.log("probe: answered ok=" + r.ok + " error=" + JSON.stringify(r.error || "") + " marker=" + (r.marker || "none"));
    code = r.marker === "MCM_MONITOR_RESTORE_V1" ? 0 : 4;
  } catch (e) {
    const what = String((e && (e.code || e.message)) || e);
    console.log("probe: no answer on callcenter.monitor (" + what + ")");
    code = 3;
  }
  await nc.close().catch(() => {});
  process.exit(code);
})();
