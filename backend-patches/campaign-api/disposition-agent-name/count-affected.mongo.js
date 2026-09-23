/* CC-13: how many stored wrap-up labels have no agent name.
 *
 * READ-ONLY. It counts; it never writes. Run it on 181 with credentials that can
 * list databases:
 *
 *     mongosh "<the campaign-api connection string>" --quiet --file count-affected.mongo.js
 *
 * Why this file exists instead of a number in the report: the session that built
 * CC-13 could establish the SHAPE of the defect from the running code, but could
 * not read live Mongo — reading the service's credentials out of its .env was
 * refused by policy, and it stopped there rather than working around it. So the
 * report says "every one of them" (which the code proves) and leaves the size of
 * "them" to this script.
 *
 * Every count is reported with its control, because the interesting number is a
 * zero and a zero from a broken query proves nothing:
 *   with_disposition   rows that carry a wrap-up label at all   <- the control
 *   missing_name       of those, how many have no disposition.fullName
 *   have_name          of those, how many do            <- these are the ones a
 *                                                          rename would orphan
 *   legacy_name_key    rows storing the agent under `name` inside disposition
 *                      (mongoose should have made this impossible; if it is not
 *                      zero, something wrote around the model and the report's
 *                      reasoning needs revisiting)
 *   recoverable        of the missing ones, how many carry a note, which DOES
 *                      store the agent's name and could seed a backfill
 */
/* The collection name is PLURAL on disk. ModelLoader registers the model as
   `call_notes_with_disposition` with two arguments, so mongoose pluralises it to
   `call_notes_with_dispositions` — which is also the name the CC-16 evidence
   used. Both spellings are tried, and the script says which one it found, so a
   zero cannot come from looking in the wrong place. */
const NAMES = ["call_notes_with_dispositions", "call_notes_with_disposition"];
const skip = new Set(["admin", "config", "local"]);
const dbs = db.adminCommand({ listDatabases: 1 }).databases.map((d) => d.name);

const seenNames = new Set();
let totals = { dbs: 0, with_disposition: 0, missing_name: 0, have_name: 0, legacy_name_key: 0, recoverable: 0 };
const perTenant = [];

for (const name of dbs) {
  if (skip.has(name)) continue;
  const d = db.getSiblingDB(name);
  const present = d.getCollectionNames();
  const found = NAMES.find((n) => present.includes(n));
  if (!found) continue;
  seenNames.add(found);
  const c = d.getCollection(found);

  const withDisp = c.countDocuments({ disposition: { $ne: null, $exists: true } });
  if (withDisp === 0) continue;

  const missing = c.countDocuments({
    disposition: { $ne: null, $exists: true },
    $or: [{ "disposition.fullName": { $exists: false } }, { "disposition.fullName": null }, { "disposition.fullName": "" }],
  });
  const has = c.countDocuments({ "disposition.fullName": { $exists: true, $nin: [null, ""] } });
  const legacy = c.countDocuments({ "disposition.name": { $exists: true, $nin: [null, ""] } });
  const recoverable = c.countDocuments({
    disposition: { $ne: null, $exists: true },
    $or: [{ "disposition.fullName": { $exists: false } }, { "disposition.fullName": null }, { "disposition.fullName": "" }],
    "notes.0": { $exists: true },
  });

  totals.dbs += 1;
  totals.with_disposition += withDisp;
  totals.missing_name += missing;
  totals.have_name += has;
  totals.legacy_name_key += legacy;
  totals.recoverable += recoverable;
  perTenant.push({ tenant: name, with_disposition: withDisp, missing_name: missing, have_name: has, legacy_name_key: legacy, recoverable });
}

perTenant.sort((a, b) => b.with_disposition - a.with_disposition);
print("--- per tenant (largest first) ---");
for (const row of perTenant.slice(0, 40)) print(JSON.stringify(row));
if (perTenant.length > 40) print("... and " + (perTenant.length - 40) + " more tenants");
print("");
print("--- totals ---");
print("collection name(s) found: " + (Array.from(seenNames).join(", ") || "NONE — the query looked in the wrong place"));
print(JSON.stringify(totals, null, 2));
print("");
print("CONTROL: with_disposition is the positive control. If it is 0, every other");
print("zero above is meaningless and the query, not the data, is the problem.");
print("Expected from the code: missing_name == with_disposition, have_name == 0,");
print("legacy_name_key == 0. Anything else means a second writer exists.");
