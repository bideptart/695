/* The type check, as a gate that can be passed: `npm run typecheck`.
 *
 * `tsc --noEmit -p tsconfig.app.json` has never been clean on this code: the
 * source came under version control on 2 Oct 2026 with 39 errors in it, in
 * files most of which carry `//@ts-nocheck` for the rest. A gate that is red
 * from the first day stops nothing - people stop reading it.
 *
 * So the errors that were there are written down (typecheck-known.txt, one
 * line per error: the file and the error's code, then the message after a #
 * for whoever reads the list), and this fails when a file has MORE errors of
 * a code than the list gives it. Line numbers are not kept: they move. Nor is
 * the message compared: tsc prints the members of a type in an order that
 * changes from run to run, so the same error does not always read the same.
 * Fixing a known error is always allowed; when one is fixed this says which
 * line of the list can go.
 *
 *   node tests/typecheck.cjs             the gate
 *   node tests/typecheck.cjs --write     rewrite the list from what tsc says now
 *                                        (only ever to take fixed errors out)
 */
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const KNOWN = path.join(__dirname, "typecheck-known.txt");
const WRITE = process.argv.includes("--write");
const unknown = process.argv.slice(2).filter((arg) => arg !== "--write");
if (unknown.length) {
  console.error(`unknown argument: ${unknown.join(" ")}`);
  process.exit(2);
}

const tsc = path.join(ROOT, "node_modules", "typescript", "bin", "tsc");
if (!fs.existsSync(tsc)) {
  console.error("typescript is not installed here. Run `npm ci` in admin-portal first.");
  process.exit(2);
}
const run = spawnSync(process.execPath, [tsc, "--noEmit", "-p", "tsconfig.app.json", "--pretty", "false"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const output = `${run.stdout || ""}${run.stderr || ""}`;

/* "src/a.tsx(12,5): error TS2322: Type 'x' is not ..." -> key "src/a.tsx TS2322"
   Continuation lines (indented) belong to the error above and are left out. */
const errors = [];
for (const line of output.split("\n")) {
  const match = line.match(/^(.+?)\((\d+),(\d+)\): error (TS\d+): (.*)$/);
  if (match) errors.push({ key: `${match[1].replace(/\\/g, "/")} ${match[4]}`, message: match[5].trim(), at: `${match[1]}(${match[2]},${match[3]})` });
}
if (run.status !== 0 && !errors.length) {
  console.error("tsc failed without reporting an error this could read:\n" + output.slice(0, 2000));
  process.exit(2);
}

if (WRITE) {
  /* One line per error: the same error twice in a file is two lines. */
  const lines = errors.map((error) => `${error.key}  # ${error.message.slice(0, 160)}`).sort();
  fs.writeFileSync(KNOWN, lines.join("\n") + (lines.length ? "\n" : ""));
  console.log(`wrote ${lines.length} known errors to ${path.relative(ROOT, KNOWN)}`);
  process.exit(0);
}

const known = fs.existsSync(KNOWN)
  ? fs.readFileSync(KNOWN, "utf8").split("\n").map((line) => line.split("#")[0].trim()).filter(Boolean)
  : [];
/* Counted per file and code: one more error of a known kind in a known file
   is a new error. */
const count = (list) => list.reduce((map, key) => map.set(key, (map.get(key) || 0) + 1), new Map());
const knownCount = count(known);
const nowCount = count(errors.map((error) => error.key));

const fresh = [];
const seen = new Map();
for (const error of errors) {
  const n = (seen.get(error.key) || 0) + 1;
  seen.set(error.key, n);
  if (n > (knownCount.get(error.key) || 0)) fresh.push(error);
}
const fixed = [];
for (const [key, n] of knownCount) {
  const left = nowCount.get(key) || 0;
  for (let i = left; i < n; i++) fixed.push(key);
}

for (const error of fresh) console.log(`NEW   ${error.at}: ${error.key.split(" ")[1]} ${error.message}`);
for (const key of fixed) console.log(`FIXED ${key}   (take it out of tests/typecheck-known.txt)`);
console.log(`type check: ${errors.length} error${errors.length === 1 ? "" : "s"}, ${errors.length - fresh.length} known, ${fresh.length} new${fixed.length ? `, ${fixed.length} of the known ones are fixed` : ""}`);
process.exit(fresh.length ? 1 : 0);
