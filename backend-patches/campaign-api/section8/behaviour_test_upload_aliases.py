#!/usr/bin/env python3
"""Drive the PATCHED LeadRepository.addLeadCsvXlsx itself - real csv-parser, real xlsx.

Loads the patched module out of the patched bundle and resolves its imports to
the real code; only the database-bound step (processLeadFile) is replaced, so
what is tested is exactly the header handling a customer's file meets.

    python3 behaviour_test_upload_aliases.py <reference-bundle.js> <dir holding campaign-api node_modules>
"""
import json, os, re, shutil, subprocess, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
bundle, nm = sys.argv[1], sys.argv[2]
work = tempfile.mkdtemp(); b = os.path.join(work, "i.js"); shutil.copy(bundle, b)
# The bundle's modules create log/tmp folders relative to __dirname when they
# load. Give them a deep fake one inside the scratch dir so nothing is written
# outside it - a newer bundle added a logger that tried to mkdir /logs.
fake_dirname = os.path.join(work, "app", "dist", "src")
os.makedirs(fake_dirname, exist_ok=True)
r = subprocess.run([sys.executable, os.path.join(HERE, "patch_upload_header_aliases.py"), "--apply", b], capture_output=True, text=True)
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
    src = re.search(r"sourceURL=webpack://[^/]+/(.*?)\?", m)
    if src: mods[src.group(1)] = m
