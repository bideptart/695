import { expect, test, type Route } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { ME_UUID, OTHER_UUID } from './support/api-mock';
import { ALAN, KATH, fits, json, menu, ok, open, tile } from './support/people-world';

/*
 * The faults the real-data test of Analytics found (20 Oct 2026), answered in
 * the shapes the INSTALLED servers send (tenant v4, gateway v4; gateway v5
 * where a test says so):
 *
 *  - report/agents: tenant-api's Joi refuses `filters`; the page follows ?range=.
 *  - call-script/answers-report: campaign-api refuses `text_limit` and answers rows.
 *  - /api/user/list is the whole company; a sub-admin the call reports cut to
 *    "own" sees only themself, and another person's page refuses them.
 *  - Export on All calls writes every call in the range and notes it.
 *  - History follows ?range=, Internal included.
 *  - gateway v5: people/reach is the reach; deleted queues are named and counted.
 */

test.use({ timezoneId: 'UTC', viewport: { width: 1366, height: 768 } });

const body = (route: Route) => {
  try {
    return route.request().postDataJSON() || {};
  } catch {
    return {};
  }
};
const daysAgo = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const today = () => new Date().toISOString().slice(0, 10);

/* ------------------------------------------------------------------ reach */

test('sub-admin the server cuts to own calls: People lists only them, another person’s page refuses, campaign totals are not shown', async ({ page }) => {
  await open(page, 'SUB-ADMIN', '/analytics/people', { usersScope: 'own' });
  const table = page.getByTestId('people-table');
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await expect(table.locator(`tr[data-person="${ME_UUID}"]`)).toContainText('Ada Lovelace');
  await expect(table).not.toContainText('Grace Hopper');
  await expect(tile(page, 'People').locator('.ab-kv')).toHaveText('1');
  await expect(page.getByTestId('scope-chip').first()).toHaveText('Only your own');

  /* The admin's (and anyone else's) page: the page's own refusal, nothing about them. */
  await page.goto(`/analytics/people/${OTHER_UUID}`);
  await expect(page.getByTestId('person-out-of-scope')).toBeVisible();
  await expect(page.getByTestId('person-out-of-scope')).toContainText('yourself');
  await expect(page.getByRole('button', { name: /Start coaching/ })).toHaveCount(0);
  await expect(page.getByText('Grace Hopper')).toHaveCount(0);

  /* Calls & presence: the same one person. */
  await page.goto('/analytics/phone/live');
  await expect(page.getByTestId('presence-table').locator('tbody tr')).toHaveCount(1);
  await expect(page.getByTestId('presence-table')).not.toContainText('Grace Hopper');

  /* Company-wide campaign totals are not drawn for an own reach. */
  await page.goto('/analytics/contact-centre/campaigns-live');
  await expect(page.getByTestId('company-figures-only')).toBeVisible();
  await fits(page, 'Campaigns now, own reach');
});

test('location admin: People is cut to their office by the client rule when the server does not list the reach', async ({ page }) => {
  /* The user list answers everyone (as the real one does); the manager sits at London. */
  await open(page, 'MANAGER', '/analytics/people');
  const table = page.getByTestId('people-table');
  await expect(table.locator('tbody tr')).toHaveCount(3);
  await expect(table).not.toContainText('Alan Turing');
  await expect(table).not.toContainText('Katherine Johnson');
  await page.goto(`/analytics/people/${ALAN}`);
  await expect(page.getByTestId('person-out-of-scope')).toBeVisible();
});

