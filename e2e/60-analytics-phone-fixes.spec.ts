import { expect, test, type Page, type Route } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { mockApi, signedIn } from './support/api-mock';
import { PLAN, fits, ok, open, shot } from './support/people-world';

/*
 * Analytics fix program, 24 Oct 2026 - Business Phone pages, Call history,
 * exports and dashboards (agent F2). One block per package; each answers in
 * the shapes the installed servers send.
 */

test.use({ timezoneId: 'UTC', viewport: { width: 1366, height: 768 } });

const body = (route: Route) => {
  try {
    return route.request().postDataJSON() || {};
  } catch {
    return {};
  }
};

const at = (minutesAgo: number) => {
  const d = new Date(Date.now() - minutesAgo * 60_000);
  /* Keep it today (UTC) so the default Last 7 Days and Today both hold it. */
  const midnight = new Date(new Date().toISOString().slice(0, 10) + 'T00:01:00.000Z');
  return (d < midnight ? midnight : d).toISOString();
};

/* ---------------------------------------------------------------- P9 */

/* Rows as tenant-api's report/call-list sends them: the recorder stores
   SUCCESS whenever the switch answered a leg, talk or not. */
const P9_ROWS = [
  { id: 1, sipcall_id: 'p9-missed', direction: 'Inbound', status: 'SUCCESS', billsec: '00:00:00', is_voicemail: 0, extension: '16592427181', caller_id_number: '16592427181', display_caller_number: '13159616248', destination_number: '13159616248', contact_name: 'hamza user', start_stamp: at(50), count: 1 },
  { id: 2, sipcall_id: 'p9-vm', direction: 'Inbound', status: 'SUCCESS', billsec: '00:00:18', is_voicemail: 1, extension: '12135103420', caller_id_number: '12135103420', display_caller_number: '13159616248', destination_number: '13159616248', start_stamp: at(40), count: 1 },
  { id: 3, sipcall_id: 'p9-noans', direction: 'Outbound', status: 'SUCCESS', billsec: '00:00:00', is_voicemail: 0, extension: '1001', caller_id_number: '13159616248', display_caller_number: '12568081285', destination_number: '12568081285', contact_name: 'Ada Lovelace', contact_uuid: null, start_stamp: at(30), count: 1 },
  { id: 4, sipcall_id: 'p9-talk', direction: 'Outbound', status: 'SUCCESS', billsec: '00:01:05', is_voicemail: 0, extension: '1001', caller_id_number: '13159616248', display_caller_number: '447700900123', destination_number: '447700900123', contact_name: 'Priya Sharma', contact_uuid: 'contact-1', start_stamp: at(20), count: 1 },
  { id: 5, sipcall_id: 'p9-cancel', direction: 'Outbound', status: 'CANCEL', billsec: '00:00:00', is_voicemail: 0, extension: '1001', caller_id_number: '13159616248', display_caller_number: '919370935122', destination_number: '919370935122', contact_name: 'Ada Lovelace', start_stamp: at(10), count: 1 },
];

/* The legacy totals: inbound_calls is answered INCOMING calls only. */
const P9_STATS = { total_calls: 5, inbound_calls: 0, outbound_calls: 3, missed_calls: 1, voicemail: 1, blocked_calls: 0, total_duration: 83 };

const p9Routes = (stats: Record<string, unknown>) => async (p: Page) => {
  await p.route(/\/api\/tenant\/report\/call-list/, (route) =>
    route.fulfill(ok({ limit: 25, currentPage: 1, totalItems: P9_ROWS.length, totalPages: 1, rows: P9_ROWS, call_stats: stats })),
  );
  /* The Received list: every incoming call (2), whatever the legacy counter says. */
  await p.route(/\/api\/tenant\/report\/inbound-calls/, (route) => {
    const rows = P9_ROWS.filter((r) => r.direction === 'Inbound');
    return route.fulfill(
      ok({ limit: 25, currentPage: 1, totalItems: rows.length, totalPages: 1, data: { data: rows, call_stats: { total_calls: rows.length, inbound_calls: 0, missed_calls: 1, voicemail: 1 } } }),
    );
  });
  await p.route(/\/api\/tenant\/local-call-list/, (route) =>
    route.fulfill(ok({ limit: 25, currentPage: 1, totalItems: 1, totalPages: 1, rows: [{ id: 9, sipcall_id: 'p9-local', direction: 'local', status: 'SUCCESS', billsec: '00:00:12', is_voicemail: 0, extension: '1001', caller_id_number: '1001', destination_number: '1002', start_stamp: at(5), count: 1 }] })),
  );
};

/* The list draws the rows in the order sent; its columns are an expander,
   Date, From, DID, To, Status, ... */
