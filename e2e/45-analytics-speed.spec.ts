import { expect, test, type Page } from '@playwright/test';
import { ME_UUID, OTHER_UUID, mockApi, signedIn, socketConnected, socketEmits } from './support/api-mock';

/*
 * Analytics: how fast the pages show their figures, with every request slowed
 * down the way a phone line far from the server slows it (LATENCY ms each).
 *
 * The owner saw "Loading" in all four tiles of Calls & presence for a long
 * moment. The server answers in tens of milliseconds (measured 19 Oct 2026);
 * the wait was in the browser: one request waiting for another, the same
 * figures asked again on every visit, and route code fetched only on click.
 *
 * What these journeys hold the pages to:
 *  - Calls & presence draws its tiles from the people list, presence and the
 *    live calls; the departments (only the Group column needs them) can be
 *    as slow as they like.
 *  - Coming back to a page shows the figures it had at once - no skeleton -
 *    while they are refreshed behind it.
 *  - With the exact server report installed, no page asks for the latest
 *    calls to count in the browser.
 *  - First loads show a skeleton, never the word "Loading" on screen.
 *  - Copy link is gone from every page head.
 *
 * The first test prints a timing table (time to first figures, requests on
 * open, how many rounds of requests one after another) for the record.
 */

const LATENCY = 600;

const PLAN = {
  reports: { IS_SHOW: true, action: { view: true, sms: true, call_recording_listen: true } },
  monitoring: { IS_SHOW: true, action: { view: true, listen: true } },
  monitoring_features: { IS_SHOW: true, action: { listen: true, whisper: true, barge: true } },
  phone_system_action: { IS_SHOW: true, access: { QUEUE: true, DEPARTMENT: true, IVR: true }, action: { view: true } },
  campaign: { IS_SHOW: true, action: { view: true } },
  ai: { IS_SHOW: true, action: { view: true } },
  video: { IS_SHOW: true, action: { view: true } },
  omni_channel: { IS_SHOW: true, action: { view: true } },
};

const envelope = (result: unknown) => ({
  status: 200,
  contentType: 'application/json',
  body: JSON.stringify({ success: true, data: { message: 'Success.', result } }),
});

const today = new Date().toISOString().slice(0, 10);
const RANGE = { from: today, to: today, tz: 'UTC', interval: 'hour' };
const SCOPE = { level: 'company', role: 'ADMIN' };

const REPORTS: Record<string, unknown> = {
  summary: {
    range: RANGE,
    scope: SCOPE,
    totals: { calls: 2005, in: 921, out: 940, internal: 144, answered: 674, missed: 147, abandoned: 42, flowed_out: 7, voicemail: 51, blocked: 0, talk_seconds: 285527, charge: 19.752 },
    buckets: [{ start: `${today} 09:00`, in: 400, out: 500, internal: 44, missed: 90 }],
    heat: [{ dow: 1, hour: 9, count: 944 }],
    outcomes: [{ key: 'answered', status: 'Answered', count: 674 }],
  },
  quality: {
    range: RANGE,
    scope: SCOPE,
    thresholds: { good_above: 4, poor_below: 3.6 },
    measured: 1438,
    avg_mos: 4.17,
    poor: 84,
    poor_pct: 5.84,
    avg_jitter_ms: 3.2,
    answered: 1500,
    dropped: 4,
    bands: [{ band: 'good', count: 1206 }, { band: 'fair', count: 148 }, { band: 'poor', count: 84 }],
    by_direction: [{ direction: 'in', label: 'Incoming', calls: 800, avg_mos: 4.2, poor: 40, jitter_ms: 3 }],
    by_office: [{ office: 'Head office', calls: 1438, avg_mos: 4.17, poor: 84, jitter_ms: 3.2 }],
    worst: [],
  },
  cost: {
    range: RANGE,
    scope: SCOPE,
    calls: 2005,
    billed_calls: 428,
    call_charge: 19.75,
    sms_charge: null,
    out_minutes: 1514,
    out_seconds: 90840,
    by_day: [{ day: today, calls: 19.75, billed_calls: 428, sms: null }],
    by_number: [{ did: '+13159616248', label: 'Main line', billed_calls: 160, calls: 163, charge: 7.5, talk_seconds: 3600 }],
    by_office: [{ office: 'Head office', calls: 2005, out_minutes: 1514, call_charge: 19.75, sms_charge: null }],
  },
  users: {
    range: RANGE,
    scope: SCOPE,
    rows: [
      { user_uuid: ME_UUID, extension: '1001', in: 61, out: 72, internal: 9, missed: 5, voicemail: 3, talk_seconds: 7260, sms_sent: null, sms_received: null },
      { user_uuid: OTHER_UUID, extension: '1002', in: 40, out: 12, internal: 4, missed: 2, voicemail: 1, talk_seconds: 3600, sms_sent: null, sms_received: null },
    ],
  },
  'repeat-callers': { range: RANGE, scope: SCOPE, total_numbers: 0, total_calls: 0, rows: [] },
  dids: { range: RANGE, scope: SCOPE, sl_seconds: 20, rows: [] },
};