test('gateway v5 people/reach: the server’s list is the reach', async ({ page }) => {
  const asked: any[] = [];
  await open(page, 'SUB-ADMIN', '/analytics/people', {
    caps: { 'people-reach': true },
    extra: async (p) => {
      await p.route(/\/api\/analytics\/people\/reach/, (route) => {
        asked.push(body(route));
        return route.fulfill(
          ok({
            scope: 'group',
            role: 'SUB-ADMIN',
            total: 2,
            rows: [
              { uuid: ME_UUID, first_name: 'Ada', last_name: 'Lovelace', extension: '1001', site_uuid: 'site-London' },
              { uuid: ALAN, first_name: 'Alan', last_name: 'Turing', extension: '1003', site_uuid: 'site-New York' },
            ],
          }),
        );
      });
    },
  });
  const table = page.getByTestId('people-table');
  await expect(table.locator('tbody tr')).toHaveCount(2);
  await expect(table).toContainText('Alan Turing');
  await expect(table).not.toContainText('Grace Hopper');
  expect(asked.length).toBeGreaterThan(0);
  await page.goto(`/analytics/people/${KATH}`);
  await expect(page.getByTestId('person-out-of-scope')).toBeVisible();
  await page.goto(`/analytics/people/${ALAN}`);
  await expect(page.getByRole('heading', { name: 'Alan Turing', level: 1 })).toBeVisible();
});

/* ---------------------------------------------- CC › Agent performance */

test('Contact centre › Agent performance: report/agents is asked without `filters`, for the page’s range, and search narrows the rows', async ({ page }) => {
  const sent: any[] = [];
  await open(page, 'ADMIN', '/analytics/contact-centre/agents?range=30d', {
    extra: async (p) => {
      await p.route(/\/api\/tenant\/report\/agents/, (route) => {
        const b = body(route);
        sent.push(b);
        /* tenant-api's schema (schemas/Calls.js reportAgents) refuses unknown keys. */
        const allowed = ['page', 'limit', 'sort', 'filter', 'filter_date', 'timezone', 'extensions'];
        const bad = Object.keys(b).find((k) => !allowed.includes(k));
        if (bad) return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ success: false, error: { message: `"${bad}" is not allowed` } }) });
        return route.fulfill(
          ok({
            totalItems: 2,
            totalPages: 1,
            rows: [
              { uuid: OTHER_UUID, first_name: 'Grace', last_name: 'Hopper', extension: '1002', stats: { total_calls: 12, outgoing_calls: 2, answered_calls: 10, incoming_calls: 10, incoming_answered_calls: 10, time_on_calls_raw: 3600 } },
              { uuid: ALAN, first_name: 'Alan', last_name: 'Turing', extension: '1003', stats: { total_calls: 6, outgoing_calls: 1, answered_calls: 5, incoming_calls: 5, incoming_answered_calls: 5, time_on_calls_raw: 1500 } },
            ],
          }),
        );
      });
    },
  });
  await expect(page.getByText('Grace Hopper').first()).toBeVisible();
  await expect(page.getByText('No agent reports found')).toHaveCount(0);
  expect(sent.length).toBeGreaterThan(0);
  const first = sent[0];
  expect(first).not.toHaveProperty('filters');
  expect(first.filter_date.from).toBe(daysAgo(29));
  expect(first.filter_date.to.slice(0, 10)).toBe(today());

  await page.getByRole('textbox', { name: 'Search', exact: true }).fill('gra');
  await expect(page.getByText('Alan Turing')).toHaveCount(0, { timeout: 5000 });
  await expect(page.getByText('Grace Hopper').first()).toBeVisible();
  expect(sent.every((b) => !('filters' in b))).toBe(true);
});

/* ------------------------------------------------------- Script answers */

const SCRIPT = {
  _id: '0123456789abcdef01234567',
  name: 'Renewal survey',
  status: 'published',
  script: [
    { type: 'input', kind: 'dropdown', key: 'interest', label: 'Interest', options: ['High', 'Low'], children: [{ text: '' }] },
    { type: 'input', kind: 'checkbox', key: 'consent', label: 'Consent to call back', children: [{ text: '' }] },
  ],
};
const answerRow = (i: number, interest: string, consent: boolean) => ({
  id: `n-${i}`,
  at: new Date(Date.now() - i * 3600000).toISOString(),
  contactName: `Lead ${i}`,
  contactPhone: `+1555000${i}`,
  contactId: null,
  campaignNumberId: null,
  source: 'campaign',
  service: { id: 'camp-1', name: 'Autumn push', type: 'CAMPAIGN' },
  agent: { name: 'Grace Hopper', extension: '1002', uuid: OTHER_UUID },
  outcome: 'Interested',
  scriptId: SCRIPT._id,
  answers: { interest, consent },
});