const ORDER = P9_ROWS.map((r) => r.sipcall_id);
const rowOf = (page: Page, sipcall: string) => page.locator('tbody tr').nth(ORDER.indexOf(sipcall));
const statusCell = (page: Page, sipcall: string) => rowOf(page, sipcall).locator('td').nth(5);
const toCellOf = (page: Page, sipcall: string) => rowOf(page, sipcall).locator('td').nth(4);

test('P9 Call history: the Status pill says Missed / Voicemail / Not answered, not Answered, for calls nobody talked on', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/phone/history', { extra: p9Routes(P9_STATS) });
  await expect(statusCell(page, 'p9-talk')).toBeVisible();
  await expect(statusCell(page, 'p9-missed')).toHaveText(/^missed$/i);
  await expect(statusCell(page, 'p9-vm')).toHaveText(/^voicemail$/i);
  await expect(statusCell(page, 'p9-noans')).toHaveText(/^not answered$/i);
  await expect(statusCell(page, 'p9-talk')).toHaveText(/^answered$/i);
  await expect(statusCell(page, 'p9-cancel')).toHaveText(/^cancel$/i);
  await fits(page, 'Call history');
  await shot(page, 'f2-p9-history');
});

test('P9 Call history: To on a call made shows the called contact, never the caller’s own name', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/phone/history', { extra: p9Routes(P9_STATS) });
  await expect(toCellOf(page, 'p9-talk')).toContainText('Priya Sharma');
  /* contact_name 'Ada Lovelace' on ext 1001's own calls is the caller's stamp. The
     From column names her once; To must not name her again. */
  const toCell = toCellOf(page, 'p9-noans');
  await expect(toCell).toContainText(/256 808 1285/);
  await expect(toCell).not.toContainText('Ada Lovelace');
  await expect(toCellOf(page, 'p9-cancel')).not.toContainText('Ada Lovelace');
});

test('P9 Call history: Received and Internal tabs count their own lists; the Answered tile says what it counts', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/phone/history', { extra: p9Routes(P9_STATS) });
  const tabs = page.getByRole('tablist').first();
  /* Received lists both incoming calls (one missed, one voicemail): 2, not inbound_calls 0. */
  await expect(tabs.getByRole('tab', { name: /Received\s*2/ })).toBeVisible();
  await expect(tabs.getByRole('tab', { name: /Internal\s*1/ })).toBeVisible();
  /* Without answered_calls from the server the tile is honest about the legacy figure. */
  await expect(page.getByText('Answered Incoming', { exact: true })).toBeVisible();
  await expect(page.getByText('Answered Calls', { exact: true })).toHaveCount(0);
});

test('P9 Call history: with answered_calls from the server the tile counts every answered call', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/phone/history', { extra: p9Routes({ ...P9_STATS, answered_calls: 1 }) });
  const tile = page.locator('div', { has: page.getByText('Answered Calls', { exact: true }) }).last();
  await expect(page.getByText('Answered Calls', { exact: true })).toBeVisible();
  await expect(tile).toContainText('1');
});

test('P9 Received tab: the list’s own pills read Missed and Voicemail', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/phone/history?tab=in', { extra: p9Routes(P9_STATS) });
  const cells = page.locator('tbody td');
  await expect(cells.filter({ hasText: /^missed$/i })).toHaveCount(1);
  await expect(cells.filter({ hasText: /^voicemail$/i })).toHaveCount(1);
  await expect(cells.filter({ hasText: /^answered$/i })).toHaveCount(0);
  await expect(page.getByRole('tablist').first().getByRole('tab', { name: /Received\s*2/ })).toBeVisible();
});

/* ---------------------------------------------------------------- P10 */

const ymd = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);

/* report/calls/summary as tenant-api answers it, for whatever range was asked. */
const summaryRoute = (buckets?: (b: any) => any[]) => async (p: Page) => {
  await p.route(/\/api\/tenant\/report\/calls\/summary/, (route) => {
    const b = body(route);
    const list = buckets ? buckets(b) : [{ start: `${b.from} 09:00`, in: 3, out: 2, internal: 1, missed: 1 }];
    const sum = (k: string) => list.reduce((s: number, x: any) => s + (Number(x[k]) || 0), 0);
    return route.fulfill(
      ok({
        range: { from: b.from, to: b.to, tz: 'UTC', interval: b.interval || 'day' },
        scope: { level: 'company', role: 'ADMIN' },
        totals: { calls: sum('in') + sum('out') + sum('internal'), in: sum('in'), out: sum('out'), internal: sum('internal'), answered: 3, missed: sum('missed'), abandoned: 0, flowed_out: 0, voicemail: 0, blocked: 0, talk_seconds: 600, charge: 0 },
        buckets: list,
        heat: [{ dow: 1, hour: 9, count: 6 }],
        outcomes: [{ key: 'answered', status: 'Answered', count: 3 }],
      }),
    );
  });
};

