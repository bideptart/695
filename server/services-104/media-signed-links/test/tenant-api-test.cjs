#!/usr/bin/env node
/* MCM_MEDIA_SIGNED_LINKS_V1 - Part 2 F (phantom success) on a tenant-api dist COPY.
 * The REAL IvrFilesController with the repository stubbed: a failed insert
 * (repository returns null) must not answer 200.
 * usage: tenant-api-test.cjs <dist copy> --expect patched|unpatched */
const path = require("path");
const Module = require("module");
const DIST = path.resolve(process.argv[2]);
const EXPECT = process.argv[process.argv.indexOf("--expect") + 1] || "patched";
let next = null;
const abs = require.resolve(path.join(DIST, "repositories/IvrFilesRepository.js"));
const m = new Module(abs); m.filename = abs; m.loaded = true;
m.exports = { IvrFilesRepository: { createGreeting: async () => next } };
require.cache[abs] = m;
const { IvrFilesController } = require(path.join(DIST, "controllers/IvrFilesController.js"));
const ctl = new IvrFilesController();
const call = () => new Promise((resolve) => {
  const res = { statusCode: 0, status(c) { this.statusCode = c; return this; }, send(b) { resolve({ status: this.statusCode, body: b }); return this; }, json(b) { return this.send(b); } };
  ctl.createGreeting({ tenantDbName: "tenant_test", user: { userUuid: "u-1" }, body: { name: "G", filename: "a.mp3", type: "greeting" } }, res);
});
(async () => {
  let pass = 0, fail = 0;
  const ok = (n, c, d) => { console.log((c ? "  ok   " : "  FAIL ") + n.padEnd(52) + d); c ? pass++ : fail++; };
  next = null; let r = await call();
  ok("insert failed (null) -> not 200", r.status !== 200 && r.status >= 400, `-> ${r.status}`);
  ok("  ...and says it was not saved", JSON.stringify(r.body).indexOf("could not be saved") !== -1 || EXPECT !== "patched", "");
  next = { uuid: "g-1" }; r = await call();
  ok("insert ok -> 200 success", r.status === 200 && JSON.stringify(r.body).indexOf("successfully") !== -1, `-> ${r.status}`);
  console.log(`tenant-api-test (${EXPECT}) result: pass=${pass} fail=${fail}`);
  if (EXPECT === "patched") process.exit(fail ? 1 : 0);
  process.exit(fail ? 0 : 1);
})();