test('Quality › Script answers: the request carries only fields campaign-api accepts, and the tallies are counted from its rows', async ({ page }) => {
  const sent: any[] = [];
  await open(page, 'ADMIN', '/analytics/contact-centre/quality?tab=scripts', {
    caps: { 'script-answers-report': true },
    extra: async (p) => {
      await p.route(/\/api\/campaign\/call-script\/list/, (route) => route.fulfill(ok({ rows: [SCRIPT], total: 1 })));
      await p.route(/\/api\/campaign\/call-script\/answers-report/, (route) => {
        const b = body(route);
        sent.push(b);
        const allowed = ['scriptId', 'campaignNumberIds', 'contactIds', 'contactPhones', 'serviceIds', 'from', 'to', 'max_rows'];
        const bad = Object.keys(b).find((k) => !allowed.includes(k));
        if (bad) return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ success: false, error: { message: `"${bad}" is not allowed` } }) });
        return route.fulfill(
          json({
            success: true,
            data: {
              message: 'Script answers',
              result: { reach: 'company', rows: [answerRow(1, 'High', true), answerRow(2, 'Low', false), answerRow(3, 'High', true)], total: 3, truncated: false, max_rows: 2000, from: b.from, to: b.to },
            },
          }),
        );
      });
    },
  });
  const panel = page.locator('.panel-card', { hasText: 'Script Answers' });
  await expect(panel.getByText('Calls with this script')).toBeVisible();
  await expect(panel.locator('text=Interest').first()).toBeVisible();
  await expect(panel).toContainText('High');
  expect(sent.length).toBeGreaterThan(0);
  expect(sent[0]).not.toHaveProperty('text_limit');
  expect(sent[0]).toMatchObject({ scriptId: SCRIPT._id, max_rows: 2000 });
  await expect(page.getByText(/is not allowed/)).toHaveCount(0);
  await fits(page, 'Script answers');
});

/* --------------------------------------------------------------- Export */

const exactRow = (i: number) => ({
  id: `call-${i}`,
  sipcall_id: `call-${i}`,
  start: new Date(Date.now() - (i + 1) * 60000).toISOString(),
  end: new Date(Date.now() - i * 60000).toISOString(),
  direction: i % 2 ? 'out' : 'in',
  outcome: 'answered',
  from: { number: `+1415555${1000 + i}`, name: `Caller ${i}`, extension: null },
  to: { number: '+13155550100', name: 'Support line', extension: '1002' },
  did: '+13155550100',
  route: null,
  agent: { extension: '1002', name: 'Grace Hopper' },
  talk_seconds: 60,
  wait_seconds: 4,
  mos: 4.2,
  charge: 0.01,
  has_recording: false,
  legs: 1,
});