test('P10 Calls & numbers: the Missed tile opens Call history on the tile’s dates', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/phone/calls', { extra: summaryRoute() });
  await page.getByRole('button', { name: /Missed or abandoned/ }).click();
  await expect(page).toHaveURL(/\/analytics\/phone\/history\?.*tab=missed/);
  await expect(page).toHaveURL(/[?&]range=today/);

  await page.goto('/analytics/phone/calls?range=30d');
  await page.getByRole('button', { name: /Missed or abandoned/ }).click();
  await expect(page).toHaveURL(/[?&]range=30d/);
  await expect(page).toHaveURL(/tab=missed/);
});

test('P10 Call history KPI tiles keep the shown dates', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/phone/history?tab=out&range=30d', { extra: p9Routes(P9_STATS) });
  await page.getByRole('button', { name: /^Voicemails/ }).click();
  await expect(page).toHaveURL(/tab=voicemail/);
  await expect(page).toHaveURL(/[?&]range=30d/);
});

const OLD_LEG = {
  xml_cdr_uuid: 'cdr-old-1', sipcall_id: 'old-1', direction: 'Outbound', start_stamp: `${ymd(15)}T10:00:00.000Z`, extension: '1001', caller_id_number: '13159616248',
  display_caller_number: '12568081285', destination_number: '12568081285', billsec: '00:00:40', duration: 50, status: 'SUCCESS', is_voicemail: 0, charge: '0', mos: null,
};
const legsRoute = (legs: Record<string, any[]>) => async (p: Page) => {
  await p.route(/\/api\/tenant\/report\/history\/([^/?#]+)/, (route) => {
    const id = decodeURIComponent(route.request().url().match(/history\/([^/?#]+)/)?.[1] || '');
    if (legs[id]) return route.fulfill(ok({ success: true, message: 'Call history retrieved successfully.', data: legs[id] }));
    return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ success: false, data: { message: 'Failed. Call not found.' } }) });
  });
};

test('P10 Call panel: Open in Call history lands on dates that hold the call', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/phone/calls?tab=calls&range=7d&call=old-1', { extra: legsRoute({ 'old-1': [OLD_LEG] }) });
  const link = page.getByRole('dialog').getByRole('link', { name: 'Open in Call history' });
  await expect(link).toHaveAttribute('href', new RegExp(`tab=out.*range=custom&from=${ymd(15)}&to=${ymd(15)}`));
  await link.click();
  await expect(page).toHaveURL(new RegExp(`range=custom&from=${ymd(15)}`));
});

test('P10 Call panel: a call inside the page’s dates keeps the page’s range', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/phone/calls?tab=calls&range=30d&call=old-1', { extra: legsRoute({ 'old-1': [OLD_LEG] }) });
  const link = page.getByRole('dialog').getByRole('link', { name: 'Open in Call history' });
  await expect(link).toHaveAttribute('href', /tab=out&range=30d$/);
});

/* ---------------------------------------------------------------- P11 */

test('P11 Calls & numbers on Today asks for its figures again without a reload; a past range does not', async ({ page }) => {
  const asked: any[] = [];
  await open(page, 'ADMIN', '/analytics/phone/calls?range=today', {
    extra: async (p, w) => {
      await summaryRoute()(p);
      await p.route(/\/api\/tenant\/report\/calls\/summary/, (route) => {
        asked.push({ ...body(route), at: Date.now() });
        return route.fallback();
      });
      void w;
    },
  });
  await expect.poll(() => asked.length, { timeout: 10_000 }).toBeGreaterThanOrEqual(1);
  const first = asked.length;
  /* The 15 s timer: at least one more ask inside 25 s, with no reload. */
  await expect.poll(() => asked.length, { timeout: 25_000, intervals: [1000] }).toBeGreaterThan(first);

  await page.goto('/analytics/phone/calls?range=yesterday');
  await expect.poll(() => asked.filter((b) => b.from === ymd(1)).length, { timeout: 10_000 }).toBeGreaterThanOrEqual(1);
  const past = asked.filter((b) => b.from === ymd(1)).length;
  await page.waitForTimeout(17_000);
  expect(asked.filter((b) => b.from === ymd(1)).length, 'a past range is not asked again on a timer').toBe(past);
});

test('P11 Call history on Today: tab counts and the list are asked again without a reload', async ({ page }) => {
  const stats: number[] = [];
  const lists: number[] = [];
  await open(page, 'ADMIN', '/analytics/phone/history?range=today', {
    extra: async (p) => {
      await p9Routes(P9_STATS)(p);
      await p.route(/\/api\/tenant\/report\/call-list/, (route) => {
        const b = body(route);
        (Number(b.limit) === 1 ? stats : lists).push(Date.now());
        return route.fallback();
      });
    },
  });
  await expect.poll(() => stats.length, { timeout: 10_000 }).toBeGreaterThanOrEqual(1);
  await expect.poll(() => lists.length, { timeout: 10_000 }).toBeGreaterThanOrEqual(1);
  const s0 = stats.length;
  const l0 = lists.length;
  await expect.poll(() => stats.length, { timeout: 25_000, intervals: [1000] }).toBeGreaterThan(s0);
  await expect.poll(() => lists.length, { timeout: 25_000, intervals: [1000] }).toBeGreaterThan(l0);
});

