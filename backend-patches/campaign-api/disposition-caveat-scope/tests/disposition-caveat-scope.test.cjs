#!/usr/bin/env node
/* CC-18 — tests for mcm:disposition-caveat-scope:v1.
 *
 *   node disposition-caveat-scope.test.cjs <patched-bundle.js> [<unpatched-bundle.js>]
 *
 * The code under test is LIFTED OUT OF THE BUNDLE, never retyped: the module is
 * pulled from its webpack eval("...") string and the real exported
 * queueWrapupSummary is called, with the tenant database stubbed so the
 * aggregation returns groups this file controls.
 *
 * The second argument is the before/after control. Without it, a pass no longer
 * proves the assertions can see the defect at all — an assertion that passes
 * against BOTH bundles is testing nothing. Those cases are skipped loudly rather
 * than counted, so a one-argument run cannot look like a full one.
 *
 * Honest limit, stated here rather than buried: the `named` accumulator is a
 * MongoDB expression. This suite proves it is present, well-formed, and sent to
 * the driver in the pipeline, and it proves every JavaScript decision that hangs
 * off the number it returns. It does NOT prove MongoDB evaluates it as intended
 * — that needs a database connection, which this work was not given. The
 * count-affected script in the CC-13 patch is the read-only way to settle it.
 */
"use strict";

const fs = require("fs");
const vm = require("vm");
const path = require("path");

const MODULE_KEY = "./src/services/dispositionReads.ts";
const MARK = "mcm:disposition-caveat-scope:v1";
const MARK_READS = "mcm:disposition-reads:v1";
const MARK_AGENT = "mcm:disposition-agent-name:v1";

let passed = 0;
let failed = 0;
let skipped = 0;

function check(label, condition, detail) {
  if (condition) {
    passed += 1;
    console.log("  PASS  " + label);
  } else {
    failed += 1;
    console.log("  FAIL  " + label + (detail ? "\n          " + detail : ""));
  }
}

function skip(label, why) {
  skipped += 1;
  console.log("  SKIP  " + label + "  (" + why + ")");
}

/* --- lifting the module out of the bundle --------------------------------- */

function extractModule(bundleText) {
  const key = '/***/ "' + MODULE_KEY + '"';
  const at = bundleText.indexOf(key);
  if (at === -1) throw new Error("module " + MODULE_KEY + " is not in this bundle");
  const evalAt = bundleText.indexOf("eval(", at);
  if (evalAt === -1) throw new Error("no eval() after the module banner");
  // The argument is a single JSON string literal. Walk it so an escaped quote
  // inside the source cannot end it early.
  let i = bundleText.indexOf('"', evalAt);
  const start = i;
  i += 1;
  for (;;) {
    const c = bundleText[i];
    if (c === undefined) throw new Error("unterminated string literal");
    if (c === "\\") { i += 2; continue; }
    if (c === '"') break;
    i += 1;
  }
  return JSON.parse(bundleText.slice(start, i + 1));
}

function loadModule(moduleSource) {
  const captured = { pipelines: [] };
  const stubs = {
    mongoose: {
      Types: { ObjectId: function (v) { return { _id: String(v), toString: () => String(v) }; } },
    },
    "./src/config/DatabaseManager.ts": {
      default: { getInstance: () => ({ getMainDB: async () => ({ models: {} }) }) },
    },
    "./src/repositories/BaseTenantRepository.ts": {
      BaseTenantRepository: {
        getTenantDBFromUser: async () => ({
          models: {
            call_notes_with_disposition: {
              aggregate: async (pipeline) => {
                captured.pipelines.push(pipeline);
                return captured.groups || [];
              },
            },
          },
        }),
      },
    },
    "./src/base/ResponseModel.ts": {
      ResponseModel: function (payload) { Object.assign(this, payload); },
    },
  };

  const exportsObj = {};
  const sandbox = {
    exports: exportsObj,
    module: { exports: exportsObj },
    console: { warn: () => {}, log: () => {}, error: () => {} },
    Date, JSON, Math, Number, String, Array, Object, Set, Map, RegExp, Error,
    __webpack_require__: (spec) => {
      // Webpack rewrites the request to a bare key; the /*! ... */ comment is
      // stripped by the time the module runs, so match on what is left.
      const key = String(spec);
      if (stubs[key]) return stubs[key];
      throw new Error("no stub for module " + key);
    },
  };
  sandbox.global = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(moduleSource, sandbox, { filename: MODULE_KEY });
  return { exports: exportsObj, captured };
}