const ALL_CAPS = { 'calls-summary': true, 'calls-repeat': true, 'calls-dids': true, 'calls-quality': true, 'calls-cost': true, 'calls-users': true };

const person = (uuid: string, first: string, last: string, extension: string, role = 'AGENT') => ({
  uuid,
  first_name: first,
  last_name: last,
  email: `${first.toLowerCase()}@example.invalid`,
  role,
  role_data: { name: role },
  extension,
  user_info: { extension },
  state: 'ACTIVE',
});
const ROSTER = [
  person(ME_UUID, 'Ada', 'Lovelace', '1001', 'ACCOUNT_OWNER'),
  person(OTHER_UUID, 'Grace', 'Hopper', '1002'),
  person('u-3', 'Alan', 'Turing', '1003'),
  person('u-4', 'Katherine', 'Johnson', '1004'),
];
const DEPARTMENTS = [
  { uuid: 'dep-sales', name: 'Sales', members: JSON.stringify([{ label: 'Grace Hopper', value: '1002', user_uuid: OTHER_UUID }]) },
];
const PRESENCE = [
  { userId: '1001', onCall: false, online: true, status: 'online', sessions: [] },
  { userId: '1002', onCall: false, online: true, status: 'dnd', sessions: [] },
  { userId: '1003', onCall: false, online: false, status: 'online', sessions: [] },
];
const ok = (result: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: true, message: 'Success', data: { result } }) });

type Seen = { url: string; body: any; start: number; end?: number };

interface Setup {
  caps?: Record<string, boolean>;
  /** Extra delay on the departments answer, on top of LATENCY. */
  departmentsDelay?: number;
  latency?: number;
}

/** Mocks, then a delay in front of every API answer (registered last, so it runs first). */
const prepare = async (page: Page, { caps = ALL_CAPS, departmentsDelay = 0, latency = LATENCY }: Setup = {}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await mockApi(page, { planFeatures: PLAN, socket: {} });
  await page.route(/\/api\/analytics\/capabilities/, (route) => route.fulfill(envelope(caps)));
  await page.route(/\/api\/tenant\/report\/calls\/([a-z-]+)/, (route) => {
    const name = /\/report\/calls\/([a-z-]+)/.exec(route.request().url())?.[1] || '';
    return REPORTS[name] ? route.fulfill(envelope(REPORTS[name])) : route.fulfill({ status: 404, body: '{}' });
  });
  await page.route(/\/api\/user\/list$/, (route) => route.fulfill(ok({ rows: ROSTER, totalItems: ROSTER.length, totalPages: 1, page: 1, limit: 200 })));
  await page.route(/\/api\/tenant\/department\/role-based-list/, (route) => route.fulfill(ok(DEPARTMENTS)));
  const seen: Seen[] = [];
  await page.route(/\/api\//, async (route) => {
    const url = route.request().url();
    const extra = /role-based-list/.test(url) ? departmentsDelay : 0;
    await new Promise((r) => setTimeout(r, latency + extra));
    await route.fallback();
  });
  page.on('request', (r) => {
    const url = r.url();
    if (!/\/api\//.test(url) || /socket\.io/.test(url)) return;
    let body: any = null;
    try {
      body = r.postDataJSON();
    } catch {
      body = null;
    }
    seen.push({ url, body, start: Date.now() });
  });
  page.on('requestfinished', (r) => {
    const hit = [...seen].reverse().find((s) => s.url === r.url() && s.end === undefined);
    if (hit) hit.end = Date.now();
  });
  await signedIn(page);
  return seen;
};