/* ---------------------------------------------------------------- P22 */

/* UCaaS 3 id 508: an answered incoming call nobody on an extension took; the
   recorder wrote the caller's number into extension. */
const LEG_508 = {
  xml_cdr_uuid: 'cdr-508', sipcall_id: 'call-508', direction: 'Inbound', start_stamp: at(30), extension: '16592427181', caller_id_number: '16592427181',
  display_caller_number: '16592427181', caller_destination: null, destination_number: '13159616248', forward_type: null, forward_value: null, forward_name: null,
  contact_name: 'hamza user', billsec: '00:00:06', duration: 8, status: 'SUCCESS', is_voicemail: 0, charge: '0', mos: null,
};
const LEG_TO_PERSON = {
  ...LEG_508, xml_cdr_uuid: 'cdr-509', sipcall_id: 'call-509', extension: '1002', destination_number: '1002', caller_destination: '+13159616248', billsec: '00:01:10',
};

test('P22 Call panel opened from the address: Agent is nobody, not the caller; To is the company number', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/phone/calls?tab=calls&call=call-508', { extra: legsRoute({ 'call-508': [LEG_508], 'call-509': [LEG_TO_PERSON] }) });
  const d = page.getByRole('dialog');
  await expect(d.getByText('Incoming call')).toBeVisible();
  const grid = d.locator('.ab-cd-grid');
  await expect(grid.locator('dt', { hasText: /^Agent$/ }).locator('xpath=following-sibling::dd[1]')).toHaveText('Nobody');
  const toCell = grid.locator('dt', { hasText: /^To$/ }).locator('xpath=following-sibling::dd[1]');
  await expect(toCell).not.toHaveText(/Not recorded/);
  await expect(toCell).toContainText(/315.?961.?6248/);
  await expect(toCell).not.toContainText(/659.?242.?7181/);
  const route = d.getByTestId('call-route');
  await expect(route).not.toContainText(/Answered by[^]*659.?242.?7181/);
  await expect(route).toContainText('Not answered by a person');
  await shot(page, 'f2-p22-panel');

  /* A call a person took still names them. */
  await page.goto('/analytics/phone/calls?tab=calls&call=call-509');
  const d2 = page.getByRole('dialog');
  await expect(d2.locator('.ab-cd-grid dt', { hasText: /^Agent$/ }).locator('xpath=following-sibling::dd[1]')).toContainText('Grace Hopper');
  await expect(d2.getByTestId('call-route')).toContainText(/Answered by[^]*Grace Hopper/);
});

/* ---------------------------------------------------------------- P27 */

const openBoard = async (page: Page, boards: any[], id: string, callStats: Record<string, unknown>) => {
  await mockApi(page, { planFeatures: PLAN, myRecord: { settings: { analytics: { dashboards: boards } } } });
  await page.route('**/api/tenant/report/call-list', (route) =>
    route.fulfill(ok({ rows: [], total: 0, totalItems: Number(callStats.total_calls) || 0, page: 1, limit: 1000, totalPages: 1, call_stats: callStats })),
  );
  await signedIn(page);
  await page.goto(`/analytics/dashboards?section=phone&d=${id}`);
  await expect(page.getByRole('heading', { name: boards.find((b) => b.id === id).name })).toBeVisible();
};

test('P27 Dashboard Calls logged: "N in · M out" adds up to the figure, and says internal calls are not in it', async ({ page }) => {
  const board = { id: 'board-p27', name: 'Phone board', section: 'phone', range: '30d', widgets: [{ id: 'ph-calls', size: 's', w: 3, h: 3 }] };
  /* UCaaS 3, Last 30 Days: 3 answered in + 4 missed + 1 voicemail + 107 out = 115. */
  await openBoard(page, [board], 'board-p27', { total_calls: 115, inbound_calls: 3, outbound_calls: 107, missed_calls: 4, voicemail: 1 });
  const w = page.locator('article.ab-d-w[data-widget="ph-calls"]');
  await expect(w).toContainText('115');
  await expect(w).toContainText('8 in · 107 out');
  await expect(w).toContainText('internal not counted');
});

/* ---------------------------------------------------------------- P37 */

