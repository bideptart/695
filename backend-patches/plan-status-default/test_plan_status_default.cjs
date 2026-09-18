/* Security + regression tests for plan-status-active-default. No database,
   no running server - this proves the validator's behaviour and guards
   against the source drifting away from what was tested, not against a live
   endpoint.

   Run from a default-api checkout that has "joi" installed (the app already
   depends on it), so this test uses the real library, not a reimplementation
   of it:
     DEFAULT_API_DIR=/path/to/default-api node test_plan_status_default.cjs
   Defaults to /home/ucaas/UCAAS/mcm-repos/default-api when the env var is
   unset, which is where this patch was authored and rehearsed. */
const fs = require("fs");
const path = require("path");
const assert = require("assert");

const apiDir = process.env.DEFAULT_API_DIR || "/home/ucaas/UCAAS/mcm-repos/default-api";
let Joi;
try {
  Joi = require(path.join(apiDir, "node_modules", "joi"));
} catch (e) {
  console.error(`Could not load "joi" from ${apiDir}/node_modules. Point DEFAULT_API_DIR at a default-api checkout with dependencies installed.`);
  throw e;
}

let n = 0;
const ok = (c, why) => {
  assert(c, why);
  n++;
};

/* ---------------------------------------------------------------- 1. the
   source has not drifted from what this file tests. Read straight off disk
   rather than trusting a stale note in a comment somewhere. */
const controllerSrc = fs.readFileSync(path.join(apiDir, "src/controllers/Admin/PlansController.ts"), "utf8");
ok(
  controllerSrc.includes('status: Joi.string().valid("A", "D").optional(),'),
  "PlansController.ts no longer declares status explicitly in the upsert validator - the schema below has drifted from source",
);

const modelSrc = fs.readFileSync(path.join(apiDir, "src/models/Plan.ts"), "utf8");
const statusBlock = modelSrc.slice(modelSrc.indexOf("status: {"), modelSrc.indexOf("status: {") + 900);
ok(statusBlock.includes('defaultValue: "A"'), "Plan.ts status column is no longer defaulted to A");
ok(!statusBlock.includes('defaultValue: "D"'), "Plan.ts status column regressed back to defaulting to D (Inactive)");

/* ------------------------------------------------- 2. the actual validator,
   copied verbatim from PlansController.ts's planSchema (the one Joi.object
   literally sent to .validate on every admin/plan/create and .../update
   call). Kept minimal on purpose: only the field this patch touches, plus
   .unknown(true) exactly as the real schema has it, so an attack on a
   sibling field is not this test's problem to catch. */
const schema = Joi.object({
  status: Joi.string().valid("A", "D").optional(),
}).unknown(true);

const validate = (payload) => schema.validate(payload, { abortEarly: false }).error;

/* ---- accepted: the two values the column, and the pricing page's status
   filter, actually understand. ---- */
ok(!validate({ status: "A" }), "status: 'A' must be accepted");
ok(!validate({ status: "D" }), "status: 'D' must be accepted");
ok(!validate({}), "an absent status must be accepted (defaults apply downstream)");

/* ---- rejected: everything a client could send instead of a clean 'A'/'D',
   whether by mistake or on purpose. A plan's sellability is not something a
   loosely-typed field should be able to slip past - "A;DROP TABLE" landing
   in a status column read straight back out by the pricing page and by
   Change plan is the kind of stored-injection surface this guards. ---- */
const rejected = [
  ["a SQL-flavoured string", "A'; DROP TABLE plans;--"],
  ["an array", ["A", "D"]],
  ["a NoSQL-operator-shaped object", { $ne: null }],
  ["a bare number", 1],
  ["lowercase", "a"],
  ["leading whitespace", " A"],
  ["trailing whitespace", "A "],
  ["an empty string", ""],
  ["explicit null", null],
  ["a long garbage string", "A".repeat(5000)],
  ["a third status value", "X"],
  ["a boolean", true],
];
for (const [label, value] of rejected) {
  ok(validate({ status: value }), `status ${label} (${JSON.stringify(value)}) must be rejected, not silently coerced or passed through`);
}

/* ---- the escape hatch the bug actually lived in: .unknown(true) must not
   swallow a bad status by treating it as some other unrecognised field once
   status itself is out of range. It should not be possible to "hide" an
   invalid status among a pile of legitimate extra fields either. ---- */
ok(
  validate({ status: "A;rm -rf", plan_name: "Starter", show_on_pricing: 1, sort_order: 0, some_future_field_nobody_declared_yet: "ok" }),
  "an invalid status must still be rejected even when it travels alongside a normal, otherwise-valid payload",
);

/* --------------------------------------------------------------- 5. the
   migration that carries this fix into a fresh install. The live database
   gets plan-status-default.sql; a machine built from scratch gets this. If
   they ever disagree, a new environment is born with the bug the live one
   no longer has. */
const migrationPath = path.join(apiDir, "migrations/20260917090000-plan-status-default-active.js");
ok(fs.existsSync(migrationPath), "the fresh-install migration 20260917090000-plan-status-default-active.js is missing");
const migrationSrc = fs.readFileSync(migrationPath, "utf8");
const upBody = migrationSrc.slice(migrationSrc.indexOf("async up("), migrationSrc.indexOf("async down("));
const downBody = migrationSrc.slice(migrationSrc.indexOf("async down("));
ok(upBody.includes('defaultValue: "A"'), "the migration's up() must set the plans.status default to A");
ok(downBody.includes('defaultValue: "D"'), "the migration's down() must put the plans.status default back to D");

