"use strict";
/* The live dist now CARRIES this kit (installed 28 Oct 2026). Tests that need
   the ORIGINAL default-api code read, for each file, the oldest
   <file>.bak-licensing-<STAMP> beside it (the pre-kit original the apply kept),
   or the file itself when it was never patched. Read only. */
const fs = require("fs");
const path = require("path");
const SOURCE = process.env.LICENSING_SOURCE_DIST || "/var/www/prod/default-api/dist";

function pristinePath(rel) {
  const full = path.join(SOURCE, rel);
  const dir = path.dirname(full);
  const base = path.basename(full);
  let baks = [];
  try { baks = fs.readdirSync(dir).filter((f) => /^\d{8}T\d{6}Z$/.test(f.slice(`${base}.bak-licensing-`.length)) && f.startsWith(`${base}.bak-licensing-`)).sort(); } catch (e) { baks = []; }
  return baks.length ? path.join(dir, baks[0]) : full;
}
const pristineText = (rel) => fs.readFileSync(pristinePath(rel), "utf8");
function copyPristine(dir, files) {
  for (const f of files) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.copyFileSync(pristinePath(f), path.join(dir, f));
  }
}
module.exports = { SOURCE, pristinePath, pristineText, copyPristine };