test('P37 Call volume, Hour of day over Last 7 Days: 24 bars 00-23 with every day added in', async ({ page }) => {
  /* One bucket per hour of the 7 days asked for (Last 7 Days is 7 calendar days since P14); 1 incoming call at 11:00 every day, 2 outgoing at 15:00 on two days. */
  const hourly = (b: any) => {
    const out: any[] = [];
    const start = new Date(`${b.from}T00:00:00Z`).getTime();
    const end = new Date(`${b.to}T23:00:00Z`).getTime();
    for (let t = start, day = 0; t <= end; t += 3_600_000) {
      const d = new Date(t);
      const h = d.getUTCHours();
      if (h === 0 && t !== start) day += 1;
      const stamp = `${d.toISOString().slice(0, 10)} ${String(h).padStart(2, '0')}:00`;
      out.push({ start: stamp, in: h === 11 ? 1 : 0, out: h === 15 && day < 2 ? 2 : 0, internal: 0, missed: 0 });
    }
    return out;
  };
  await open(page, 'ADMIN', '/analytics/phone/calls?range=7d&interval=hour', { extra: summaryRoute(hourly) });
  const panel = page.locator('.ab-panel', { has: page.getByText('Calls by hour of day', { exact: true }) });
  await expect(panel).toBeVisible();
  await expect(panel.locator('rect.ab-hit')).toHaveCount(24);
  await panel.locator('rect.ab-hit').nth(11).hover();
  await expect(page.getByText(/11:00/).last()).toBeVisible();
  await expect(page.getByText(/Incoming: 7/).last()).toBeVisible();
  await panel.locator('rect.ab-hit').nth(15).hover();
  await expect(page.getByText(/Outgoing: 4/).last()).toBeVisible();
  await fits(page, 'Calls & numbers hour of day');
  await shot(page, 'f2-p37-hour-of-day');
});

test('P37 Today keeps its own hours (no folding needed)', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/phone/calls?range=today', {
    extra: summaryRoute((b) => [9, 10, 11].map((h) => ({ start: `${b.from} ${h}:00`, in: 1, out: 0, internal: 0, missed: 0 }))),
  });
  const panel = page.locator('.ab-panel', { has: page.getByText('Calls by hour', { exact: true }) });
  await expect(panel.locator('rect.ab-hit')).toHaveCount(3);
});

/* ---------------------------------------------------------------- P38 */

test('P38 People & groups: per-person tiles divide by the people who called; short talk prints seconds', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/phone/people?range=7d', {
    extra: async (p) => {
      await p.route(/\/api\/tenant\/report\/calls\/users/, (route) =>
        route.fulfill(
          ok({
            rows: [
              { user_uuid: 'bbbbbbbb-0000-0000-0000-000000000002', extension: '1002', in: 1, out: 0, internal: 0, missed: 0, voicemail: 0, talk_seconds: 6, sms_sent: null, sms_received: null },
              { user_uuid: 'cccccccc-2222-0000-0000-000000000003', extension: '1003', in: 0, out: 2, internal: 0, missed: 0, voicemail: 0, talk_seconds: 49, sms_sent: null, sms_received: null },
            ],
          }),
        ),
      );
    },
  });
  const kpi = (label: string) => page.locator('.ab-kpi', { has: page.locator('.ab-kl', { hasText: new RegExp(`^${label}$`) }) });
  await expect(kpi('Active people').locator('.ab-kv')).toHaveText('2 of 5');
  /* 3 calls by the 2 who called: 1.5, not 3 / 5 = 0.6. */
  await expect(kpi('Calls per person').locator('.ab-kv')).toHaveText('1.5');
  await expect(kpi('Calls per person')).toContainText('per active person (2)');
  /* 55 s / 2 = 28 s, not "0m". */
  await expect(kpi('Talk per person').locator('.ab-kv')).toHaveText('28s');
  const table = page.locator('table').first();
  await expect(table.locator('tr', { hasText: 'Grace Hopper' })).toContainText('6s');
  await expect(table.locator('tr', { hasText: 'Alan Turing' })).toContainText('49s');
  await fits(page, 'People & groups');
});

/* ------------------------------------------------- AN-PG-1 SMS columns */

/* tenant-api MCM_TENANT_SMS_PER_PERSON_V1: report/calls/users carries each
   person's texts from sms-api's message log and says so (sms_counted). A
   person who only texted has a row with no calls. */
const smsUsers = (rows: unknown[], counted = true) => async (p: Page) => {
  await p.route(/\/api\/tenant\/report\/calls\/users/, (route) => route.fulfill(ok({ rows, ...(counted ? { sms_counted: true } : {}) })));
};
const SMS_ROWS_USERS = [
  { user_uuid: 'bbbbbbbb-0000-0000-0000-000000000002', extension: '1002', in: 1, out: 2, internal: 0, missed: 0, voicemail: 0, talk_seconds: 60, sms_sent: 3, sms_received: 1 },
  { user_uuid: 'cccccccc-2222-0000-0000-000000000003', extension: '1003', in: 0, out: 0, internal: 0, missed: 0, voicemail: 0, talk_seconds: 0, sms_sent: 2, sms_received: 0 },
];
/* textContent: the headings are upper-cased by CSS only. */
const headings = async (page: Page) => (await page.locator('table').first().locator('thead th').allTextContents()).map((t) => t.trim());
const cellsOf = async (page: Page, name: string) => (await page.locator('table').first().locator('tr', { hasText: name }).locator('td').allTextContents()).map((t) => t.trim());

