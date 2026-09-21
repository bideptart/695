#!/usr/bin/env python3
"""Run the code the patches INSERT - not just parse it.

The first round proved anchors, idempotence and syntax, and the independent
audit then found defects only execution could show (a timezone OBJECT passed
where a name was needed; a clock tie in the rotation). This runs the exact
inserted text in node against the real areaCodeTimezone module taken from the
reference bundle and the real moment-timezone, with fakes for the database.

    python3 behaviour_test.py <reference-bundle.js> <dir holding node_modules with moment-timezone>
"""
import importlib.util, json, os, re, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
def load(name):
    spec = importlib.util.spec_from_file_location(name, os.path.join(HERE, name + ".py"))
    m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m); return m

def module_text(bundle, path):
    text = open(bundle, encoding="utf-8").read(); i = 0
    while True:
        i = text.find('eval("', i)
        if i < 0: raise SystemExit(f"{path} not in bundle")
        j = i + 6; buf = []
        while j < len(text):
            c = text[j]
            if c == "\\": buf.append(text[j:j+2]); j += 2; continue
            if c == '"': break
            buf.append(c); j += 1
        mod = json.loads('"' + "".join(buf) + '"'); i = j
        if f"sourceURL=webpack://campaign-api/{path}?" in mod or path in (re.search(r"sourceURL=webpack://[^/]+/(.*?)\?", mod) or [None, ""])[1]:
            return mod

bundle, nm = sys.argv[1], sys.argv[2]
cap, lru, ceil = load("patch_cross_campaign_cap"), load("patch_callerid_lru"), load("patch_company_line_ceiling")
area = module_text(bundle, "./src/services/dialer/areaCodeTimezone.ts")

