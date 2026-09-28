#!/usr/bin/env node
/* Behavioural check for helpers/auditDiff.ts.
 *
 * There is no test runner wired into this repo, so this is a self-contained
 * script rather than a spec file. Run it after a build, or against a one-file
 * transpile:
 *
 *   npx tsc src/helpers/auditDiff.ts --outDir /tmp/adtest --module commonjs --target es2019
 *   node scripts/verify-audit-diff.js /tmp/adtest/auditDiff.js
 *
 * With no argument it looks for the built file in dist/.
 *
 * THE FIRST CASE IS A CONTROL AND IT MATTERS. If a change that obviously moved
 * does NOT show up, the module did not load properly and every "no change"
 * result below it is meaningless rather than reassuring. Three separate wrong
 * conclusions were reached on this platform in one day by trusting a negative
 * whose probe was broken; this file refuses to do that quietly.
 */
const path = process.argv[2] || require("path").join(__dirname, "..", "dist", "helpers", "auditDiff.js");
const { diffFields } = require(path);

let pass = 0, fail = 0;
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function t(name, got, want) {
    if (eq(got, want)) { pass++; console.log("  PASS", name); }
    else { fail++; console.log("  FAIL", name, "\n    got ", JSON.stringify(got), "\n    want", JSON.stringify(want)); }
}

console.log("CONTROL - must detect an obvious change, or nothing below means anything:");
t("real change is detected",
    diffFields({ retain_days: 30 }, { retain_days: 90 }, ["retain_days"]),
    { retain_days: { from: 30, to: 90 } });

console.log("behaviour:");
t("no change -> null", diffFields({ retain_days: 30 }, { retain_days: 30 }, ["retain_days"]), null);
t("null vs undefined is NOT a change", diffFields({ a: null }, {}, ["a"]), null);
t("new record: unset -> value", diffFields(null, { retain_days: 90 }, ["retain_days"]), { retain_days: { from: null, to: 90 } });
t("cleared: value -> unset", diffFields({ retain_days: 90 }, { retain_days: null }, ["retain_days"]), { retain_days: { from: 90, to: null } });
t("fields not listed are ignored", diffFields({ secret: "x" }, { secret: "y" }, ["retain_days"]), null);
t("multiple fields, only movers reported", diffFields({ a: 1, b: 2 }, { a: 1, b: 3 }, ["a", "b"]), { b: { from: 2, to: 3 } });
t("both sides null -> null", diffFields(null, null, ["a"]), null);
/* false and 0 are real values. Treating them as "unset" is the classic bug in
   this shape of code and would silently drop legal_hold going true -> false. */
t("false is a real value, not unset", diffFields({ legal_hold: true }, { legal_hold: false }, ["legal_hold"]), { legal_hold: { from: true, to: false } });
t("zero is a real value, not unset", diffFields({ n: 0 }, { n: 5 }, ["n"]), { n: { from: 0, to: 5 } });

console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