test('All calls › Export writes every call in the range (paged at 100), not the page on screen, and notes it in Recent exports', async ({ page }) => {
  const TOTAL = 239;
  const pages: any[] = [];
  const { recorder } = await open(page, 'ADMIN', '/analytics/phone/calls?tab=calls', {
    caps: { 'calls-list': true },
    extra: async (p) => {
      await p.route(/\/api\/tenant\/report\/calls\/summary/, (route) =>
        route.fulfill(
          ok({
            range: { from: today(), to: today(), tz: 'UTC', interval: 'hour' },
            scope: { level: 'company', role: 'ADMIN' },
            totals: { calls: TOTAL, in: 120, out: 119, internal: 0, answered: 239, missed: 0, abandoned: 0, flowed_out: 0, voicemail: 0, blocked: 0, talk_seconds: 14340, charge: 2.39 },
            buckets: [],
            heat: [],
            outcomes: [],
          }),
        ),
      );
      await p.route(/\/api\/tenant\/report\/call-list/, (route) =>
        route.fulfill(ok({ limit: 1, currentPage: 1, totalItems: TOTAL, rows: [], call_stats: { total_calls: TOTAL, inbound_calls: 120, outbound_calls: 119, missed_calls: 0 } })),
      );
      await p.route(/\/api\/tenant\/report\/calls\/list/, (route) => {
        const b = body(route);
        pages.push(b);
        const limit = Math.min(100, Math.max(10, Number(b.limit) || 25));
        const start = (Math.max(1, Number(b.page) || 1) - 1) * limit;
        const rows = Array.from({ length: Math.max(0, Math.min(limit, TOTAL - start)) }, (_, k) => exactRow(start + k));
        return route.fulfill(ok({ range: { from: b.from, to: b.to, tz: b.tz }, scope: { level: 'company' }, page: b.page, limit, total: TOTAL, totals: { calls: TOTAL, in: 120, out: 119, internal: 0 }, rows }));
      });
    },
  });
  await expect(page.getByTestId('calls-range')).toHaveText('1–25 of 239');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export' }).click()]);
  const file = readFileSync(await download.path(), 'utf8').trim().split(/\r?\n/);
  expect(file.length, 'a header and every call').toBe(TOTAL + 1);
  const exportPages = pages.filter((b) => b.limit === 100);
  expect(exportPages.map((b) => b.page)).toEqual([1, 2, 3]);
  await expect
    .poll(() => {
      const saved = recorder.lastBody('/api/update-user-setting') as any;
      return saved?.value?.analytics?.exports?.[0]?.rows;
    })
    .toBe(TOTAL);
});

/* ---------------------------------------------------------------- History */

test('History follows ?range=30d on every tab, Internal included', async ({ page }) => {
  const lists: any[] = [];
  const local: any[] = [];
  await open(page, 'ADMIN', '/analytics/phone/history?range=30d', {
    extra: async (p) => {
      await p.route(/\/api\/tenant\/report\/call-list/, (route) => {
        lists.push(body(route));
        return route.fulfill(ok({ limit: 25, currentPage: 1, totalItems: 0, rows: [], call_stats: { total_calls: 0 } }));
      });
      await p.route(/\/api\/tenant\/local-call-list/, (route) => {
        local.push(body(route));
        return route.fulfill(ok({ limit: 25, currentPage: 1, totalItems: 0, rows: [] }));
      });
    },
  });
  await expect.poll(() => lists.some((b) => b?.filter_date?.from === daysAgo(29))).toBe(true);
  expect(lists.some((b) => b?.filter_date?.from === daysAgo(6))).toBe(false);
  await page.getByRole('tab', { name: 'Internal' }).click();
  await expect.poll(() => local.some((b) => b?.filter_date?.from === daysAgo(29))).toBe(true);
  await expect(page).toHaveURL(/range=30d/);
});

/* --------------------------------------------------- deleted queues (v5) */

test('Queue performance over 30 days: asked by day, and calls to a deleted queue are counted and named', async ({ page }) => {
  const asked: any[] = [];
  await open(page, 'ADMIN', '/analytics/contact-centre/queues?range=30d', {
    caps: { 'queue-series': true, 'queue-series-deleted': true },
    extra: async (p, w) => {
      await p.route(/\/api\/tenant\/report\/call-queue\/series/, (route) => {
        const b = body(route);
        asked.push(b);
        const counts = (offered: number, answered: number) => ({ offered, answered, answered_measured: answered, answered_unmeasured: 0, answered_within_target: answered, abandoned: offered - answered, short_abandons: 0, flow_outs: 0, waiting: 0, service_level_percent: 80, abandon_percent: 0, asa_seconds: 10 });
        return route.fulfill(
          ok({
            granularity: b.granularity,
            timezone: 'UTC',
            from: w.today,
            to: w.today,
            buckets: [w.today],
            queues: [
              { queue_uuid: 'q-support', queue_name: 'Support', target: { percent: 80, seconds: 20, short_abandon_seconds: 5 }, totals: counts(0, 0), series: [{ bucket: w.today, ...counts(0, 0) }] },
              { queue_uuid: 'q-gone', queue_name: 'Inbound - testing (deleted, id …091b)', deleted: true, target: { percent: 80, seconds: 20, short_abandon_seconds: 5 }, totals: counts(11, 9), series: [{ bucket: w.today, ...counts(11, 9) }] },
            ],
            totals: { totals: counts(11, 9), series: [{ bucket: w.today, ...counts(11, 9) }] },
          }),
        );
      });
    },
  });
  await expect(tile(page, 'Offered').locator('.ab-kv')).toHaveText('11');
  await expect(tile(page, 'Offered')).toContainText('1 deleted since');
  expect(asked.length).toBeGreaterThan(0);
  expect(asked.every((b) => b.granularity === 'day')).toBe(true);
  await expect(menu(page)).toBeVisible();
});