test('AN-PG-1 People & groups: SMS sent / SMS received columns from the users report; people with no texts read 0', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/phone/people?range=7d', { extra: smsUsers(SMS_ROWS_USERS) });
  await expect(page.locator('table').first().locator('tr', { hasText: 'Grace Hopper' })).toBeVisible();
  expect(await headings(page)).toEqual(['Person', 'In', 'Out', 'Internal', 'Missed', 'Talk time', 'Voicemails', 'SMS sent', 'SMS received']);
  expect((await cellsOf(page, 'Grace Hopper')).slice(7)).toEqual(['3', '1']);
  /* Alan only texted: his row is there with no calls, and he is not an active (calling) person. */
  expect((await cellsOf(page, 'Alan Turing')).slice(1)).toEqual(['0', '0', '0', '0', '0m', '0', '2', '0']);
  /* Nobody else texted: 0, not a blank cell. */
  for (const name of ['Ada Lovelace', 'Katherine Johnson', 'Dorothy Vaughan']) expect((await cellsOf(page, name)).slice(7), name).toEqual(['0', '0']);
  const kpi = (label: string) => page.locator('.ab-kpi', { has: page.locator('.ab-kl', { hasText: new RegExp(`^${label}$`) }) });
  await expect(kpi('Active people').locator('.ab-kv')).toHaveText('1 of 5');
  await fits(page, 'People & groups');
  await page.setViewportSize({ width: 1365, height: 615 });
  await fits(page, 'People & groups at 1365x615');
  await shot(page, 'an-pg-1-sms-columns');
});

test('AN-PG-1 People & groups: the SMS columns in dark at 1365x615', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('mcm-theme', 'dark'); } catch { /* none */ } });
  await open(page, 'ADMIN', '/analytics/phone/people?range=7d', { extra: smsUsers(SMS_ROWS_USERS) });
  await page.setViewportSize({ width: 1365, height: 615 });
  const head = page.locator('table').first().locator('thead th', { hasText: 'SMS received' });
  await expect(head).toBeVisible();
  const color = await head.evaluate((el) => getComputedStyle(el).color);
  expect(color, 'the heading is not drawn black on dark').not.toBe('rgb(0, 0, 0)');
  await fits(page, 'People & groups dark 1365x615');
  await shot(page, 'an-pg-1-sms-columns-dark');
});

test('AN-PG-1 People & groups: texts counted but nobody texted or called - the columns still show, all 0', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/phone/people?range=7d', { extra: smsUsers([]) });
  await expect(page.locator('table').first().locator('tr', { hasText: 'Grace Hopper' })).toBeVisible();
  const h = await headings(page);
  expect(h.slice(-2)).toEqual(['SMS sent', 'SMS received']);
  const i = h.indexOf('SMS sent');
  expect((await cellsOf(page, 'Grace Hopper')).slice(i)).toEqual(['0', '0']);
});

test('AN-PG-1 People & groups: a server that does not count texts (sms null, no sms_counted) keeps the columns hidden', async ({ page }) => {
  const rows = SMS_ROWS_USERS.map((r) => ({ ...r, sms_sent: null, sms_received: null })).slice(0, 1);
  await open(page, 'ADMIN', '/analytics/phone/people?range=7d', { extra: smsUsers(rows, false) });
  await expect(page.locator('table').first().locator('tr', { hasText: 'Grace Hopper' })).toBeVisible();
  expect(await headings(page)).not.toContain('SMS sent');
  expect(await headings(page)).not.toContain('SMS received');
});

test('AN-PG-1 My usage (agent): only their own texts', async ({ page }) => {
  await open(page, 'AGENT', '/analytics/phone/people?range=7d', {
    extra: smsUsers([{ user_uuid: 'aaaaaaaa-0000-0000-0000-000000000001', extension: '1001', in: 0, out: 1, internal: 0, missed: 0, voicemail: 0, talk_seconds: 12, sms_sent: 4, sms_received: 2 }]),
  });
  const table = page.locator('table').first();
  await expect(table.locator('tbody tr')).toHaveCount(1);
  const h = await headings(page);
  const i = h.indexOf('SMS sent');
  expect(i).toBeGreaterThan(0);
  expect((await table.locator('tbody tr').first().locator('td').allTextContents()).map((t) => t.trim()).slice(i)).toEqual(['4', '2']);
});

/* ---------------------------------------------------------------- P39 */

test('P39 Person Calls tab: Missed and Voicemail chips carry counts like the others', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/people/bbbbbbbb-0000-0000-0000-000000000002?tab=calls');
  const chips = page.getByRole('group', { name: 'Call type' });
  await expect(chips.getByRole('button', { name: /^Incoming\s*2$/ })).toBeVisible();
  /* Grace in the calls by person report: missed 1, voicemail 0. */
  await expect(chips.getByRole('button', { name: /^Missed\s*1$/ })).toBeVisible();
  await expect(chips.getByRole('button', { name: /^Voicemail\s*0$/ })).toBeVisible();
  await fits(page, 'Person calls');
});

