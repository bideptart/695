import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryApi } from './memory-api';
import { GUIDE_ADDONS, GUIDE_PLANS } from './seed';
import {
  addonRowsByAddon, billingAlerts, dashboard, filterAudit, filterLicences, filterOrgRows, invoiceRowsAll, licenceRows, limitState,
  orderRowsAll, orgRows, planRows, rangeStart, seatUtilisationReport, subRows, subscriptionStatusReport, subsByPlan, totalSeats, usageRows, auditRows,
} from './super-admin';

const orgs = () => createMemoryApi({ plans: GUIDE_PLANS, addonCatalogue: GUIDE_ADDONS, storage: null }).organizations();
const orgsOf = orgs;

test('every organization is read, as super admin', async () => {
  const all = await orgs();
  assert.ok(all.length >= 2);
  assert.ok(all.every((o) => o.me.role === 'super_admin'));
});

test('seat totals add up across organizations', async () => {
  const all = await orgs();
  const t = totalSeats(all);
  const sum = all.reduce((n, o) => n + orgRows([o])[0].seats.purchased, 0);
  assert.equal(t.purchased, sum);
  assert.equal(t.purchased, t.assigned + t.pending + t.available);
  const d = dashboard(all, 'all');
  assert.equal(d.seats.purchased, t.purchased);
  assert.equal(Object.values(d.byStatus).reduce((a, b) => a + b, 0), all.length);
});

test('plan rows: seats by plan equal the total', async () => {
  const all = await orgs();
  const rows = planRows(all);
  assert.equal(rows.reduce((n, r) => n + r.purchased, 0), totalSeats(all).purchased);
  const byPlan = subsByPlan(all);
  assert.equal(byPlan.reduce((n, r) => n + r.seats, 0), subRows(all).reduce((n, r) => n + r.seats, 0));
});

test('limit thresholds: near from 90, full at 100', () => {
  assert.equal(limitState(89), 'ok');
  assert.equal(limitState(90), 'near');
  assert.equal(limitState(99), 'near');
  assert.equal(limitState(100), 'full');
  assert.equal(usageRows([]).length, 0);
});

test('usage rows are sorted fullest first and match seat counts', async () => {
  const all = await orgs();
  const rows = usageRows(all);
  for (let i = 1; i < rows.length; i += 1) assert.ok(rows[i - 1].pct >= rows[i].pct);
  assert.equal(rows.reduce((n, r) => n + r.purchased, 0), totalSeats(all).purchased);
});

test('range start and filters', async () => {
  assert.equal(rangeStart('2026-10-27', '7d'), '2026-10-20');
  assert.equal(rangeStart('2026-10-27', 'all'), null);
  const all = await orgs();
  const rows = orgRows(all);
  assert.equal(filterOrgRows(rows, { status: 'nothing' }).length, 0);
  assert.equal(filterOrgRows(rows, { org: rows[0].id }).length, 1);
  assert.equal(filterOrgRows(rows, { q: rows[0].name.slice(0, 4).toUpperCase() })[0].id, rows[0].id);
  const lic = licenceRows(all);
  assert.equal(filterLicences(lic, { org: rows[0].id }).every((r) => r.orgId === rows[0].id), true);
  assert.equal(filterLicences(lic, { status: 'invited' }).every((r) => r.status === 'invited'), true);
});

test('alerts, reports, orders, invoices, audit and add-ons read without error', async () => {
  const all = await orgs();
  billingAlerts(all, '30d');
  assert.equal(seatUtilisationReport(all).length, all.length);
  assert.equal(subscriptionStatusReport(all).reduce((n, r) => n + r.orgs, 0), all.length);
  assert.equal(orderRowsAll(all).length, all.reduce((n, o) => n + o.orders.length, 0));
  assert.equal(invoiceRowsAll(all).length, all.reduce((n, o) => n + o.invoices.length, 0));
  const a = auditRows(all);
  assert.equal(filterAudit(a, { result: 'zzz' }).length, 0);
  assert.equal(filterAudit(a, {}).length, a.length);
  for (const r of addonRowsByAddon(all)) assert.ok(r.assigned >= 0);
});


test('activityTotals and invoicesByMonth count the organizations\' own records', async () => {
  const { activityTotals, invoicesByMonth } = await import('./super-admin');
  const list = await orgsOf();
  const all = activityTotals(list, 'all');
  assert.equal(all.invoices, list.reduce((n, o) => n + o.invoices.length, 0));
  assert.equal(all.payments, list.reduce((n, o) => n + o.payments.length, 0));
  assert.ok(all.seatsBought >= 30);
  const months = invoicesByMonth(list);
  assert.deepEqual(months.map((m) => m.month), [...months.map((m) => m.month)].sort());
  assert.equal(months.reduce((n, m) => n + m.count, 0), all.invoices);
});

test('planCards: per-plan counts, list-price monthly cost, holders and the one-person-one-plan check', async () => {
  const { planCards, peopleOnMoreThanOnePlan } = await import('./super-admin');
  const o = await orgsOf();
  const cards = planCards(o);
  const total = cards.reduce((n, c) => n + c.purchased, 0);
  assert.equal(total, 30);
  for (const c of cards) {
    assert.equal(c.assigned + c.pending + c.available, c.purchased);
    assert.equal(c.holders.reduce((n, h) => n + h.purchased, 0), c.purchased);
  }
  assert.equal(peopleOnMoreThanOnePlan(o), 0);
});

import { mrrRows, usageByOrg, recommendations, revenueByPlan } from './super-admin';
test('usage per organization and revenue come from the seed records', async () => {
  const os = await orgsOf();
  const u = usageByOrg(os);
  assert.equal(u.length, os.filter((o) => o.org.subscribed && o.subscription).length);
  for (const r of u) assert.equal(r.used + r.remaining, r.purchased);
  const m = mrrRows(os);
  for (const r of m) assert.equal(r.planCents + r.addonCents, r.mrrCents);
  assert.equal(revenueByPlan(os).reduce((n, r) => n + r.cents, 0), m.reduce((n, r) => n + r.planCents, 0));
  assert.ok(recommendations(os).length > 0);
});
