/* The back office's unit tests, in one command: `npm run test`.
 *
 * Each suite tests a pure module - no React, no browser, no network - the way
 * the suites in this folder always have: the module is bundled with esbuild
 * into one CommonJS file and the test requires that.
 *
 * What is different here is WHEN it is bundled. The older suites keep their
 * bundle in the repository (`*.build.cjs`), and a bundle kept that way tests
 * the source as it was on the day somebody last remembered to rebuild it: the
 * ones that came with this folder are bundles of modules that are not in this
 * tree at all. So this runner builds every bundle fresh, into tests/build/
 * (not kept in the repository), and then runs the suites against them. What
 * is tested is the source as it stands.
 *
 * EVERY `tests/*-test.cjs` IS RUN, so a suite somebody adds is run without
 * being listed anywhere - except the ones named in STALE below: they came
 * with the folder and test bundles of modules that are not in this tree
 * (session policy, permissions, honest figures and the rest of another
 * branch's console), so there is nothing here for them to test.
 *
 * A suite says how it went in its last line - "N passed, M failed" - and by
 * its exit code. A suite that does neither counts as broken.
 */
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const OUT = path.join(__dirname, "build");

/* bundle name -> source module: built as tests/build/<name>.cjs. */
const BUNDLES = {
  "plan-schema": "src/components/Plans/schema.ts",
  "plan-form": "src/lib/planForm.ts",
  "plan-state": "src/lib/planState.ts",
  "plan-change": "src/lib/planChange.ts",
  "addon-plan-table": "src/lib/addonPlanTable.ts",
  "addon-grants": "src/lib/addonGrants.ts",
  "addon-state": "src/lib/addonState.ts",
  "addon-grid": "src/lib/addonGrid.ts",
  "leave-guard": "src/lib/leaveGuard.ts",
  "unsaved-tabs": "src/lib/unsavedTabs.ts",
};

/* Suites of modules that are not in this tree. */
const STALE = new Set([
  "company-stats-test.cjs",
  "customers-test.cjs",
  "honest-figures-test.cjs",
  "micros-test.cjs",
  "people-access-test.cjs",
  "permissions-test.cjs",
  "pricing-test.cjs",
  "reauth-test.cjs",
  "series-test.cjs",
  "session-policy-test.cjs",
]);

const SUITES = fs
  .readdirSync(__dirname)
  .filter((name) => name.endsWith("-test.cjs") && !STALE.has(name))
  .sort();

let esbuild;
try {
  esbuild = require("esbuild");
} catch (error) {
  console.error("esbuild is not installed here (it comes with vite). Run `npm ci` in admin-portal first.");
  process.exit(2);
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
for (const [name, source] of Object.entries(BUNDLES)) {
  if (!fs.existsSync(path.join(ROOT, source))) {
    console.error(`${source} is listed to be bundled and is not there.`);
    process.exit(2);
  }
  try {
    esbuild.buildSync({
      entryPoints: [path.join(ROOT, source)],
      outfile: path.join(OUT, `${name}.cjs`),
      bundle: true,
      format: "cjs",
      platform: "node",
      logLevel: "silent",
      alias: { "@": path.join(ROOT, "src") },
    });
  } catch (error) {
    console.error(`could not bundle ${source}:\n${error.message}`);
    process.exit(2);
  }
}

let passed = 0;
let failed = 0;
const broken = [];
for (const suite of SUITES) {
  console.log(`\n${suite}`);
  const run = spawnSync(process.execPath, [path.join(__dirname, suite)], { encoding: "utf8" });
  const output = `${run.stdout || ""}${run.stderr || ""}`;
  /* Passing lines are counted, failing lines are printed. */
  const lines = output.split("\n");
  for (const line of lines) {
    if (/^\s+PASS\s/.test(line)) continue;
    if (line.trim() !== "") console.log(line);
  }
  const tally = output.match(/(\d+) passed, (\d+) failed/);
  if (!tally) {
    broken.push(`${suite} did not report a tally (exit ${run.status})`);
    continue;
  }
  passed += Number(tally[1]);
  failed += Number(tally[2]);
  if (run.status !== 0 && Number(tally[2]) === 0) broken.push(`${suite} exited ${run.status}`);
}

console.log(`\n${SUITES.length} suites: ${passed} passed, ${failed} failed${broken.length ? `, ${broken.length} broken` : ""}`);
for (const line of broken) console.log(`  BROKEN  ${line}`);
process.exit(failed || broken.length ? 1 : 0);