/** In-app navigation, as a sidebar click does it. */
const go = (page: Page, path: string) =>
  page.evaluate((p) => {
    /* The page being left is marked, so "settled" waits for the new one. */
    document.querySelectorAll('.ab-main .ab-page').forEach((el) => el.setAttribute('data-left', '1'));
    window.history.pushState({}, '', p);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);

/** The page has its heading and nothing on it is still waiting: no skeleton and no "Loading". */
const settled = (page: Page, timeout = 20_000) =>
  page.waitForFunction(
    () => {
      const main = document.querySelector('.ab-main');
      const here = main?.querySelector('.ab-page:not([data-left])');
      if (!main || !here || main.querySelector('.ab-page[data-left]')) return false;
      if (here.querySelector('.ab-skel')) return false;
      const loading = [...here.querySelectorAll('.ab-kv, .ab-empty-note, .pr-note')].some((el) =>
        /^Loading/.test((el.textContent || '').trim()),
      );
      if (loading) return false;
      return Boolean(here.querySelector('.ab-kv, table tbody tr, .ab-panel, .ab-empty'));
    },
    undefined,
    { timeout, polling: 50 },
  );

/** Rounds of requests: a request that started only after another one finished is one round deeper. */
const depthOf = (list: Seen[]) => {
  const depth: number[] = [];
  list.forEach((r, i) => {
    let d = 1;
    for (let j = 0; j < i; j += 1) {
      const p = list[j];
      if (p.end !== undefined && p.end <= r.start) d = Math.max(d, depth[j] + 1);
    }
    depth.push(d);
  });
  return depth.length ? Math.max(...depth) : 0;
};

const tile = (page: Page, label: string) =>
  page.locator('.ab-kpi', { has: page.locator('.ab-kl', { hasText: new RegExp(`^${label}$`) }) }).locator('.ab-kv');

const isSample = (s: Seen) => /\/api\/tenant\/report\/call-list/.test(s.url) && Number(s.body?.limit) > 1;

const PAGES = [
  '/analytics/phone/live',
  '/analytics/phone/calls',
  '/analytics/phone/quality',
  '/analytics/phone/cost',
  '/analytics/phone/people',
  '/analytics/contact-centre/queues-live',
  '/analytics/workforce/real-time',
  '/analytics/captain/assistants',
];

test('timings: time to first figures, requests and rounds on open, first visit and revisit', async ({ page }) => {
  test.setTimeout(240_000);
  const seen = await prepare(page);
  await page.goto('/analytics');
  await expect.poll(() => socketConnected(page), { timeout: 15_000 }).toBe(true);
  await settled(page);
  await page.waitForTimeout(1500);
  const rows: string[] = [];
  const measure = async (path: string, label: string) => {
    const from = seen.length;
    const t0 = Date.now();
    await go(page, path);
    await settled(page);
    const ms = Date.now() - t0;
    await page.waitForTimeout(LATENCY * 2 + 300);
    const list = seen.slice(from);
    rows.push(
      `${label.padEnd(8)} ${path.padEnd(42)} first figures ${String(ms).padStart(5)} ms · requests ${String(list.length).padStart(2)} · rounds ${depthOf(list)} · call sample ${list.filter(isSample).length}`,
    );
  };
  for (const path of PAGES) await measure(path, 'first');
  for (const path of PAGES) await measure(path, 'revisit');
  /* A reload straight onto the page: route code, capabilities and data from nothing (the browser tab is kept). */
  for (const path of PAGES.slice(0, 5).concat(PAGES[7])) {
    const from = seen.length;
    const t0 = Date.now();
    await page.goto(path);
    await settled(page);
    const ms = Date.now() - t0;
    await page.waitForTimeout(LATENCY * 2 + 300);
    const list = seen.slice(from);
    if (process.env.WATERFALL) {
      const d: number[] = [];
      list.forEach((r, i) => {
        let k = 1;
        for (let j = 0; j < i; j += 1) if (list[j].end !== undefined && list[j].end! <= r.start) k = Math.max(k, d[j] + 1);
        d.push(k);
        rows.push(`   ${path} r${k} +${r.start - t0}..${(r.end ?? 0) - t0} ${r.url.replace(/^https?:\/\/[^/]+/, '')}`);
      });
    }
    rows.push(
      `${'reload'.padEnd(8)} ${path.padEnd(42)} first figures ${String(ms).padStart(5)} ms · requests ${String(list.length).padStart(2)} · rounds ${depthOf(list)} · call sample ${list.filter(isSample).length}`,
    );
  }
  console.log(`\nAnalytics speed, ${LATENCY} ms per request\n${rows.join('\n')}\n`);
});

test('timings via the menu: point at a link, click 300 ms later (as a person does)', async ({ page }) => {
  test.setTimeout(120_000);
  const seen = await prepare(page);
  await page.goto('/analytics/phone/quality');
  await settled(page);
  await page.waitForTimeout(2500);
  const rows: string[] = [];
  for (const [label, path] of [
    ['Calls & numbers', '/analytics/phone/calls'],
    ['Usage & cost', '/analytics/phone/cost'],
    ['People & groups', '/analytics/phone/people'],
    ['Calls & presence', '/analytics/phone/live'],
  ]) {
    const link = page.locator(`.ab-side a[href="${path}"]`);
    const from = seen.length;
    await page.evaluate(() => document.querySelectorAll('.ab-main .ab-page').forEach((el) => el.setAttribute('data-left', '1')));
    await link.hover();
    await page.waitForTimeout(300);
    const t0 = Date.now();
    await link.click();
    await settled(page);
    const ms = Date.now() - t0;
    await page.waitForTimeout(LATENCY * 2 + 300);
    rows.push(`menu     ${label.padEnd(18)} click to figures ${String(ms).padStart(5)} ms · requests ${seen.length - from}`);
  }
  console.log(`\nAnalytics via the menu, ${LATENCY} ms per request\n${rows.join('\n')}\n`);
});

test('Calls & presence: the tiles show their figures while the departments are still on their way', async ({ page }) => {
  await prepare(page, { departmentsDelay: 8_000 });
  await page.goto('/analytics/phone/live');
  await expect.poll(() => socketConnected(page), { timeout: 15_000 }).toBe(true);
  socketEmits(page, 'user-presence-list', PRESENCE);
  /* Well inside the departments' 8.6 s. */
  await expect(tile(page, 'Available')).toHaveText('1', { timeout: 5_000 });
  await expect(tile(page, 'Do not disturb')).toHaveText('1');
  await expect(tile(page, 'Offline')).toHaveText('2');
  await expect(page.getByTestId('presence-table').locator('tr[data-person="1002"]')).toBeVisible();
  await expect(page.locator('.ab-main .ab-skel')).toHaveCount(0);
});

test('first open shows a skeleton, not the word Loading; a revisit shows the cached figures at once', async ({ page }) => {
  await prepare(page, { latency: 1_500 });
  await page.goto('/analytics');
  await settled(page);
  /* Usage & cost: nothing on the Overview asked for its report. */
  await go(page, '/analytics/phone/cost');
  await expect(page.locator('.ab-main .ab-skel').first()).toBeVisible();
  /* "Loading" is only ever the screen-reader text of a shimmer, never a word on screen. */
  const bare = await page.evaluate(() =>
    [...document.querySelectorAll('.ab-main .ab-kv, .ab-main .ab-empty-note, .ab-main .pr-note')]
      .filter((el) => /^Loading/.test((el.textContent || '').trim()) && !el.querySelector('.ab-skel'))
      .map((el) => el.outerHTML.slice(0, 80)),
  );
  expect(bare, 'no "Loading" written on the page').toEqual([]);
  await expect(tile(page, 'Call charges')).toContainText('19.75');

  await go(page, '/analytics/phone/people');
  await settled(page);

  /* Back to Usage & cost: the figures are there at once, while they refresh. */
  await go(page, '/analytics/phone/cost');
  await expect(tile(page, 'Call charges')).toContainText('19.75', { timeout: 400 });
  await expect(page.locator('.ab-main .ab-skel')).toHaveCount(0);
});

test('with the exact server reports installed, no page asks for the latest calls to count in the browser', async ({ page }) => {
  const seen = await prepare(page, { latency: 50 });
  /* Opened straight on a Business Phone page: the Overview (and the contact
     centre's live figures it shows) reads the latest calls by design. */
  await page.goto('/analytics/phone/quality');
  await settled(page);
  for (const path of ['/analytics/phone/calls', '/analytics/phone/quality', '/analytics/phone/cost', '/analytics/phone/people', '/analytics/phone/live']) {
    await go(page, path);
    await settled(page);
    if (path === '/analytics/phone/calls') {
      for (const tab of ['Outcomes', 'Repeat callers', 'Numbers (DNIS)']) {
        await page.getByRole('tab', { name: tab }).click();
        await expect(page.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
        await page.waitForTimeout(300);
      }
    }
  }
  await page.waitForTimeout(500);
  expect(seen.filter(isSample).map((s) => s.url), 'no call-list sample was asked for').toEqual([]);
  await expect(tile(page, 'On a call')).toBeVisible();
});

test('Copy link is not offered on any Analytics page', async ({ page }) => {
  await prepare(page, { latency: 0 });
  await page.goto('/analytics');
  await settled(page);
  for (const path of ['/analytics', '/analytics/phone/quality', '/analytics/phone/calls', '/analytics/contact-centre/queues', '/analytics/workforce/adherence', '/analytics/captain/assistants', '/analytics/library']) {
    await go(page, path);
    await expect(page.locator('.ab-ph h1').first()).toBeVisible();
    await expect(page.getByRole('button', { name: /Copy link|Link copied/ })).toHaveCount(0);
  }
});