/* --- driving the real function -------------------------------------------- */

async function callSummary(mod, groups, body) {
  mod.captured.groups = groups;
  mod.captured.pipelines.length = 0;
  let status = null;
  let payload = null;
  const response = {
    status(code) { status = code; return this; },
    send(model) { payload = model; return this; },
  };
  const request = {
    user: { company_uuid: "co-1" },
    body: body || {},
  };
  await mod.exports.queueWrapupSummary(request, response);
  return { status, payload, result: payload && payload.data && payload.data.result };
}

/** One aggregation group as the pipeline would return it. */
function group(opts) {
  return {
    _id: {
      queue: opts.queue || "queue-a",
      code: opts.code || "Interested",
      extension: opts.extension || "1001",
    },
    count: opts.count === undefined ? 1 : opts.count,
    last_at: new Date("2026-09-20T00:00:00.000Z"),
    timed: opts.timed || 0,
    wrap_seconds_total: opts.wrap_seconds_total || 0,
    named: opts.named === undefined ? 0 : opts.named,
  };
}

const AGENT_CAVEAT = (list) =>
  (list || []).filter((c) => /identified by extension only/.test(c));

/* --- the accumulator, as it is sent to the driver -------------------------- */

function namedAccumulator(pipeline) {
  const stage = (pipeline || []).find((s) => s && s.$group);
  return stage && stage.$group ? stage.$group.named : undefined;
}

/* --- main ------------------------------------------------------------------ */