/* ---------------------------------------------------------------- P41 */

const exact41 = (i: number) => ({
  id: `c41-${i}`, sipcall_id: `c41-${i}`, start: new Date(Date.now() - (i + 1) * 60000).toISOString(), end: new Date(Date.now() - i * 60000).toISOString(),
  direction: i % 2 ? 'out' : 'in', outcome: 'answered',
  from: i % 2 ? { number: '1001', name: 'Ada Lovelace', extension: '1001' } : { number: `+1415555${1000 + i}`, name: null, extension: null },
  to: i % 2 ? { number: `+1212555${2000 + i}`, name: null, extension: null } : { number: '+13155550100', name: 'Grace Hopper', extension: '1002' },
  did: '+13155550100', route: null, agent: { extension: '1002', name: 'Grace Hopper' }, talk_seconds: 60,
  wait_seconds: i % 2 ? null : undefined, mos: null, charge: 0.01, has_recording: false, legs: 1,
});
const list41 = async (p: Page) => {
  await summaryRoute()(p);
  await p.route(/\/api\/tenant\/report\/calls\/list/, (route) => {
    const b = body(route);
    const all = Array.from({ length: 6 }, (_, i) => exact41(i)).filter((r) => !b.direction || b.direction === 'all' || r.direction === b.direction);
    return route.fulfill(ok({ range: { from: b.from, to: b.to, tz: b.tz }, scope: { level: 'company' }, page: b.page, limit: b.limit, total: all.length, totals: { calls: 6, in: 3, out: 3, internal: 0 }, rows: all }));
  });
};

