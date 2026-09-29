/* Drives the REAL patched AuditLogService.js (via the real patcher, applied
 * to a fresh copy of the pristine live-181 bytes) against a stubbed model
 * whose create() can be made to reject - see tests/lib/harness.cjs and
 * tests/scenario-runner.cjs, which each scenario runs in its own process
 * (this package's report/enforce switch is read once at module load, so a
 * shared process with require-cache tricks would not exercise it honestly).
 *
 * Run: node audit-write-failclosed.test.cjs
 */
"use strict";
const path = require("path");
const { spawnSync } = require("child_process");

const RUNNER = path.join(__dirname, "scenario-runner.cjs");

const SCENARIOS = [
    "report-fail",
    "enforce-throw",
    "recordOrRefuse-enforce-503",
    "recordOrRefuse-report-passthrough",
    "fire-and-forget-no-crash",
    "success-path-unchanged",
    "coverage-uncovered-guard",
    "control-unpatched",
];

let totalPass = 0, totalFail = 0, scenariosFailed = [];

for (const name of SCENARIOS) {
    console.log("");
    console.log("== " + name + " ==");
    const result = spawnSync(process.execPath, [RUNNER, name], { encoding: "utf8" });
    const out = (result.stdout || "") + (result.stderr || "");
    console.log(out.trim());
    const passMatches = out.match(/^PASS /gm) || [];
    const failMatches = out.match(/^FAIL /gm) || [];
    totalPass += passMatches.length;
    totalFail += failMatches.length;
    if (result.status !== 0 || failMatches.length > 0) {
        scenariosFailed.push(name);
    }
}

console.log("");
console.log("================================================================");
console.log("checks: " + totalPass + " passed, " + totalFail + " failed");
if (scenariosFailed.length) {
    console.log("FAILING SCENARIOS: " + scenariosFailed.join(", "));
    console.log("FAIL");
    process.exit(1);
} else {
    console.log("ALL PASS");
    process.exit(0);
}
