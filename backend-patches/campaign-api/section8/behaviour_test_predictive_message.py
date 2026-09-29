#!/usr/bin/env python3
"""Run the PATCHED campaign validation module itself, with the real joi.

    python3 behaviour_test_predictive_message.py <reference-bundle.js> <dir holding node_modules with joi>
"""
import json, os, re, shutil, subprocess, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
bundle, nm = sys.argv[1], sys.argv[2]
work = tempfile.mkdtemp(); b = os.path.join(work, "i.js"); shutil.copy(bundle, b)
subprocess.run([sys.executable, os.path.join(HERE, "patch_predictive_needs_message.py"), "--apply", b], capture_output=True)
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
key = next(k for k in mods if k.endswith("src/schemas/Campaign.ts"))
assert "MCM_PREDICTIVE_NEEDS_MESSAGE" in mods[key], "patched schema module not found"
js = """
const path = require("path"); const assert = require("assert");
const real = (name) => require(path.join(%s, "node_modules", name));
const MODS = %s; const cache = {};
const __webpack_require__ = (id) => {
  if (!id.startsWith("./")) return real(id);               // joi, moment ... the real packages
  if (cache[id]) return cache[id].exports;
  if (!(id in MODS)) throw new Error("module not in bundle: " + id);
  const m = cache[id] = { exports: {} };
  new Function("module", "exports", "__webpack_require__", MODS[id]).call(m.exports, m, m.exports, __webpack_require__);
  return m.exports;
};
let v; try { v = __webpack_require__(%s).upsertCampaignValidation; } catch (e) { console.error("module failed to load:", e.message); process.exit(2); }
const base = { name: "T", siteId: "s", groupId: ["g"], callerId: ["+15550001111"] };
const tryIt = (o) => { const r = v.validate(o); return r.error ? r.error.message : "ok"; };
const out = {
  "NEW predictive, no message   ": tryIt({ ...base, dialMethod: "PREDICTIVE", settings: { media: {} } }),
  "NEW predictive, with message ": tryIt({ ...base, dialMethod: "PREDICTIVE", settings: { media: { no_agent_available: { enabled: true, value: "abc123" } } } }),
  "switched on, nothing chosen  ": tryIt({ ...base, dialMethod: "PREDICTIVE", settings: { media: { no_agent_available: { enabled: true, value: "" } } } }),
  "control: NEW preview         ": tryIt({ ...base, dialMethod: "PREVIEW", settings: { media: {} } }),
  "control: UPDATE of predictive": tryIt({ campaignId: "64b64b64b64b64b64b64b64b", dialMethod: "PREDICTIVE", campaignStatus: "PAUSE", settings: { media: {} } }),
};
for (const [k, val] of Object.entries(out)) console.log(k, "->", String(val).slice(0, 90));
const hit = (s) => /must play a message/.test(s);
assert.ok(hit(out["NEW predictive, no message   "])); assert.ok(hit(out["switched on, nothing chosen  "]));
assert.ok(!hit(out["NEW predictive, with message "])); assert.ok(!hit(out["control: NEW preview         "])); assert.ok(!hit(out["control: UPDATE of predictive"]));
console.log("5 behaviour checks passed (the patched schema module itself, real joi)");
""" % (json.dumps(nm), json.dumps(mods), json.dumps(key))
f = os.path.join(work, "t.js"); open(f, "w").write(js)
r = subprocess.run(["node", f]); shutil.rmtree(work); sys.exit(r.returncode)
