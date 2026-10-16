#!/usr/bin/env node
/* MCM_MEDIA_SIGNED_LINKS_V1 - a signed link's `sig` never reaches a request log.
 *
 * Mounts the service's REAL request logger from a dist COPY (default-api
 * middlewares/Logger.js; sms-api and video-api middleware/Logger.ts out of the
 * webpack bundle via wp-harness) in front of a stub route, in a throwaway
 * container whose only writable path is a tmpfs at <dist>/../logs. A request
 * carries a signed link in its query string and the answer carries signed
 * links in every form a log may see them: plain, HTML-escaped (&amp;),
 * JSON-unicode-escaped (&) and percent-encoded (%26 / %3F). The log file
 * is then read back: no 64-hex signature may be in it; `exp` stays readable.
 *
 * usage: log-redaction-test.cjs <default-api|sms-api|video-api> <dist copy> --expect patched|unpatched
 *   unpatched: at least one signature must be visible (the gap is real) - exit 0 then.
 */
const fs = require("fs");
const path = require("path");
const http = require("http");
const crypto = require("crypto");
const SVC = process.argv[2];
const DIST = path.resolve(process.argv[3]);
const EXPECT = process.argv[process.argv.indexOf("--expect") + 1] || "patched";
const express = require("express");

const SIG = crypto.randomBytes(32).toString("hex"); // a made-up signature for this run
const EXP = String(Math.floor(Date.now() / 1000) + 3600);
const U = "00000000-0000-4000-8000-000000000000";
const base = `http://127.0.0.1:3000/api/media/direct/${U}`;
const answer = {
  plain: `${base}/video_recording/mcmprobe_1.webm?exp=${EXP}&sig=${SIG}`,
  html: `<a href="${base}/fax/mcmprobe.pdf?exp=${EXP}&amp;sig=${SIG}">`,
  unicode: `${base}/fax/mcmprobe.pdf?exp=${EXP}\\u0026sig=${SIG}`,
  encoded: encodeURIComponent(`${base}/fax/mcmprobe.pdf?exp=${EXP}&sig=${SIG}`),
  firstParam: `${base}/fax/mcmprobe.pdf?sig=${SIG}&exp=${EXP}`,
};

let Logger, logDir;
if (SVC === "default-api") {
  Logger = require(path.join(DIST, "middlewares/Logger.js")).default;
  logDir = path.join(DIST, "..", "logs");
} else {
  const { load } = require("./wp-harness.cjs");
  const b = load(path.join(DIST, "src", "index.js"), {});
  Logger = b.require("./src/middleware/Logger.ts").default;
  logDir = path.join(DIST, "..", "logs");
}
const app = express();
app.use(express.json());
app.use(Logger);
app.all("*", (req, res) => res.status(200).json({ success: true, data: { result: answer } }));
const server = app.listen(0, "127.0.0.1", async () => {
  const port = server.address().port;
  const body = JSON.stringify({ mediaUrl: answer.plain, note: answer.html });
  await new Promise((resolve) => {
    const r = http.request({ host: "127.0.0.1", port, method: "POST", path: `/api/media/direct/${U}/fax/mcmprobe.pdf?exp=${EXP}&sig=${SIG}`, headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body), host: "695api.example.test" } }, (res) => { res.resume(); res.on("end", resolve); });
    r.on("error", resolve); r.end(body);
  });
  await new Promise((r) => setTimeout(r, 400)); // video-api appends asynchronously
  server.close();
  const files = fs.existsSync(logDir) ? fs.readdirSync(logDir).filter((f) => /^requests-/.test(f)) : [];
  const text = files.map((f) => fs.readFileSync(path.join(logDir, f), "utf8")).join("\n");
  const forms = ["plain", "html", "unicode", "encoded", "firstParam"];
  let pass = 0, fail = 0;
  const ok = (n, c) => { console.log((c ? "  ok   " : "  FAIL ") + n); c ? pass++ : fail++; };
  ok(`${SVC}: the request log was written`, text.length > 0 && text.indexOf("Request:") !== -1);
  ok(`${SVC}: no signature anywhere in the log (query string + ${forms.length} answer forms)`, text.length > 0 && text.indexOf(SIG) === -1);
  ok(`${SVC}: the masked form is there`, text.indexOf("sig=*****") !== -1 || text.indexOf("sig%3D*****") !== -1);
  ok(`${SVC}: exp left readable (not a secret)`, text.indexOf(EXP) !== -1);
  const visible = (text.split(SIG).length - 1);
  console.log(`log-redaction-test ${SVC} (${EXPECT}) result: pass=${pass} fail=${fail} (signatures visible in the log: ${visible})`);
  if (EXPECT === "patched") process.exit(fail ? 1 : 0);
  process.exit(visible > 0 ? 0 : 1);
});