async function main() {
  const patchedPath = process.argv[2];
  const unpatchedPath = process.argv[3];

  if (!patchedPath) {
    console.error("usage: disposition-caveat-scope.test.cjs <patched-bundle.js> [<unpatched-bundle.js>]");
    process.exit(2);
  }

  const patchedText = fs.readFileSync(patchedPath, "utf8");
  const patched = loadModule(extractModule(patchedText));

  console.log("patched bundle  : " + path.basename(patchedPath));
  console.log("control bundle  : " + (unpatchedPath ? path.basename(unpatchedPath) : "NONE GIVEN"));
  console.log("");

  /* --- 1. the harness genuinely reaches the real function ---------------- */
  console.log("Controls — the harness reaches the code, so a pass means something");
  {
    const bad = await callSummary(patched, [], { from: "not-a-date" });
    check("CONTROL a malformed date range is refused 422 by the real validator",
      bad.status === 422, "status was " + bad.status);

    const noCompany = { status: null, payload: null };
    const res = {
      status(c) { noCompany.status = c; return this; },
      send(m) { noCompany.payload = m; return this; },
    };
    await patched.exports.queueWrapupSummary({ user: {}, body: {} }, res);
    check("CONTROL a session with no company is refused 422",
      noCompany.status === 422, "status was " + noCompany.status);

    const okRun = await callSummary(patched, [group({ count: 2, named: 2 })], {});
    check("CONTROL a good request answers 200 with a result",
      okRun.status === 200 && !!okRun.result, "status was " + okRun.status);
  }

  /* --- 2. the accumulator actually reaches MongoDB ----------------------- */
  console.log("\nThe accumulator is really in the pipeline sent to the driver");
  {
    const run = await callSummary(patched, [group({})], {});
    const acc = namedAccumulator(run && patched.captured.pipelines[0]);
    check("the $group carries a `named` accumulator", !!acc,
      "pipeline $group keys: " + JSON.stringify(Object.keys(
        (patched.captured.pipelines[0] || []).find((s) => s && s.$group)?.$group || {})));
    check("it is a $sum of a $cond, so it counts rows rather than summing a field",
      !!acc && !!acc.$sum && !!acc.$sum.$cond,
      "accumulator was " + JSON.stringify(acc));
    const cond = acc && acc.$sum && acc.$sum.$cond;
    const and = cond && cond[0] && cond[0].$and;
    check("it requires disposition.fullName to be of type string",
      !!and && JSON.stringify(and).indexOf('{"$type":"$disposition.fullName"}') !== -1,
      "condition was " + JSON.stringify(cond));
    check("it also requires the trimmed value to be non-empty",
      !!and && JSON.stringify(and).indexOf("$trim") !== -1,
      "condition was " + JSON.stringify(cond));
    check("it contributes 1 or 0, never a duration",
      !!cond && cond[1] === 1 && cond[2] === 0,
      "branches were " + JSON.stringify(cond && cond.slice(1)));
  }

  /* --- 3. the caveat decision, which is the point of the patch ----------- */
  console.log("\nThe caveat is emitted only when the counted rows show it");
  {
    const none = await callSummary(patched, [], {});
    check("no rows at all -> no agent-name caveat, and no crash",
      AGENT_CAVEAT(none.result.caveats).length === 0,
      JSON.stringify(none.result.caveats));

    const allUnnamed = await callSummary(patched, [group({ count: 3, named: 0 })], {});
    const cAll = AGENT_CAVEAT(allUnnamed.result.caveats);
    check("every row unnamed -> the caveat fires", cAll.length === 1,
      JSON.stringify(allUnnamed.result.caveats));
    check("...and it says 3 of 3, rather than asserting it of all rows blindly",
      cAll.length === 1 && /\b3 of 3\b/.test(cAll[0]), cAll[0]);

    const mixed = await callSummary(patched, [
      group({ extension: "1001", count: 2, named: 2 }),
      group({ extension: "1002", count: 1, named: 0 }),
    ], {});
    const cMix = AGENT_CAVEAT(mixed.result.caveats);
    check("some named, some not -> the caveat fires", cMix.length === 1,
      JSON.stringify(mixed.result.caveats));
    check("...and it counts only the unnamed ones: 1 of 3",
      cMix.length === 1 && /\b1 of 3\b/.test(cMix[0]), cMix[0]);

    const allNamed = await callSummary(patched, [
      group({ extension: "1001", count: 2, named: 2 }),
      group({ extension: "1002", count: 4, named: 4 }),
    ], {});
    check("EVERY row named -> the caveat is SILENT (this is the whole change)",
      AGENT_CAVEAT(allNamed.result.caveats).length === 0,
      JSON.stringify(allNamed.result.caveats));
  }

  /* --- 4. the number is exposed so the claim can be checked -------------- */
  console.log("\ntotals.named_rows lets a reader verify the sentence");
  {
    const mixed = await callSummary(patched, [
      group({ extension: "1001", count: 2, named: 2 }),
      group({ extension: "1002", count: 5, named: 1 }),
    ], {});
    check("named_rows is reported", mixed.result.totals.named_rows === 3,
      "named_rows was " + mixed.result.totals.named_rows);
    check("rows is unchanged and still counts every row",
      mixed.result.totals.rows === 7, "rows was " + mixed.result.totals.rows);
    check("the caveat's arithmetic matches totals (7 - 3 = 4 of 7)",
      /\b4 of 7\b/.test(AGENT_CAVEAT(mixed.result.caveats)[0] || ""),
      AGENT_CAVEAT(mixed.result.caveats)[0]);
  }

  /* --- 5. the neighbours this patch must not disturb --------------------- */
  console.log("\nThe two caveats either side of it still behave");
  {
    const untimed = await callSummary(patched, [group({ count: 3, timed: 0, named: 3 })], {});
    check("rows but none timed -> the wrap-duration caveat still fires",
      (untimed.result.caveats || []).some((c) => /No wrap-up durations/.test(c)),
      JSON.stringify(untimed.result.caveats));

    const timed = await callSummary(patched, [
      group({ count: 3, timed: 3, wrap_seconds_total: 30, named: 3 }),
    ], {});
    check("rows that ARE timed -> that caveat stays silent",
      !(timed.result.caveats || []).some((c) => /No wrap-up durations/.test(c)),
      JSON.stringify(timed.result.caveats));
    check("...and avg_wrap_seconds is a number, not null, so timing still works",
      timed.result.queues[0].codes[0].avg_wrap_seconds === 10,
      String(timed.result.queues[0].codes[0].avg_wrap_seconds));

    const many = [];
    for (let i = 0; i < 501; i += 1) many.push(group({ extension: "e" + i, named: 1 }));
    const truncated = await callSummary(patched, many, {});
    check("more than MAX_ROWS groups -> the truncation caveat still fires",
      (truncated.result.caveats || []).some((c) => /cut off/.test(c)),
      JSON.stringify(truncated.result.caveats));
    check("...and truncated is reported true", truncated.result.truncated === true);
  }

  /* --- 6. before/after: can these assertions see the defect? ------------- */
  console.log("\nBefore/after — the same assertions against the UNPATCHED bundle");
  if (!unpatchedPath) {
    skip("unpatched: all rows named -> the caveat fires anyway (the defect)", "no control bundle given");
    skip("unpatched: totals has no named_rows", "no control bundle given");
    skip("unpatched: the $group has no `named` accumulator", "no control bundle given");
  } else {
    const unpatchedText = fs.readFileSync(unpatchedPath, "utf8");
    const unpatched = loadModule(extractModule(unpatchedText));

    const allNamed = await callSummary(unpatched, [
      group({ extension: "1001", count: 2, named: 2 }),
      group({ extension: "1002", count: 4, named: 4 }),
    ], {});
    check("UNPATCHED: every row named and the caveat STILL fires — the defect is visible",
      AGENT_CAVEAT(allNamed.result.caveats).length === 1,
      JSON.stringify(allNamed.result.caveats));

    const none = await callSummary(unpatched, [], {});
    check("UNPATCHED: it fires even with zero rows counted",
      AGENT_CAVEAT(none.result.caveats).length === 1,
      JSON.stringify(none.result.caveats));

    check("UNPATCHED: totals carries no named_rows",
      allNamed.result.totals.named_rows === undefined,
      "named_rows was " + allNamed.result.totals.named_rows);

    const acc = namedAccumulator(unpatched.captured.pipelines[0]);
    check("UNPATCHED: the $group has no `named` accumulator", acc === undefined,
      "accumulator was " + JSON.stringify(acc));

    check("UNPATCHED: the wrap-duration caveat behaves the same in both, so the diff is specific",
      (await callSummary(unpatched, [group({ count: 3, timed: 0 })], {}))
        .result.caveats.some((c) => /No wrap-up durations/.test(c)));
  }

  /* --- 7. markers, and other builders' work left alone ------------------- */
  console.log("\nMarkers");
  {
    check("the patched bundle carries the marker exactly once",
      (patchedText.match(new RegExp(MARK, "g")) || []).length === 1);
    if (!unpatchedPath) {
      skip("the unpatched bundle does not carry the marker", "no control bundle given");
      skip("CC-3 and CC-13 markers are untouched by this patch", "no control bundle given");
    } else {
      const unpatchedText = fs.readFileSync(unpatchedPath, "utf8");
      check("the unpatched bundle does not carry it",
        unpatchedText.indexOf(MARK) === -1);
      const count = (t, m) => (t.match(new RegExp(m, "g")) || []).length;
      check("CC-3's marker count is identical in both bundles",
        count(patchedText, MARK_READS) === count(unpatchedText, MARK_READS) &&
        count(patchedText, MARK_READS) > 0,
        MARK_READS + ": " + count(unpatchedText, MARK_READS) + " -> " + count(patchedText, MARK_READS));
      check("CC-13's marker count is identical in both bundles",
        count(patchedText, MARK_AGENT) === count(unpatchedText, MARK_AGENT) &&
        count(patchedText, MARK_AGENT) > 0,
        MARK_AGENT + ": " + count(unpatchedText, MARK_AGENT) + " -> " + count(patchedText, MARK_AGENT));
    }
  }

  console.log("\n" + "-".repeat(64));
  console.log("passed " + passed + "   failed " + failed + "   skipped " + skipped);
  if (skipped) {
    console.log("NOT A FULL RUN: " + skipped + " before/after check(s) skipped. Pass the "
      + "unpatched bundle as the second argument.");
  }
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error("HARNESS ERROR (not a test failure):", e && e.stack || e);
  process.exit(2);
});
