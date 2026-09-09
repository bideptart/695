import mongoose from "mongoose";
const DMmod: any = require("@/config/DatabaseManager"); const DatabaseManager: any = DMmod.DatabaseManager || DMmod.default;
const CHmod: any = require("@/helpers/CommonHelper"); const CommonHelper: any = CHmod.CommonHelper || CHmod.default;
const SR: any = require("@/repositories/CallScriptRepository").CallScriptRepository;
const { addCallScriptValidation, CallScriptPaginationSchema } = require("@/schemas/CallScript");
let fail = 0;
const ok = (c: boolean, m: string) => { console.log((c ? "PASS  " : "FAIL  ") + m); if (!c) fail++; };
const rejects = async (fn: () => Promise<any>, status: number, m: string) => {
  try { await fn(); ok(false, m + " (did not throw)"); } catch (e: any) { ok(e?.status === status, `${m} -> ${e?.status} ${String(e?.message).slice(0, 90)}`); }
};
(async () => {
  const dbm: any = DatabaseManager.getInstance();
  const main: any = await dbm.getMainDB();
  const domain = "acme.e2e.local";
  const connectionTenant = CommonHelper.deriveTenantDbNameFromDomain(domain);
  const admin: any = { user_uuid: "u-admin", company_uuid: "co-1", username: "admin", first_name: "Ada", last_name: "Admin", email: null, extension: "1000", domain, connectionTenant };
  const tenant: any = await dbm.getTenantConnection(connectionTenant);
  await main.dropDatabase(); await tenant.dropDatabase();
  const body = (name: string, extra: any = {}) => ({ name, dialMethod: "PREVIEW", script: [{ type: "paragraph", children: [{ text: "Hi {{Customer.FirstName}}" }] }], ...extra });

  ok(addCallScriptValidation.validate(body("A", { isTemplate: true, description: "x" })).error == null, "Joi accepts isTemplate + description");
  ok(addCallScriptValidation.validate(body("A", { description: "y".repeat(201) })).error != null, "Joi caps the description at 200");
  ok(CallScriptPaginationSchema.validate({ page: 1, limit: 25, filters: [{ key: "isTemplate", value: true }] }).error == null, "Joi accepts an isTemplate filter");

  await SR.upsert(body("Opening call"), admin);
  await SR.upsert(body("Inbound greeting", { isTemplate: true, description: "Starting point for a queue", dialMethod: "QUEUE" }), admin);
  const all = await SR.list({ page: 1, limit: 25 }, admin);
  ok(all.total === 1 && all.rows[0].name === "Opening call" && all.rows[0].isTemplate === false, `plain list returns scripts only (${all.rows.map((r: any) => r.name)})`);
  const tpl = await SR.list({ page: 1, limit: 25, filters: [{ key: "isTemplate", value: true }] }, admin);
  ok(tpl.total === 1 && tpl.rows[0].isTemplate === true && tpl.rows[0].description === "Starting point for a queue", "template list returns templates only, with the description");

  const scriptId = String(all.rows[0]._id);
  // a campaign and a queue (both in the main DB) point at it
  await main.models.campaign.collection.insertOne({ _id: new mongoose.Types.ObjectId(), name: "Autumn renewals", company_uuid: "co-1", script: scriptId, dialMethod: "PREVIEW" });
  await main.models.queues.collection.insertOne({ _id: new mongoose.Types.ObjectId(), name: "Billing", company_uuid: "co-1", script: scriptId, domain });
  await rejects(() => SR.delete({ uuid: scriptId }, admin), 422, "deleting a script in use is refused and names the users");
  await main.models.campaign.collection.deleteMany({}); await main.models.queues.collection.deleteMany({});
  const gone = await SR.delete({ uuid: scriptId }, admin);
  ok(!!gone, "once nothing points at it, the script can be deleted");
  const tplId = String(tpl.rows[0]._id);
  await SR.upsert(body("Inbound greeting", { uuid: tplId, isTemplate: true, description: "edited" }), admin);
  const again = await SR.list({ page: 1, limit: 25, filters: [{ key: "isTemplate", value: true }] }, admin);
  ok(again.rows[0].description === "edited", "a template can be edited in place");
  console.log(fail ? `FAILURES: ${fail}` : "ALL PASS");
  await main.dropDatabase(); await tenant.dropDatabase(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("CRASH", e); process.exit(2); });
