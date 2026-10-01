#!/usr/bin/env python3
"""Run the code patch_company_total_lines.py INSERTS, with fake campaign states.

    python3 behaviour_test_total_lines.py
"""
import importlib.util, os, subprocess, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("p", os.path.join(HERE, "patch_company_total_lines.py"))
p = importlib.util.module_from_spec(spec); spec.loader.exec_module(p)
js = """
const assert = require("assert");
const store = { row: null, fail: false };
const mainDB = { collection: () => ({ findOne: async () => { if (store.fail) throw new Error("db down"); return store.row; } }) };
const DatabaseManager_1 = { default: { getInstance: () => ({ getMainDB: async () => mainDB }) } };
class DialerEngine {
    static states = new Map();
%s
    static async tick(state) { const campaign = state.campaign; const settings = { maxLines: state.own, perTickCap: 5 };
%s
        return settings; }
}
const mk = (id, co, inUse, own = 0) => { const s = { campaignId: id, campaign: { company_uuid: co }, own, log: [], linesInUse: () => inUse, record: (k, m) => s.log.push(m) }; DialerEngine.states.set(id, s); return s; };
(async () => {
  const a = mk("A", "co", 6), b = mk("B", "co", 3), other = mk("X", "elsewhere", 40);
  store.row = null; let s = await DialerEngine.tick(b);
  assert.deepStrictEqual(s, { maxLines: 0, perTickCap: 5 }); console.log("ok   OFF by default: no setting changes nothing");
  DialerEngine.companyTotalCache.clear(); store.row = { campaign_total_lines: 10 }; s = await DialerEngine.tick(b);
  assert.strictEqual(s.maxLines, 4); assert.strictEqual(s.perTickCap, 5); console.log("ok   total 10, the other campaign holds 6 -> this one may hold 4 (another company's 40 lines ignored)");
  b.own = 2; s = await DialerEngine.tick(b); assert.strictEqual(s.maxLines, 2); console.log("ok   control: a campaign's own lower ceiling still wins");
  b.own = 0; DialerEngine.states.set("C", { campaignId: "C", campaign: { company_uuid: "co" }, linesInUse: () => 1, record() {} }); s = await DialerEngine.tick(b);
  assert.strictEqual(s.perTickCap, 0); assert.ok(/10 of its 10/.test(b.log[0])); console.log("ok   total reached (6+1+3): this campaign places NO new call and its board says why");
  await DialerEngine.tick(b); assert.strictEqual(b.log.length, 1); console.log("ok   the reason is recorded once, not every tick");
  DialerEngine.states.delete("C"); s = await DialerEngine.tick(b); assert.strictEqual(s.perTickCap, 5); assert.ok(/dialling again/.test(b.log[1])); console.log("ok   control: a line frees up -> dialling resumes and says so");
  DialerEngine.companyTotalCache.clear(); store.fail = true; s = await DialerEngine.tick(b); assert.deepStrictEqual([s.maxLines, s.perTickCap], [0, 5]); console.log("ok   settings unreadable -> fails OPEN");
  console.log("7 behaviour checks passed");
})().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
""" % (p.METHOD_INSERT, p.SETTINGS_INSERT)
f = tempfile.NamedTemporaryFile("w", suffix=".js", delete=False); f.write(js); f.close()
r = subprocess.run(["node", f.name]); os.unlink(f.name); sys.exit(r.returncode)