const sqlPath = path.join(__dirname, "plan-status-default.sql");
const sqlSrc = fs.readFileSync(sqlPath, "utf8");
ok(/DEFAULT\s+'A'/i.test(sqlSrc), "plan-status-default.sql must set the column default to 'A'");
ok(!/UPDATE\s+`?plans`?/i.test(sqlSrc), "plan-status-default.sql must not UPDATE any existing row - a deliberately deactivated plan stays deactivated");

/* ------------------------------------------------------------ 6. the dist
   patch script itself: it edits compiled JavaScript on a live host, so its
   mechanics are worth proving rather than trusting. Everything below runs
   against throwaway fixtures built from the script's own anchors - no dist,
   no host, no network. */
const os = require("os");
const { spawnSync } = require("child_process");

const patchScript = path.join(__dirname, "patch_plan_status_default.py");
ok(fs.existsSync(patchScript), "patch_plan_status_default.py is missing from this directory");
const patchSrc = fs.readFileSync(patchScript, "utf8");
const lit = (name) => {
  const m = patchSrc.match(new RegExp(`${name} = '''([\\s\\S]*?)'''`));
  assert(m, `could not read the ${name} anchor out of patch_plan_status_default.py`);
  return m[1];
};
const MODEL_OLD = lit("MODEL_OLD");
const MODEL_NEW = lit("MODEL_NEW");
const CONTROLLER_OLD = lit("CONTROLLER_OLD");
const CONTROLLER_NEW = lit("CONTROLLER_NEW");

/* The compiled anchors must say the same thing the TypeScript source says.
   This is the join between the two halves of the fix: the dist patch is only
   correct as long as it produces what a real build of this source would. */
ok(MODEL_NEW.includes('defaultValue: "A",') && !MODEL_NEW.includes('defaultValue: "D",'), "the model anchor's replacement must default status to A");
ok(MODEL_OLD.includes('defaultValue: "D",'), "the model anchor must match the OLD, unpatched compiled output");
ok(
  CONTROLLER_NEW.includes('status: joi_1.default.string().valid("A", "D").optional(),'),
  "the controller anchor's replacement must be the compiled form of the source's status: Joi.string().valid(\"A\", \"D\").optional()",
);

const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "plan-status-fixture-"));
const fixture = (root) => {
  fs.mkdirSync(path.join(root, "models"), { recursive: true });
  fs.mkdirSync(path.join(root, "controllers/Admin"), { recursive: true });
  fs.writeFileSync(path.join(root, "models/Plan.js"), `"use strict";\nconst m = {\n${MODEL_OLD}\n};\nmodule.exports = m;\n`);
  fs.writeFileSync(path.join(root, "controllers/Admin/PlansController.js"), `"use strict";\nconst joi_1 = { default: null };\nconst s = {\n${CONTROLLER_OLD}\n};\nmodule.exports = s;\n`);
  return root;
};
const runPatch = (args) => spawnSync("python3", [patchScript, ...args], { encoding: "utf8" });

const okRoot = fixture(path.join(fixtureRoot, "clean"));
let r = runPatch(["--check", okRoot]);
ok(r.status === 0 && /anchor matched once/.test(r.stdout), "--check must report both anchors matching exactly once on a clean dist");
ok(!fs.readFileSync(path.join(okRoot, "models/Plan.js"), "utf8").includes("plan-status-active-default"), "--check must not write anything");

r = runPatch([okRoot]);
ok(r.status === 0 && /PATCHED/.test(r.stdout), "a normal run must patch both files");
ok(fs.readFileSync(path.join(okRoot, "models/Plan.js"), "utf8").includes('defaultValue: "A",'), "the patched model file must carry defaultValue A");
ok(fs.readdirSync(path.join(okRoot, "models")).some((f) => f.startsWith("Plan.js.bak-plan-status-default-")), "a backup must be left beside every file the patch writes");
for (const rel of ["models/Plan.js", "controllers/Admin/PlansController.js"]) {
  ok(spawnSync(process.execPath, ["--check", path.join(okRoot, rel)]).status === 0, `patched ${rel} must still parse as JavaScript`);
}

r = runPatch([okRoot]);
ok(r.status === 0 && /SKIP/.test(r.stdout) && !/PATCHED/.test(r.stdout), "a second run must be a no-op, not a double edit");

/* Drift in the SECOND file must leave the FIRST one untouched - a half-applied
   patch on a live host is worse than a refused one. */
const driftRoot = fixture(path.join(fixtureRoot, "drift"));
const ctrlPath = path.join(driftRoot, "controllers/Admin/PlansController.js");
fs.writeFileSync(ctrlPath, fs.readFileSync(ctrlPath, "utf8").replace("credits: joi_1.default.number().min(0).optional(),", "credits: joi_1.default.number().min(0).allow(null).optional(),"));
r = runPatch([driftRoot]);
ok(r.status !== 0 && /ABORT/.test(r.stdout + r.stderr), "a drifted anchor must abort loudly, not silently do nothing useful");
ok(!fs.readFileSync(path.join(driftRoot, "models/Plan.js"), "utf8").includes("plan-status-active-default"), "an abort on the second file must leave the first file unpatched");

fs.rmSync(fixtureRoot, { recursive: true, force: true });

console.log(`${n} assertions passed`);