test('P41 All calls: the chip is in the address, survives a reload, and the export keeps it with Route / Wait filled', async ({ page }) => {
  const { recorder } = await open(page, 'ADMIN', '/analytics/phone/calls?tab=calls', { caps: { 'calls-list': true }, extra: list41 });
  const chips = page.getByRole('group', { name: 'Call type' });
  await chips.getByRole('button', { name: /^Outgoing/ }).click();
  await expect(page).toHaveURL(/[?&]kind=out/);
  await page.reload();
  await expect(page.getByRole('group', { name: 'Call type' }).getByRole('button', { name: /^Outgoing/ })).toHaveAttribute('aria-pressed', 'true');

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export' }).click()]);
  const lines = readFileSync(await download.path(), 'utf8').trim().split(/\r?\n/);
  const head = lines[0].split(',').map((h) => h.replace(/"/g, ''));
  const iRoute = head.indexOf('Route');
  const iWait = head.indexOf('Wait');
  expect(iRoute).toBeGreaterThan(-1);
  expect(lines.length).toBe(4);
  for (const line of lines.slice(1)) {
    const cells = line.split(',').map((c) => c.replace(/"/g, ''));
    expect(cells[iRoute]).toBe('Direct');
    expect(cells[iWait]).toBe('Not applicable');
  }
  await expect.poll(() => (recorder.lastBody('/api/update-user-setting') as any)?.value?.analytics?.exports?.[0]?.query || '').toMatch(/kind=out/);
});

test('P41 People: search, status and sort are in the address and reopen as they were', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/people');
  const table = page.getByTestId('people-table');
  await expect(table.locator('tbody tr').first()).toBeVisible();
  await page.getByRole('searchbox', { name: 'Find a person' }).fill('grace');
  await expect(page).toHaveURL(/[?&]q=grace/);
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await page.reload();
  await expect(page.getByRole('searchbox', { name: 'Find a person' })).toHaveValue('grace');
  await expect(page.getByTestId('people-table').locator('tbody tr')).toHaveCount(1);
});

test('P41 Saved views say which chip and People filters they hold', async ({ page }) => {
  const savedViews = [
    { id: 'v1', name: 'Outgoing today', path: '/analytics/phone/calls', query: 'tab=calls&range=today&kind=out', savedAt: '2026-10-24T08:00:00.000Z' },
    { id: 'v2', name: 'Testing people', path: '/analytics/people', query: 'group=dep-sales&status=available&sort=calls-desc', savedAt: '2026-10-24T08:01:00.000Z' },
  ];
  await mockApi(page, { planFeatures: PLAN, myRecord: { settings: { analytics: { savedViews } } } });
  await signedIn(page);
  await page.goto('/analytics/library/saved');
  await expect(page.locator('tr', { hasText: 'Outgoing today' })).toContainText('Calls: Outgoing');
  const people = page.locator('tr', { hasText: 'Testing people' });
  await expect(people).toContainText('Group chosen');
  await expect(people).toContainText('Status: Available');
  await expect(people).toContainText('Sorted by Calls, reversed');
  await expect(people).not.toContainText('Default filters');
});

test('P41 Person Today export writes times as the strip shows them, not raw UTC', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/people/bbbbbbbb-0000-0000-0000-000000000002');
  await expect(page.getByRole('button', { name: 'Export' })).toBeEnabled();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export' }).click()]);
  const lines = readFileSync(await download.path(), 'utf8').trim().split(/\r?\n/);
  expect(lines.length).toBeGreaterThan(1);
  for (const line of lines.slice(1)) {
    const time = line.split(',')[0].replace(/"/g, '');
    expect(time).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  }
});

/* ---------------------------------------------------------------- P44 */

test('P44 Call quality: Worst calls show when, who and which way (Call-ID only in the export); one wording for Good', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/phone/quality?range=7d', {
    caps: { 'calls-quality': true },
    extra: async (p) => {
      await p.route(/\/api\/tenant\/report\/calls\/quality/, (route) =>
        route.fulfill(
          ok({
            avg_mos: 4.3, measured: 17, poor: 2, dropped: 0,
            bands: [{ band: 'good', count: 15 }, { band: 'fair', count: 0 }, { band: 'poor', count: 2 }],
            by_office: [{ office: 'London', calls: 17, avg_mos: 4.3, poor: 2, jitter_ms: 3 }],
            by_direction: [{ direction: 'out', label: 'Outgoing', calls: 17, avg_mos: 4.3, poor: 2, jitter_ms: 3 }],
            worst: [
              { sipcall_id: '66ac4087-461c-1240-bd93-0cc47ac36cf8', user: 'Ada Lovelace', extension: '1001', direction: 'out', mos: 2.1, jitter_ms: 40, has_recording: false, start_stamp: new Date(Date.now() - 3 * 3600_000).toISOString() },
              { sipcall_id: 'l152vvhh9uk7vpht53ar', user: 'Grace Hopper', extension: '1002', direction: 'in', mos: 3.1, jitter_ms: 20, has_recording: true, start_stamp: new Date(Date.now() - 5 * 3600_000).toISOString() },
            ],
            thresholds: { good_above: 4, poor_below: 3.6 },
          }),
        ),
      );
    },
  });
  const worst = page.locator('.ab-panel', { has: page.getByText('Worst calls', { exact: true }) });
  await expect(worst.locator('tbody tr')).toHaveCount(2);
  await expect(worst).not.toContainText('66ac4087');
  await expect(worst).not.toContainText('l152vvhh9uk7vpht53ar');
  const first = worst.locator('tbody tr').first();
  await expect(first).toContainText('Ada Lovelace');
  await expect(first).toContainText('Outgoing');
  await expect(first.getByRole('link')).toHaveAttribute('href', /\/analytics\/phone\/calls\?tab=calls&call=66ac4087-461c-1240-bd93-0cc47ac36cf8/);
  await expect(worst.locator('tbody tr').nth(1)).toContainText('Incoming');
  /* Tile, band, Overview and Targets say the same rule (owner, 26 Oct 2026): 4.0 itself is good. */
  await expect(page.getByText('4.0 or more is good')).toBeVisible();
  await expect(page.getByText('Good (4.0 or more)')).toBeVisible();
  await expect(page.getByText(/above 4\.0/)).toHaveCount(0);
  await fits(page, 'Call quality');

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export' }).click()]);
  const csv = readFileSync(await download.path(), 'utf8');
  expect(csv).toContain('66ac4087-461c-1240-bd93-0cc47ac36cf8');
});

/* ---------------------------------------------------------------- P50 */

test('P50 A blank dashboard says it is empty until widgets are added, before and while editing', async ({ page }) => {
  const board = { id: 'board-blank', name: 'Blank board', section: 'cc', range: 'today', widgets: [] };
  await mockApi(page, { planFeatures: PLAN, myRecord: { settings: { analytics: { dashboards: [board] } } } });
  await signedIn(page);
  await page.goto('/analytics/dashboards?section=cc&d=board-blank');
  await expect(page.getByRole('heading', { name: 'Blank board' })).toBeVisible();
  await expect(page.getByText('This dashboard is empty until widgets are added.')).toBeVisible();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'This dashboard is empty until widgets are added.' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Add .* widget/ })).toBeVisible();
  await shot(page, 'f2-p50-blank-edit');
});

/* ---------------------------------------------------------------- P51 */

test('P51 Calls & presence › Groups lists people in no group under "No group"', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/phone/live?tab=groups');
  const groups = page.getByTestId('presence-group');
  /* Sales and Support, then No group (Dorothy Vaughan is in neither). */
  await expect(groups).toHaveCount(3);
  const none = groups.last();
  await expect(none).toContainText('No group');
  await expect(none).toContainText('1 person');
  await none.getByRole('button').first().click();
  await expect(none).toContainText('Dorothy Vaughan');
  await fits(page, 'Groups tab');
});
