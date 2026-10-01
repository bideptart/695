#!/usr/bin/env python3
"""D19 second half: the PATCHED validation module (real joi), and the inserted retry-after block with fakes.

The validation half loads the real patched module out of the patched bundle. The
save half runs the inserted text in isolation - it does NOT prove the text sits
at the right point of callNoteDispositionSave; the harness and an auditor's
drive of the real save flow cover that.

    python3 behaviour_test_disposition_b.py <reference-bundle.js> <dir holding campaign-api node_modules>
"""
import importlib.util, json, os, re, shutil, subprocess, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
bundle, nm = sys.argv[1], sys.argv[2]
work = tempfile.mkdtemp(); b = os.path.join(work, "i.js"); shutil.copy(bundle, b)
for p in ("patch_disposition_outcome.py", "patch_disposition_outcome_b.py"):
    r = subprocess.run([sys.executable, os.path.join(HERE, p), "--apply", b], capture_output=True, text=True); assert "applied" in r.stdout, r.stdout
text = open(b, encoding="utf-8").read(); i = 0; mods = {}
while True:
    i = text.find('eval("', i)
    if i < 0: break
    j = i + 6; buf = []
    while j < len(text):
        c = text[j]
        if c == "\\": buf.append(text[j:j+2]); j += 2; continue
        if c == '"': break
        buf.append(c); j += 1
    m = json.loads('"' + "".join(buf) + '"'); i = j
    src = re.search(r"sourceURL=webpack://[^/]+/(.*?)\?", m)
    if src: mods[src.group(1)] = m
key = next(k for k in mods if k.endswith("src/schemas/Disposition.ts"))
spec = importlib.util.spec_from_file_location("pb", os.path.join(HERE, "patch_disposition_outcome_b.py")); pb = importlib.util.module_from_spec(spec); spec.loader.exec_module(pb)
js = """
const path = require("path"); const assert = require("assert");
const NM = path.join(%s, "node_modules"); const real = (n) => require(require.resolve(n, { paths: [NM] }));
const MODS = %s; const cache = {};
const __webpack_require__ = (id) => { if (!id.startsWith("./")) return real(id); if (cache[id]) return cache[id].exports; const m = cache[id] = { exports: {} }; new Function("module", "exports", "__webpack_require__", MODS[id]).call(m.exports, m, m.exports, __webpack_require__); return m.exports; };
const v = __webpack_require__(%s).createDispositionValidation;
const base = { disposition: { name: "Busy" }, dispositionType: "AGENT" };
const ok = (o) => !v.validate(o).error;
assert.ok(ok({ ...base, outcome: { schedulesCallback: true, retryAfter: { period: 2, unit: "hr" } } })); console.log("ok   validation accepts schedulesCallback and retryAfter {2, hr}");
assert.ok(ok({ ...base, outcome: { retryAfter: null } })); assert.ok(ok(base)); console.log("ok   control: retryAfter null, and no outcome at all, still accepted");
assert.ok(!ok({ ...base, outcome: { retryAfter: { period: 2, unit: "fortnight" } } })); assert.ok(!ok({ ...base, outcome: { retryAfter: { period: 0, unit: "hr" } } })); assert.ok(!ok({ ...base, outcome: { explode: true } })); console.log("ok   a bad unit, a zero period and an unknown key are all refused");

// the inserted save block, with fakes
const mongoose_1 = { Types: { ObjectId: { isValid: (x) => /^[a-f0-9]{24}$/.test(String(x)) } } };
const run = async (outcome, requestData, status) => { const calls = []; const tenantDB = { models: { campaign_number: { updateOne: async (q, u) => { calls.push({ q, u }); return { modifiedCount: status === "SCHEDULED" ? 1 : 0 }; } } } }; const outcomeName = "Busy"; const log = console.log; console.log = () => {};
%s
  console.log = log; return calls; };
(async () => {
  const id = "64b64b64b64b64b64b64b64b";
  let c = await run({ retryAfter: { period: 2, unit: "hr" } }, { campaignNumberId: id }, "SCHEDULED");
  assert.strictEqual(c.length, 1); assert.deepStrictEqual(c[0].q, { _id: id, requestStatus: "SCHEDULED" }); const ms = c[0].u.$set.startExecutionDate - Date.now(); assert.ok(ms > 7190000 && ms < 7210000); console.log("ok   retry after 2 hours: the waiting lead's next attempt moves two hours out");
  c = await run({ retryAfter: { period: 2, unit: "hr" }, endsLead: true }, { campaignNumberId: id }, "SCHEDULED"); assert.strictEqual(c.length, 0); console.log("ok   control: an outcome that ENDS the lead never reschedules it");
  c = await run({ retryAfter: { period: 2, unit: "hr" } }, { campaignNumberId: id, callbackScheduledDate: "2026-09-25T16:00:00Z" }, "SCHEDULED"); assert.strictEqual(c.length, 0); console.log("ok   control: a callback the agent just booked is not overridden");
  c = await run({ retryAfter: null }, { campaignNumberId: id }, "SCHEDULED"); assert.strictEqual(c.length, 0); c = await run({ retryAfter: { period: 2, unit: "hr" } }, { campaignNumberId: "junk" }, "SCHEDULED"); assert.strictEqual(c.length, 0); console.log("ok   control: no retryAfter, or a junk lead id, touches nothing");
  console.log("7 behaviour checks passed");
})().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
""" % (json.dumps(nm), json.dumps(mods), json.dumps(key), pb.SAVE_INSERT.replace("const retryAfter", "const retryAfter"))
f = os.path.join(work, "t.js"); open(f, "w").write(js)
r = subprocess.run(["node", f]); shutil.rmtree(work, ignore_errors=True); sys.exit(r.returncode)
