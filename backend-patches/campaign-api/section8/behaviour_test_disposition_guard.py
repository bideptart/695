#!/usr/bin/env python3
"""Prove the security fix: a short number does nothing, a full one ends only its own rows.

Runs the guarded block lifted OUT OF THE PATCHED BUNDLE, with fakes for the
database, so what is tested is the text that would run on 181.

    python3 behaviour_test_disposition_guard.py <bundle> <dir with campaign-api node_modules>
"""
import json, os, re, shutil, subprocess, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
bundle = sys.argv[1]
work = tempfile.mkdtemp(); b = os.path.join(work, "i.js"); shutil.copy(bundle, b)
r = subprocess.run([sys.executable, os.path.join(HERE, "patch_disposition_outcome_guard.py"), "--apply", b], capture_output=True, text=True)
assert "applied" in r.stdout, r.stdout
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
    s = re.search(r"sourceURL=webpack://[^/]+/(.*?)\?", m)
    if s: mods[s.group(1)] = m
mod = mods[next(k for k in mods if k.endswith("CallNotesWithDispositionRepository.ts"))]
start = mod.index("/* MCM_DISPOSITION_OUTCOME_GUARD")
end = mod.index("catch (outcomeError)")
block = mod[start:end]
block = block[:block.rindex("}")]          # drop the try's closing brace
js = """
const assert = require("assert");
const log = []; const origLog = console.log; console.log = (m) => log.push(String(m));
let ROWS = [];
const run = async (contactPhone, outcomeFlags, rows) => {
  ROWS = rows; log.length = 0;
  const updated = [];
  const CampaignNumberModelForOutcome = {
    find: () => ({ select: () => ({ limit: (n) => ({ lean: async () => ROWS.slice(0, n) }) }) }),
    updateMany: async (q) => { updated.push(q); return { modifiedCount: q._id.$in.length }; },
  };
  // the real block looks the disposition up and reads its outcome off the row
  const DispositionModel = { findOne: () => ({ select: () => ({ lean: async () => ({ outcome: outcomeFlags }) }) }) };
  const tenantDB = { models: { campaign_number: CampaignNumberModelForOutcome, Disposition: DispositionModel } };
  const userData = { company_uuid: "co-1" };
  const requestData = { contactPhone, campaignNumberId: "x" };
  const outcomeName = "Do not call again";
  const phoneDigits = String(requestData?.contactPhone || "").replace(/\\D/g, "");
  const mongoose_1 = { Types: { ObjectId: { isValid: (x) => /^[a-f0-9]{24}$/.test(String(x)) } } };
  const DncRepository_1 = { DncRepository: { addNumberToDnc: async () => true } };
  const __webpack_require__ = () => DncRepository_1;
  %s
  return { updated, log: log.slice() };
};
(async () => {
  const many = Array.from({ length: 250 }, (_, n) => ({ _id: "id" + n }));
  let r = await run("7", { endsLead: true }, many);
  assert.strictEqual(r.updated.length, 0, "a single digit must end NOTHING");
  assert.ok(r.log.some((l) => /only 1 digit/.test(l)), "and must say why");
  assert.ok(!r.log.some((l) => /\\b7\\b/.test(l.replace(/\\*\\*\\*\\d+/, ""))), "and must not print the raw number");
  origLog("ok   THE ATTACK: contactPhone \\"7\\" now ends 0 rows and logs why  ->", r.log[0].slice(0, 96));
  r = await run("+1 (212) 555-1000", { endsLead: true }, [{ _id: "a" }, { _id: "b" }]);
  assert.strictEqual(r.updated.length, 1);
  assert.deepStrictEqual(r.updated[0]._id.$in, ["a", "b"], "a real number still ends its own rows");
  origLog("ok   control: a full number still ends its own 2 rows");
  r = await run("2125551000", { endsLead: true }, many);
  assert.strictEqual(r.updated[0]._id.$in.length, 100, "capped at 100");
  assert.ok(r.log.some((l) => /matched more than 100/.test(l)), "and warns");
  origLog("ok   a fault that matches 250 rows ends only 100, and warns");
  r = await run("2125551000", { endsLead: true }, [{ _id: "a" }]);
  assert.ok(r.log.every((l) => !/2125551000/.test(l)), "no full number in any log line");
  assert.ok(r.log.some((l) => /\\*\\*\\*1000/.test(l)), "last four only");
  origLog("ok   the log shows ***1000, never the full number  ->", r.log[0].slice(0, 86));
  r = await run("2125551000", {}, [{ _id: "a" }]);
  assert.strictEqual(r.updated.length, 0);
  origLog("ok   control: an outcome with no flags set still does nothing");
  origLog("5 behaviour checks passed (the guarded block, lifted from the patched bundle)");
})().catch((e) => { console.log = origLog; console.error("FAILED:", e.message); process.exit(1); });
""" % block
f = os.path.join(work, "t.js"); open(f, "w").write(js)
r = subprocess.run(["node", f]); shutil.rmtree(work, ignore_errors=True); sys.exit(r.returncode)