js = f"""
const path = require("path");
const moment = require(path.join({json.dumps(nm)}, "node_modules/moment-timezone"));
const moment_1 = {{ default: moment }};
const areaModule = {{ exports: {{}} }};
(function(module, exports, __webpack_require__){{ {area}
}})(areaModule, areaModule.exports, () => ({{}}));
const __webpack_require__ = (id) => {{ if (!/areaCodeTimezone/.test(id)) throw new Error("unexpected require " + id); return areaModule.exports; }};
const mongoose_1 = {{ default: {{ isValidObjectId: () => false }} }};
const CommonHelper_1 = {{ default: {{ deriveTenantDbNameFromDomain: () => "" }} }};

/* fake main DB: company_queue_settings + contact_attempts */
const store = {{ settings: {{}}, ledger: new Map(), failSettings: false }};
const mainDB = {{ models: {{}}, collection: (name) => name === "company_queue_settings"
  ? {{ findOne: async (q) => {{ if (store.failSettings) throw new Error("db down"); return store.settings[q.company_uuid] || null; }} }}
  : {{ findOne: async (q) => store.ledger.get(q.company_uuid + "|" + q.phone + "|" + q.window_key) || null,
       updateOne: async (q, u) => {{ const k = q.company_uuid + "|" + q.phone + "|" + q.window_key; const r = store.ledger.get(k) || {{ attempts: 0, ...(u.$setOnInsert || {{}}) }}; r.attempts += u.$inc.attempts; Object.assign(r, u.$set); store.ledger.set(k, r); }},
       createIndex: async () => "ok" }} }};
const DatabaseManager_1 = {{ default: {{ getInstance: () => ({{ getMainDB: async () => mainDB }}) }} }};

class DialerEngine {{
{cap.METHOD_INSERT}
{ceil.METHOD_INSERT}
    /* the D14 pick, wrapped so it can be called repeatedly */
    static callerIdLastUsed = new Map();
    static pick(state, campaign, callerIds, phone) {{
        const areaCodeOf = (value) => {{ const d = String(value || "").replace(/\\D/g, ""); const n = d.length === 11 && d.startsWith("1") ? d.slice(1) : d; return n.length === 10 ? n.slice(0, 3) : ""; }};
        let callerId = "";
        {{
{lru.REPLACEMENT}
        }}
        return callerId;
    }}
}}

const assert = require("assert");
(async () => {{
  let n = 0; const ok = (name) => {{ n++; console.log("ok  ", name); }};

  // ---- D14 ----
  const tally = (pool, phone, times) => {{ DialerEngine.callerIdLastUsed.clear(); const t = {{}}; for (let i = 0; i < times; i++) {{ const c = DialerEngine.pick({{ campaignId: "c1" }}, {{ _id: "c1" }}, pool, phone); t[c] = (t[c] || 0) + 1; }} return t; }};
  assert.deepStrictEqual(tally(["+13105550001", "+14155550002", "+16465550003"], "+17025559999", 9), {{ "+13105550001": 3, "+14155550002": 3, "+16465550003": 3 }}); ok("D14 pool of three over nine picks, same millisecond: 3/3/3");
  assert.deepStrictEqual(tally(["+13105550001"], "+17025559999", 9), {{ "+13105550001": 9 }}); ok("D14 control: pool of one is used nine times, no error");
  assert.deepStrictEqual(tally(["+13105550001", "+14155550002"], "+14155551234", 4), {{ "+14155550002": 4 }}); ok("D14 the area-code match still wins");

  // ---- D18: keys, zone, phone ----
  assert.strictEqual(DialerEngine.crossCampaignPhone("2125551000"), "+12125551000"); assert.strictEqual(DialerEngine.crossCampaignPhone("+1 (212) 555-1000"), "+12125551000"); assert.strictEqual(DialerEngine.crossCampaignPhone("12125551000"), "+12125551000"); ok("D18 one person, one key: 10-digit, 11-digit and formatted all become +12125551000");
  assert.strictEqual(DialerEngine.crossCampaignPhone("+442071234567"), "+442071234567"); assert.strictEqual(DialerEngine.crossCampaignPhone(""), ""); ok("D18 control: a UK number is untouched; empty stays empty");
  const at = new Date("2026-09-22T03:30:00Z");   // 20:30 on the 21st in Los Angeles, 04:30 on the 22nd in London
  assert.strictEqual(DialerEngine.crossCampaignWindowKey("+13105551000", "day", at).key, "2026-09-21"); ok("D18 a US number does NOT throw, and its day is the CONTACT's day (LA: the 21st)");
  assert.strictEqual(DialerEngine.crossCampaignWindowKey("+442071234567", "day", at).key, "2026-09-22"); ok("D18 control: a number with no zone falls back to UTC (the 22nd)");
  assert.strictEqual(DialerEngine.crossCampaignWindowKey("+13105551000", "month", at).key, "2026-09"); assert.ok(/^2026-W\\d\\d$/.test(DialerEngine.crossCampaignWindowKey("+13105551000", "week", at).key)); ok("D18 week and month keys");

  // ---- D18: OFF by default, blocks at the cap, across campaigns, fails open ----
  const lead = {{ contactNumber: "3105551000", contactName: "Test" }};
  DialerEngine.crossCapCache.clear(); store.ledger.clear(); store.settings = {{}};
  await DialerEngine.recordCrossCampaignAttempt({{ company_uuid: "co", _id: "A" }}, lead);
  assert.strictEqual(await DialerEngine.crossCampaignCapBlocks({{ company_uuid: "co", _id: "A" }}, lead), null); assert.strictEqual(store.ledger.size, 0); ok("D18 OFF by default: no setting -> never blocks and writes nothing");
  DialerEngine.crossCapCache.clear(); store.settings = {{ co: {{ cross_campaign_attempt_cap: 2, cross_campaign_attempt_window: "day" }} }};
  await DialerEngine.recordCrossCampaignAttempt({{ company_uuid: "co", _id: "A" }}, lead);
  assert.strictEqual(await DialerEngine.crossCampaignCapBlocks({{ company_uuid: "co", _id: "B" }}, lead), null);
  await DialerEngine.recordCrossCampaignAttempt({{ company_uuid: "co", _id: "A" }}, lead);
  const block = await DialerEngine.crossCampaignCapBlocks({{ company_uuid: "co", _id: "B" }}, {{ contactNumber: "+1 310 555 1000" }});
  assert.ok(block && /cap 2/.test(block.reason) && block.until instanceof Date); assert.strictEqual(store.ledger.size, 1); ok("D18 campaign A calls twice, campaign B is blocked - one ledger row, reason names the cap");
  assert.strictEqual(await DialerEngine.crossCampaignCapBlocks({{ company_uuid: "co", _id: "B" }}, {{ contactNumber: "3105552222" }}), null); ok("D18 control: a different number in the same company is NOT blocked");
  assert.strictEqual(await DialerEngine.crossCampaignCapBlocks({{ company_uuid: "other", _id: "B" }}, lead), null); ok("D18 control: the same number in another company is NOT blocked");
  assert.ok([...store.ledger.values()][0].expires_at instanceof Date); ok("D18 the ledger row carries an expiry for the TTL index");
  DialerEngine.crossCapCache.clear(); store.failSettings = true;
  assert.strictEqual(await DialerEngine.crossCampaignCapBlocks({{ company_uuid: "co", _id: "B" }}, lead), null); store.failSettings = false; ok("D18 settings unreadable -> fails OPEN");

  // ---- D10 ----
  DialerEngine.companyCeilingCache.clear(); store.settings = {{ co: {{ campaign_max_lines: 7 }} }};
  assert.strictEqual(await DialerEngine.companyLineCeiling({{ company_uuid: "co" }}), 7); ok("D10 the company's own figure wins");
  DialerEngine.companyCeilingCache.clear(); store.settings = {{ co: {{ campaign_max_lines: 1000 }} }};
  assert.strictEqual(await DialerEngine.companyLineCeiling({{ company_uuid: "co" }}), 500); ok("D10 capped at 500");
  DialerEngine.companyCeilingCache.clear(); store.settings = {{}};
  assert.strictEqual(await DialerEngine.companyLineCeiling({{ company_uuid: "co" }}), 200); ok("D10 nothing set -> the platform default of 200, never unlimited");
  DialerEngine.companyCeilingCache.clear(); process.env.DIALER_DEFAULT_COMPANY_LINES = "12";
  assert.strictEqual(await DialerEngine.companyLineCeiling({{ company_uuid: "co" }}), 12); delete process.env.DIALER_DEFAULT_COMPANY_LINES; ok("D10 control: the default is an environment setting");
  console.log(n + " behaviour checks passed");
}})().catch((e) => {{ console.error("FAILED:", e.message); process.exit(1); }});
"""
with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False) as f:
    f.write(js); p = f.name
r = subprocess.run(["node", p]); os.unlink(p); sys.exit(r.returncode)