key = next(k for k in mods if k.endswith("src/repositories/LeadRepository.ts"))
js = """
const path = require("path"); const assert = require("assert"); const fs = require("fs");
process.env.REDIS_ENABLED = "false";
const NM = path.join(%s, "node_modules");
const real = (name) => require(require.resolve(name, { paths: [NM] }));
const MODS = %s; const cache = {};
const __webpack_require__ = (id) => {
  if (!id.startsWith("./")) return real(id);
  if (cache[id]) return cache[id].exports;
  if (!(id in MODS)) throw new Error("module not in bundle: " + id);
  const m = cache[id] = { exports: {} };
  new Function("module", "exports", "__webpack_require__", "__dirname", "require", MODS[id]).call(m.exports, m, m.exports, __webpack_require__, %s, require);
  return m.exports;
};
let LeadRepository;
try { LeadRepository = __webpack_require__(%s).LeadRepository; } catch (e) { console.error("module failed to load:", e.message); process.exit(2); }
const seen = [];
LeadRepository.processLeadFile = async (q) => { seen.push(q.filePath); return "processed"; };
const upload = async (name, buffer) => { try { await LeadRepository.addLeadCsvXlsx({ file: { originalname: name, buffer }, body: { groupId: "g" } }, {}); return "accepted"; } catch (e) { return "REFUSED: " + e.message; } };
(async () => {
  const H = LeadRepository.canonicalUploadHeader;
  assert.deepStrictEqual(["Mobile", "First Name", "SURNAME", "e-mail", "cell_phone", "Account No", "\\uFEFFPhone"].map(H), ["phone", "firstName", "lastName", "email", "phone", "Account No", "phone"]);
  console.log("ok   header aliases: Mobile/First Name/SURNAME/e-mail/cell_phone/BOM+Phone map; 'Account No' is left alone");
  assert.deepStrictEqual(LeadRepository.canonicalUploadRow({ Mobile: "1", "Work Phone": "2", Surname: "S", "Account No": "A9" }), { phone: "1", "Work Phone": "2", lastName: "S", "Account No": "A9" });
  console.log("ok   two phone-like columns: the first wins, the second is kept as its own field");
  // ---- the collision cases audit round three found: no value may be lost, and CSV must agree with XLSX ----
  const xl = real("xlsx");
  const asXlsx = (rows) => { const wb = xl.utils.book_new(); xl.utils.book_append_sheet(wb, xl.utils.json_to_sheet(rows), "S"); return xl.write(wb, { type: "buffer", bookType: "xlsx" }); };
  const readRow = (obj) => { const taken = new Set(); const out = {}; for (const [k, v] of Object.entries(obj)) out[LeadRepository.claimUploadHeader(k, taken)] = v; return out; };
  assert.deepStrictEqual(readRow({ Phone: "+15550000001", Mobile: "+15550000002" }), { phone: "+15550000001", Mobile: "+15550000002" });
  console.log("ok   Phone + Mobile: the FIRST keeps 'phone'; the second keeps its own header. Neither value is lost");
  assert.deepStrictEqual(readRow({ Phone: "+1", Name: "Jane Doe", "First Name": "Jane" }), { phone: "+1", firstName: "Jane Doe", "First Name": "Jane" });
  console.log("ok   Name + First Name: 'Jane Doe' survives instead of being overwritten");
  assert.deepStrictEqual(LeadRepository.canonicalUploadRow({ Phone: "+15550000001", Mobile: "+15550000002" }), readRow({ Phone: "+15550000001", Mobile: "+15550000002" }));
  console.log("ok   the XLSX reader uses the same rule, so one file imports the same either way");
  /* The mapHeaders expression the patch actually inserts, lifted OUT OF THE PATCHED
     MODULE and run through the real csv-parser. The defect audit round three found
     lived here, in the wiring - the rule beside it was already right. */
  const PATCHED = MODS[Object.keys(MODS).find((k) => k.endsWith("src/repositories/LeadRepository.ts"))];
  const factory = PATCHED.match(/mapHeaders: (\(\(\) => \{ const taken = new Set\(\);[\s\S]*?\}\)\(\))/);
  assert.ok(factory, "could not find the inserted mapHeaders in the patched module");
  const csvRow = (text) => new Promise((res, rej) => { const rows = [];
    real("stream").Readable.from(Buffer.from(text))
      .pipe(real("csv-parser")({ mapHeaders: new Function("LeadRepository", "return " + factory[1])(LeadRepository) }))
      .on("data", (d) => rows.push(d)).on("end", () => res(rows[0])).on("error", rej); });
  assert.deepStrictEqual(await csvRow("Phone,Mobile\\n+15550000001,+15550000002\\n"), { phone: "+15550000001", Mobile: "+15550000002" });
  console.log("ok   THE REAL csv-parser, with the patch's own mapHeaders: Phone keeps 'phone', Mobile keeps its header");
  assert.deepStrictEqual(await csvRow("Phone,Name,First Name\\n+1,Jane Doe,Jane\\n"), { phone: "+1", firstName: "Jane Doe", "First Name": "Jane" });
  console.log("ok   THE REAL csv-parser: 'Jane Doe' survives - the exact case that failed in round three");
  assert.deepStrictEqual(await csvRow("Mobile,Surname\\n+1,Khan\\n"), { phone: "+1", lastName: "Khan" });
  console.log("ok   control: with no collision the real parser still renames every column");
  let r = await upload("collide.csv", Buffer.from("Phone,Mobile\\n+15550000001,+15550000002\\n"));
  assert.strictEqual(r, "accepted");
  r = await upload("collide.xlsx", asXlsx([{ Phone: "+15550000001", Mobile: "+15550000002" }]));
  assert.strictEqual(r, "accepted");
  console.log("ok   control: a colliding file is still accepted in both formats, not refused");
  r = await upload("customer.csv", Buffer.from("Mobile,Surname,Given name,Account No\\n+15551230001,Khan,Ada,A9\\n"));
  assert.strictEqual(r, "accepted"); console.log("ok   a customer's CSV (Mobile, Surname, Given name, Account No - any order) is ACCEPTED");
  r = await upload("ours.csv", Buffer.from("firstName,lastName,email,phone\\nAda,Khan,a@b.co,+15551230001\\n"));
  assert.strictEqual(r, "accepted"); console.log("ok   control: our own sample file is still accepted");
  r = await upload("nophone.csv", Buffer.from("Surname,Given name,Email\\nKhan,Ada,a@b.co\\n"));
  assert.ok(/no phone column/.test(r)); console.log("ok   a file with no phone column is refused, and told why ->", r.slice(9, 60) + "...");
  const xlsx = real("xlsx"); const wb = xlsx.utils.book_new();
  xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([{ "Cell Phone": "+15551230002", "Last Name": "Roy", Region: "West" }]), "S");
  r = await upload("customer.xlsx", xlsx.write(wb, { type: "buffer", bookType: "xlsx" }));
  assert.strictEqual(r, "accepted"); console.log("ok   a customer's XLSX (Cell Phone, Last Name, Region) is ACCEPTED");
  const wb2 = xlsx.utils.book_new(); xlsx.utils.book_append_sheet(wb2, xlsx.utils.json_to_sheet([{ Region: "West" }]), "S");
  r = await upload("nophone.xlsx", xlsx.write(wb2, { type: "buffer", bookType: "xlsx" }));
  assert.ok(/^REFUSED/.test(r)); console.log("ok   control: an XLSX with no phone column is refused");
  for (const f of seen) { try { fs.unlinkSync(f); } catch (_) {} }
  console.log("14 behaviour checks passed (the patched upload function itself, real csv-parser and xlsx)");
})().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
""" % (json.dumps(nm), json.dumps(mods), json.dumps(fake_dirname), json.dumps(key))
f = os.path.join(work, "t.js"); open(f, "w").write(js)
r = subprocess.run(["node", f]); shutil.rmtree(work, ignore_errors=True); sys.exit(r.returncode)
