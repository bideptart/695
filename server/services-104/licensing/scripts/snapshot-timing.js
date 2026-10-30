"use strict";
/* READ-ONLY. Times every query the Licensing snapshot makes, for every company
   (or one), so a page that hangs on "Loading…" can be explained with numbers.

     cd /home/695-licensing && node server/services-104/licensing/scripts/snapshot-timing.js            # all companies
     cd /home/695-licensing && node server/services-104/licensing/scripts/snapshot-timing.js <company_uuid>

   It only calls the store's list/get functions the snapshot itself uses; it writes
   nothing. Each call is capped at 20 s and reported as TIMEOUT. */

const API = process.env.DEFAULT_API_DIR || "/var/www/prod/default-api";
require(`${API}/node_modules/dotenv`).config({ path: `${API}/.env` });
const { createSequelizeStore } = require(`${API}/dist/helpers/licensing/store.sequelize`);
const { sequelize } = require(`${API}/dist/config/database`);

const CAP_MS = 20000;
const withCap = (p) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("TIMEOUT")), CAP_MS))]);
const ms = (t0) => Math.round(Number(process.hrtime.bigint() - t0) / 1e6);

async function one(store, orgId) {
  const calls = {
    getOrg: () => store.getOrg(orgId), getSubscription: () => store.getSubscription(orgId), getSettings: () => store.getSettings(orgId),
    listPlans: () => store.listPlans(), listCatalogue: () => store.listCatalogue(), listOverrides: () => store.listOverrides(),
    listPeople: () => store.listPeople(orgId), listLocations: () => store.listLocations(orgId), listGroups: () => store.listGroups(orgId, {}),
    listSeats: () => store.listSeats(orgId), listScheduled: () => store.listScheduled(orgId), listHeldAddons: () => store.listHeldAddons(orgId),
    listAddonAssignments: () => store.listAddonAssignments(orgId), walletBalance: () => store.walletBalance(orgId), listCards: () => store.listCards(orgId),
    getLifecycle: () => store.getLifecycle(orgId),
  };
  const out = {};
  const t0 = process.hrtime.bigint();
  await Promise.all(Object.entries(calls).map(async ([name, fn]) => {
    const t = process.hrtime.bigint();
    try { const r = await withCap(fn()); out[name] = { ms: ms(t), n: Array.isArray(r) ? r.length : r == null ? 0 : 1 }; } catch (e) { out[name] = { ms: ms(t), err: String((e && e.message) || e).slice(0, 80) }; }
  }));
  return { total: ms(t0), out };
}

(async () => {
  const store = createSequelizeStore();
  let ids = process.argv[2] ? [process.argv[2]] : null;
  if (!ids) ids = (await sequelize.query("SELECT company_uuid FROM licensing_subscriptions", { type: "SELECT" })).map((r) => r.company_uuid);
  const rows = [];
  for (const id of ids) {
    const r = await one(store, id);
    const slow = Object.entries(r.out).sort((a, b) => b[1].ms - a[1].ms)[0];
    const errs = Object.entries(r.out).filter(([, v]) => v.err).map(([k, v]) => `${k}:${v.err}`);
    rows.push({ id, total: r.total, slow: `${slow[0]} ${slow[1].ms}ms`, errs });
  }
  rows.sort((a, b) => b.total - a.total);
  console.log(`companies: ${rows.length}  (total = time for all snapshot queries run together, as the service does)`);
  for (const r of rows.slice(0, 15)) console.log(`${String(r.total).padStart(6)} ms  ${r.id}  slowest ${r.slow}${r.errs.length ? "  ERRORS " + r.errs.join(", ") : ""}`);
  const tot = rows.map((r) => r.total).sort((a, b) => a - b);
  console.log(`median ${tot[Math.floor(tot.length / 2)]} ms, slowest ${tot[tot.length - 1]} ms`);
  if (process.argv[2]) console.log(JSON.stringify((await one(store, process.argv[2])).out, null, 1));
  await sequelize.close();
})().catch((e) => { console.error("FAILED:", e && e.stack ? e.stack.split("\n").slice(0, 4).join("\n") : e); process.exit(1); });
