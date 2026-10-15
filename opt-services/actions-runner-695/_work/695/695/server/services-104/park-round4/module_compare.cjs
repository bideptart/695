#!/usr/bin/env node
/* Is a fresh esl-manager build the same code as the running one, module for module?

     node module_compare.cjs <built lib/index.js> <running lib/index.js> [--expect Name,Name]

   webpack's production bundle is a map {id: function(e,n,t){...}, ...}. Module
   ids and the minifier's short names depend on the build (directory, and the
   character counts of the whole file), so a byte compare is useless. Each
   module is re-minified on its own with terser (same compress + mangle for
   both sides, comments dropped, numbers masked), which makes two modules
   with the same code print the same text however they were named. Modules are
   labelled by what they export (CallController, ParkController ...).

   Exit 0 when every module matches, or when exactly the modules named in
   --expect differ or are new (and nothing else). Exit 1 otherwise, listing them. */
const fs = require("fs");
const path = require("path");
const terserPath = process.env.TERSER || "/opt/esl-manager/node_modules/terser";
const { minify } = require(terserPath);

const SPLIT = /(?<=[{,])(\d{1,4}):(?=function\(|\(e|e=>|\(\)=>|\(e,n)/;

function modules(file) {
  const parts = fs.readFileSync(file, "utf8").split(SPLIT);
  const out = [];
  for (let i = 2; i < parts.length; i += 2) out.push(parts[i]);
  return out;
}

function label(body) {
  /* every name the module exports: n.CallController=void 0, n.fsServer=... */
  const names = new Set();
  for (const m of body.matchAll(/\bn\.([A-Za-z_$][\w$]*)=(?=n\.|void 0)/g)) names.add(m[1]);
  for (const m of body.matchAll(/Object\.defineProperty\(n,"([A-Za-z_$][\w$]*)",\{enumerable/g)) names.add(m[1]);
  if (names.size) return Array.from(names).sort().join("/");
  const s = /"([A-Za-z_][\w.-]{3,40})"/.exec(body);
  return s ? `~${s[1]}` : `#${body.length}`;
}

async function canon(body) {
  /* the split leaves a trailing "," or "}" that belongs to the map: try a
     few trims until the module parses as one expression. */
  for (let cut = 0; cut < 4; cut++) {
    const code = body.slice(0, body.length - cut).replace(/(^|[^\w$.])([A-Za-z_$]{1,2})\((\d{1,5})\)/g, "$1$2(0)").replace(/\}\((\d{1,5})\)/g, "}(0)");
    try {
      const r = await minify(`__m=(${code});`, { compress: { passes: 2 }, mangle: true, format: { comments: false } });
      if (r.code) return r.code.replace(/\b\d{1,4}\b/g, "N");
    } catch (_) { /* try a shorter cut */ }
  }
  return null;
}

async function table(file) {
  const rows = [];
  for (const body of modules(file)) {
    const c = await canon(body);
    rows.push({ name: label(body), code: c === null ? `RAW:${body.replace(/\d+/g, "N")}` : c });
  }
  return rows;
}

(async () => {
  const [built, running, flag, list] = process.argv.slice(2);
  if (!built || !running) { console.error("usage: module_compare.cjs <built> <running> [--expect A,B]"); process.exit(2); }
  const expect = flag === "--expect" && list ? list.split(",").filter(Boolean) : [];
  const a = await table(built), b = await table(running);
  const bag = new Map();
  for (const r of b) bag.set(r.code, (bag.get(r.code) || 0) + 1);
  const onlyBuilt = [];
  for (const r of a) {
    const n = bag.get(r.code) || 0;
    if (n > 0) bag.set(r.code, n - 1); else onlyBuilt.push(r.name);
  }
  const onlyRunning = [];
  const left = new Map(bag);
  for (const r of b) { const n = left.get(r.code) || 0; if (n > 0) { onlyRunning.push(r.name); left.set(r.code, n - 1); } }
  const same = a.length - onlyBuilt.length;
  console.log(`modules: built ${a.length}, running ${b.length}, identical ${same}`);
  if (onlyBuilt.length) console.log(`  differ (new build):   ${onlyBuilt.join(", ")}`);
  if (onlyRunning.length) console.log(`  differ (running one): ${onlyRunning.join(", ")}`);
  const diff = new Set([...onlyBuilt, ...onlyRunning]);
  const hit = (labelText, name) => labelText.split("/").includes(name);
  const ok =
    [...diff].every((d) => expect.some((n) => hit(d, n))) && expect.every((n) => [...diff].some((d) => hit(d, n)));
  if (!expect.length && !diff.size) { console.log("RESULT: same code, module for module"); process.exit(0); }
  if (ok) { console.log(`RESULT: only the expected module(s) differ: ${expect.join(", ")}`); process.exit(0); }
  console.log(`RESULT: MISMATCH (expected to differ: ${expect.join(", ") || "none"})`);
  process.exit(1);
})();