/* ------------------------------------------- Activity & sign-ins (scope) */

for (const [answer, words] of [
  [{ status: 403, error_code: 'ACTIVITY_NOT_IN_SCOPE', message: 'Not available to you', data: [] }, 'Not available to you'],
  [{ status: 503, error_code: 'ACTIVITY_SCOPE_UNAVAILABLE', message: 'Not available right now', data: [] }, 'Can’t check right now'],
] as const) {
  test(`Activity & sign-ins: a ${answer.status} from the presence service reads “${words}”, not “no sessions”`, async ({ page }) => {
    await open(page, 'ADMIN', `/analytics/people/${OTHER_UUID}?tab=activity`, { acks: { 'user-activity-list': answer } });
    await expect(tile(page, 'Sessions').locator('.ab-kv')).toHaveText(words);
    await expect(page.getByTestId('person-sessions-refused')).toContainText(words);
    await expect(page.getByText('No sign-in or sign-out in these dates.')).toHaveCount(0);
    await fits(page, `Activity, ${answer.status}`);
  });
}

test('Activity & sign-ins: the tiles read the sign-in log, and Sessions says what it counts', async ({ page }) => {
  const ago = (m: number) => new Date(Date.now() - m * 60000).toISOString();
  await open(page, 'ADMIN', `/analytics/people/${OTHER_UUID}?tab=activity&range=30d`, {
    acks: {
      'user-activity-list': {
        data: [{ userId: OTHER_UUID, activity: [{ activity: 'online', timestamp: ago(300), data: {} }, { activity: 'offline', timestamp: ago(270), data: {} }, { activity: 'online', timestamp: ago(240), data: {} }] }],
      },
    },
  });
  /* Online now (presence), so the open session runs to now: 30 m + 4 h, one day; never stuck on Loading for 30 days. */
  await expect(tile(page, 'Sessions').locator('.ab-kv')).toHaveText('2');
  await expect(tile(page, 'Sessions')).toContainText('a page reload starts a new one');
  await expect(tile(page, 'Days signed in').locator('.ab-kv')).toHaveText('1');
  await expect(tile(page, 'Signed in now').locator('.ab-kv')).toHaveText('1 device');
  await expect(page.getByTestId('person-sessions').locator('tbody tr').first()).toContainText('Still signed in');
});

/* ------------------------------------------------------- Digital channels */

test('Digital channels: with no inbox-api address in the build, an honest note and no requests to the portal itself', async ({ page }) => {
  const portal: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.origin === 'http://localhost:' + (process.env.E2E_PORT || '4173') && /\/api\/v1\/accounts|\/conversations\/filter|\/api\/inboxes/.test(u.pathname)) portal.push(u.pathname);
  });
  await open(page, 'ADMIN', '/analytics/contact-centre/digital');
  await expect(page.getByTestId('digital-unconfigured')).toBeVisible();
  expect(portal).toEqual([]);
});

/* ------------------------------------------------------------ dark mode */

test('dark mode at 1366×768: the own-reach notes and the Outbound campaigns page fit', async ({ page }) => {
  await open(page, 'SUB-ADMIN', '/analytics/contact-centre/outbound', { usersScope: 'own', theme: 'dark' });
  await expect(page.getByTestId('company-figures-only')).toBeVisible();
  await fits(page, 'Outbound campaigns, own reach, dark');
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bg).not.toBe('rgb(255, 255, 255)');
});

