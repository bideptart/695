import { lowContrast } from './support/contrast';
import { expect, test, type Page } from '@playwright/test';
import { ME_UUID, OTHER_UUID } from './support/api-mock';
import { ALAN, KATH, fits, json, menu, ok, open, tile } from './support/people-world';

/*
 * Fix program F3 (24 Oct 2026): Contact centre, Workforce, People, Overview,
 * Library, the menu and the app shell. One test (or two) per package, named
 * by its package id; every route is answered in the shape the installed
 * servers send.
 */

test.use({ timezoneId: 'UTC', viewport: { width: 1366, height: 768 } });

const today = () => new Date().toISOString().slice(0, 10);

/** One figure of an Overview card, by its label. */
const cardFig = (page: Page, product: string, label: string) =>
  page.locator(`article[data-product="${product}"] .ab-ov-f > span`, { has: page.locator('small', { hasText: new RegExp(`^${label}$`) }) }).locator('b');

const summaryReport = (calls: number, missed: number) =>
  ok({
    totals: { calls, in: 0, out: calls, internal: 0, answered: calls, missed, abandoned: 0, voicemail: 0, talk_seconds: 0, charge: 0 },
    buckets: [],
    heat: [],
    outcomes: [],
    scope: { level: 'own' },
  });

/* ------------------------------------------------------------------ P23 */

test('P23 own-reach sub-admin: the Overview phone card counts his reach, not the company call log', async ({ page }) => {
  const asked: any[] = [];
  await open(page, 'SUB-ADMIN', '/analytics', {
    usersScope: 'own',
    extra: async (p) => {
      await p.route(/\/api\/tenant\/report\/calls\/summary/, (route) => {
        asked.push(route.request().postDataJSON() || {});
        return route.fulfill(summaryReport(0, 0));
      });
    },
  });
  await expect(cardFig(page, 'phone', 'Calls today')).toHaveText('0');
  await expect(cardFig(page, 'phone', 'Missed')).toHaveText('0');
  expect(asked.length).toBeGreaterThan(0);
  expect(asked[0].interval).toBe('hour');
});

test('P23 admin: the Overview phone card still reads the call log (no summary report asked by the card)', async ({ page }) => {
  const asked: any[] = [];
  await open(page, 'ADMIN', '/analytics', {
    extra: async (p) => {
      await p.route(/\/api\/tenant\/report\/calls\/summary/, (route) => {
        asked.push(1);
        return route.fulfill(summaryReport(99, 9));
      });
    },
  });
  await expect(cardFig(page, 'phone', 'Calls today')).toBeVisible();
  await expect(cardFig(page, 'phone', 'Calls today')).not.toHaveText('99');
  expect(asked).toHaveLength(0);
});

/* ------------------------------------------------------------------ P32 */

test('P32 Overview contact-centre card: no queue call today = abandon "No calls yet" and a neutral pill', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics', {
    extra: async (p) => {
      await p.route(/\/api\/tenant\/report\/call-queue\/series/, (route) =>
        route.fulfill(
          ok({
            granularity: 'hour', timezone: 'UTC', from: today(), to: today(), buckets: [],
            totals: { totals: { offered: 0, answered: 0, answered_measured: 0, answered_unmeasured: 0, answered_within_target: 0, answered_wait_total: 0, abandoned: 0, short_abandons: 0, voicemail: 0, service_level_percent: null, abandon_percent: null, asa_seconds: null, waiting: 0 }, series: [] },
            queues: [{ queue_uuid: 'q-support', target: { percent: 80, seconds: 20, short_abandon_seconds: 5 }, totals: { offered: 0 }, series: [] }],
          }),
        ),
      );
    },
  });
  await expect(cardFig(page, 'cc', 'Abandon rate')).toHaveText('No calls yet');
  await expect(page.locator('article[data-product="cc"] .ab-ov-ch')).not.toContainText(/Watch|Act now/);
});

/* ------------------------------------------------------------------ P26 */

test('P26 person Performance: a teammate with no calls row counts as 0 in the team average; the signed-in split shows on 7 days', async ({ page }) => {
  await open(page, 'ADMIN', `/analytics/people/${OTHER_UUID}?tab=performance&range=7d`, {
    extra: async (p, w) => {
      /* Alan (Grace's Sales teammate) has duty history but no calls-by-person row. */
      await p.route(/\/api\/tenant\/report\/calls\/users/, (route) => route.fulfill(ok({ rows: w.usersRows.filter((r) => r.user_uuid !== ALAN) })));
    },
  });
  const cmp = page.getByTestId('person-compare');
  const row = cmp.locator('tr', { has: page.locator('td', { hasText: /^Calls answered$/ }) });
  await expect(row.locator('td').nth(1)).toHaveText('10');
  await expect(row.locator('td').nth(2)).toHaveText('5.0');
  /* The person's own counts are whole calls (a small count printed as "0.0" before); the team average keeps its decimal. */
  for (const label of ['Calls answered', 'Calls made', 'Missed calls']) {
    const r = cmp.locator('tr', { has: page.locator('td', { hasText: new RegExp(`^${label}$`) }) });
    await expect(r.locator('td').nth(1)).toHaveText(/^(\d[\d,]*|None)$/);
  }
  await expect(page.getByRole('heading', { name: 'Where signed-in time went' }).or(page.getByText('Where signed-in time went'))).toBeVisible();
  await expect(page.getByText('Occupancy by day, against the team')).toBeVisible();
  await fits(page, 'Person performance, 7 days');
});

/* ------------------------------------------------------------------ P28 */

test('P28 IVR flows: titled as its menu item, Entries by flow drawn with no entries, the count says internal calls are left out', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/contact-centre/flows?range=30d', {
    extra: async (p) => {
      await p.route(/\/api\/tenant\/ivr\/list/, (route) => route.fulfill(ok({ rows: [{ uuid: 'ivr-1', name: 'Main menu', extension: '7001', site: '' }], totalItems: 1 })));
      await p.route(/\/api\/tenant\/report\/call-list/, (route) =>
        route.fulfill(ok({ rows: [{ forward_type: 'QUEUE' }, { forward_type: 'EXTENSION' }], totalItems: 2 })),
      );
    },
  });
  await expect(page.locator('h1').first()).toHaveText('IVR flows');
  const s = page.getByTestId('cc-flows-summary');
  await expect(s.getByText('Entries by flow')).toBeVisible();
  await expect(s).toContainText('No call entered a flow in this range');
  await expect(tile(page, 'Share of calls')).toContainText('internal not counted');
  await fits(page, 'IVR flows');
});

/* ------------------------------------------------------------------ P29 */

test('P29 person Workforce: no published schedule still draws the Duty lane from duty history', async ({ page }) => {
  await open(page, 'ADMIN', `/analytics/people/${OTHER_UUID}?tab=workforce&range=today`, {
    extra: async (p) => {
      await p.route('**/api/call-queue/workforce/schedule/list', (route) => route.fulfill(json({ success: true, data: { rows: [] } })));
    },
  });
  const tl = page.locator('.wf-tl');
  await expect(tl).toBeVisible();
  await expect(tl.locator('.wf-tl-l b', { hasText: /^Duty$/ })).toBeVisible();
  await expect(tl.locator('.wf-tl-l', { hasText: 'none published' })).toBeVisible();
  await expect(tl.locator('.wf-tl-bar span').first()).toBeVisible();
  await expect(page.getByText(/No published schedule for Grace on this day, so adherence is not judged/)).toBeVisible();
});

/* ------------------------------------------------------------------ P30 */

test('P30 Real-time adherence with no schedule: the Off duty chip counts who is off duty; Expects says Not scheduled', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/workforce/real-time', {
    extra: async (p) => {
      await p.route('**/api/call-queue/workforce/schedule/list', (route) => route.fulfill(json({ success: true, data: { rows: [] } })));
    },
  });
  const chips = page.getByRole('group', { name: 'Filter people' });
  await expect(chips.getByRole('button', { name: /^Off duty · / })).toHaveText('Off duty · 1');
  await chips.getByRole('button', { name: /^Off duty · / }).click();
  const rows = page.locator('table.wf-tbl tbody tr');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Alan Turing');
  await expect(rows.first().locator('td').nth(2)).toHaveText('Not scheduled');
  /* The tile keeps its scheduled-only count. */
  await expect(tile(page, 'Scheduled, off duty').locator('.ab-kv')).toHaveText('0');
});

/* ------------------------------------------------------------------ P31 */

test('P31 Adherence Agents: a person on the queues with no duty history is listed; the source note says Needs schedules once', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/workforce/adherence?range=today', {
    extra: async (p, w) => {
      await p.route('**/api/call-queue/agent/duty/list', (route) =>
        route.fulfill(
          json({
            success: true,
            data: { rows: [...w.duty, { user_uuid: KATH, extension: '1004', name: 'Katherine Johnson', duty: 'off_duty', on_call: false, reason: '', reason_id: '', since: 0, pending: null, no_answer_count: 0, max_no_answer: 3, missed_too_many: false, queues: 1 }] },
          }),
        ),
      );
      await p.route('**/api/call-queue/agent-day/summary', (route) => {
        const b = route.request().postDataJSON() || {};
        const rows = b.date_from <= w.today && w.today <= b.date_to ? w.summary : [];
        return route.fulfill(
          json({
            success: true,
            data: {
              rows,
              sources: { adherence: 'published schedules compared minute by minute with the duty history; a day without a published schedule says needs schedules' },
              range: { date_from: b.date_from, date_to: b.date_to, timezone: 'UTC', days: 1 },
              now: Date.now(),
              truncated: false,
            },
          }),
        );
      });
    },
  });
  const kath = page.locator('table.wf-tbl tbody tr', { hasText: 'Katherine Johnson' });
  await expect(kath).toBeVisible();
  await expect(kath).toContainText('no duty in these days');
  await expect(page.locator('table.wf-tbl tbody tr')).toHaveCount(3);
  const note = page.locator('.ab-page').getByText(/^Source:/);
  await expect(note).toBeVisible();
  const text = (await note.textContent()) || '';
  expect(text.match(/needs schedules/gi) || []).toHaveLength(1);
});

/* ------------------------------------------------------------------ P33 */

test('P33 own-reach sub-admin People: the tile line reads the same level as the chip', async ({ page }) => {
  await open(page, 'SUB-ADMIN', '/analytics/people', { usersScope: 'own' });
  await expect(page.getByTestId('scope-chip').first()).toHaveText('Only your own');
  await expect(tile(page, 'People')).toContainText('Only your own');
  await expect(tile(page, 'People')).not.toContainText('Your groups');
});

/* ------------------------------------------------------------------ P35 */

test('P35 Queue performance with no queue call: Calls and Service level panels stand and say so; day labels are day-first', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/contact-centre/queues?range=today', {
    extra: async (p) => {
      await p.route(/\/api\/tenant\/report\/call-queue\/series/, (route) => {
        const b = route.request().postDataJSON() || {};
        const days = b.granularity === 'day';
        const bucket = (d: string) => ({ bucket: d, offered: d.endsWith('23') ? 3 : 0, answered: d.endsWith('23') ? 3 : 0, answered_measured: 0, answered_unmeasured: 0, answered_within_target: 0, answered_wait_total: 0, abandoned: 0, short_abandons: 0, voicemail: 0, service_level_percent: null, abandon_percent: null, asa_seconds: null, waiting: 0 });
        const series = days ? [bucket('2026-09-23'), bucket('2026-09-24')] : [];
        return route.fulfill(
          ok({
            granularity: days ? 'day' : 'hour', timezone: 'UTC', from: today(), to: today(), buckets: series.map((x) => x.bucket),
            totals: { totals: { offered: 0, answered: 0, answered_measured: 0, answered_unmeasured: 0, answered_within_target: 0, answered_wait_total: 0, abandoned: 0, short_abandons: 0, voicemail: 0, service_level_percent: null, abandon_percent: null, asa_seconds: null, waiting: 0 }, series },
            queues: [{ queue_uuid: 'q-support', queue_name: 'Support', target: { percent: 80, seconds: 20, short_abandon_seconds: 5 }, totals: { offered: 0 }, series }],
          }),
        );
      });
    },
  });
  const sum = page.getByTestId('cc-queues-summary');
  await expect(sum.getByText('No queue calls on this day')).toHaveCount(2);
  await expect(sum.locator('.ab-panel', { hasText: 'Service level' })).toBeVisible();
  /* By day: the report table names days day-first, whatever the browser locale. */
  const day = page.getByRole('button', { name: /^By day$|^Day$/ });
  if (await day.count()) {
    await day.first().click();
    await expect(page.getByText('Wed, 23 Sep').first()).toBeVisible();
  }
  await fits(page, 'Queue performance, no calls');
});

/* ------------------------------------------------------------------ P36 */

test('P36 Coverage: the calls column says how many weeks it averages', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/workforce/coverage', {
    extra: async (p) => {
      await p.route(/\/api\/call-queue\/workforce\/coverage/, (route) => {
        const buckets = Array.from({ length: 48 }, (_, i) => ({ start: `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`, calls: i === 20 ? 29 : 0, need: i === 20 ? 2 : 0, scheduled: 0, gap: i === 20 ? -2 : 0 }));
        return route.fulfill(json({ success: true, data: { date: today(), buckets, weeks_used: 1, scheduled_people: 0, handle_seconds: 300, published_days: 0 } }));
      });
    },
  });
  await expect(page.locator('table.wf-tbl thead').first()).toContainText('Calls (average of 1 week)');
  await expect(page.getByText('4-week average')).toHaveCount(0);
});

/* ------------------------------------------------------------------ P45 */

test('P45 Campaigns now: campaign names are printed as stored', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/contact-centre/campaigns-live?range=30d', {
    extra: async (p) => {
      await p.route(/\/api\/campaign\/list/, (route) =>
        route.fulfill(
          ok({
            rows: [
              { _id: 'c-1', name: 'Test Progressive Campaign', campaignStatus: 'PROCESSING', dialMethod: 'PROGRESSIVE' },
              { _id: 'c-2', name: 'New_Predictive', campaignStatus: 'PROCESSING', dialMethod: 'PREDICTIVE' },
            ],
            totalItems: 2,
          }),
        ),
      );
      await p.route(/\/api\/campaign\/compliance\/report/, (route) => route.fulfill(ok({ byDay: [], totals: {} })));
    },
  });
  await expect(page.getByText('Test Progressive Campaign', { exact: true })).toBeVisible();
  await expect(page.getByText('New_Predictive', { exact: true })).toBeVisible();
  await expect(page.getByText('Test progressive campaign', { exact: true })).toHaveCount(0);
});

/* ------------------------------------------------------------------ P47 */

test('P47 Library: every card has a Measures line that is not its description; the lead-in names why a report is missing', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/library');
  const cards = page.getByTestId('lib-card');
  await expect.poll(() => cards.count()).toBeGreaterThan(40);
  const bad = await cards.evaluateAll((list) =>
    list
      .filter((c) => {
        const m = c.querySelector('.ab-lc-meas');
        const d = c.querySelector(':scope > p:not(.ab-lc-meas)');
        return !m || (d && m.textContent?.replace(/^Measures\s*/, '').trim() === d.textContent?.trim());
      })
      .map((c) => c.querySelector('b')?.textContent || c.getAttribute('data-report')),
  );
  expect(bad, 'cards without their own Measures line').toEqual([]);
  await page.getByText('Not available yet').click();
  await expect(page.locator('.ab-lib-na')).toContainText('cannot show yet');
  await expect(page.locator('.ab-lib-na')).not.toContainText('has no data for yet');
});

/* ------------------------------------------------------------------ P48 */

test('P48 New schedule: a failed Create names the missing fields beside the button and focuses the first', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/library/scheduled', {
    extra: async (p) => {
      await p.route(/\/api\/tenant\/report\/schedules\//, (route) => {
        const action = new URL(route.request().url()).pathname.split('/').pop();
        if (action === 'types') return route.fulfill(ok([{ value: 'call-volume', label: 'Call volume' }]));
        return route.fulfill(ok([]));
      });
    },
  });
  await page.getByRole('button', { name: 'New schedule' }).first().click();
  const drawer = page.getByRole('dialog', { name: 'New schedule' });
  await drawer.getByRole('button', { name: 'Create schedule' }).click();
  const msg = drawer.getByTestId('schedule-form-missing');
  await expect(msg).toHaveText('Fill in: Name, Report, Send to');
  await expect(msg).toBeInViewport();
  await expect(drawer.getByRole('textbox', { name: 'Name', exact: true })).toBeFocused();
  await expect(drawer.getByRole('textbox', { name: 'Name', exact: true })).toHaveAttribute('aria-invalid', 'true');
  await drawer.getByRole('textbox', { name: 'Name', exact: true }).fill('Weekly');
  await expect(msg).toHaveText('Fill in: Report, Send to');
});

/* ------------------------------------------------------------------ P49 */

test('P49 menu: with every product open, opening a Contact centre page folds the others', async ({ page }) => {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('analytics:open-products', JSON.stringify({ phone: true, cc: true, captain: true, wfm: true }));
    } catch {
      /* none */
    }
  });
  await open(page, 'ADMIN', '/analytics/phone/live');
  const buttons = menu(page).locator('button.ab-pbtn');
  await expect(buttons.first()).toBeVisible();
  /* The first page keeps what was left open. */
  await expect(menu(page).locator('button.ab-pbtn[aria-expanded="true"]')).toHaveCount(await buttons.count());
  await menu(page).getByRole('link', { name: 'Queue performance' }).click();
  await expect(page).toHaveURL(/\/analytics\/contact-centre\/queues/);
  const open_ = menu(page).locator('button.ab-pbtn[aria-expanded="true"]');
  await expect(open_).toHaveCount(1);
  await expect(open_).toContainText('Contact centre');
});

/* ------------------------------------------------------------------ P52 */

test('P52 Contact menu: Copy e-mail address copies it and says so', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page, 'ADMIN', `/analytics/people/${OTHER_UUID}`);
  await page.getByTestId('person-contact').click();
  const menuEl = page.getByRole('menu', { name: 'Contact Grace Hopper' });
  await expect(menuEl.getByTestId('contact-email')).toHaveAttribute('href', 'mailto:grace@example.invalid');
  await menuEl.getByTestId('contact-copy-email').click();
  await expect(page.getByText('Copied grace@example.invalid')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('grace@example.invalid');
});

/* ------------------------------------------------------------------ P55 */

const headerColours = (page: Page) =>
  page.locator('header.mcm-app-header').evaluate((el) => {
    const square = el.querySelector('.bg-gray-100');
    return { bar: getComputedStyle(el).backgroundColor, square: square ? getComputedStyle(square).backgroundColor : '' };
  });

test('P55 dark mode: the app top bar is dark; light mode keeps it white', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics', { theme: 'dark' });
  await expect(page.locator('html')).toHaveClass(/dark/);
  const dark = await headerColours(page);
  expect(dark.bar).not.toBe('rgb(255, 255, 255)');
  expect(dark.square).not.toMatch(/^(oklch\(0\.967|rgb\(243, 244, 246)/);
  /* The Ctrl K hint and the avatar ring were left white on the dark bar. */
  const boxes = await page.locator('header.mcm-app-header').evaluate((el) => {
    const bg = (sel: string) => { const n = el.querySelector(sel); return n ? getComputedStyle(n).backgroundColor : 'missing'; };
    return { kbd: bg('.global-search-kbd'), avatar: bg('.mcm-avatar') };
  });
  for (const v of Object.values(boxes)) expect(v).not.toMatch(/^rgb\(255, 255, 255\)$/);
  /* The avatar's initials read on the dark circle: light text, not the dark shade drawn for white. */
  const initials = await page.locator('header.mcm-app-header .mcm-avatar > div.rounded-full').first().evaluate((n) => {
    const m = getComputedStyle(n).color.match(/\d+(\.\d+)?/g)!.map(Number);
    return (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255;
  });
  expect(initials).toBeGreaterThan(0.6);
  /* Every text, placeholder and tooltip in the dark bar and on the page reads against what is
     really behind it (see-through layers blended in): WCAG AA 4.5:1, 3:1 for large or bold 14 px+. */
  expect.soft(await lowContrast(page, 'header.mcm-app-header'), 'dark top bar').toEqual([]);
  expect.soft(await lowContrast(page, '.mcm-page.analytics-b'), 'dark Overview page').toEqual([]);
  const tip = page.locator('header.mcm-app-header [data-slot="tooltip-trigger"]').first();
  if (await tip.count()) {
    await tip.hover();
    await expect(page.locator('[data-slot="tooltip-content"]').first()).toBeVisible();
    expect.soft(await lowContrast(page, '[data-slot="tooltip-content"]'), 'dark tooltip').toEqual([]);
  }
  for (const [w, h] of [[1366, 768], [1365, 615]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.screenshot({ path: test.info().outputPath(`p55-dark-${w}x${h}.png`) });
  }
});

test('P55 dark mode: Contact centre, Workforce, People and Captain pages meet the contrast floor', async ({ page }) => {
  test.setTimeout(240_000);
  const paths = [
    '/analytics/contact-centre/queues-live', '/analytics/contact-centre/agents-live', '/analytics/contact-centre/queues',
    '/analytics/contact-centre/agents', '/analytics/contact-centre/flows', '/analytics/contact-centre/campaigns-live',
    '/analytics/workforce/real-time', '/analytics/workforce/schedules', '/analytics/workforce/time-off',
    '/analytics/people', '/analytics/captain/live', '/analytics/workforce/manage',
    '/analytics/contact-centre/queues?range=7d', '/analytics/contact-centre/agents?range=7d',
  ];
  for (const path of paths) {
    await open(page, 'ADMIN', path, { theme: 'dark' });
    await expect(page.locator('html')).toHaveClass(/dark/);
    await expect.soft(page.locator('.ab-main'), `${path} draws`).toBeVisible();
    await page.waitForTimeout(800);
    expect.soft(await lowContrast(page, '.mcm-page.analytics-b'), `dark ${path}`).toEqual([]);
  }
  /* Every tab of Edit schedules & time off, and of the agent and queue reports. */
  for (const [path, tabs] of [
    ['/analytics/workforce/manage', ['Time off', 'Schedules']],
    ['/analytics/contact-centre/agents?range=7d', ['Day', 'Breaks']],
  ] as const) {
    await open(page, 'ADMIN', path, { theme: 'dark' });
    for (const name of tabs) {
      const tab = page.getByRole('tab', { name, exact: true }).or(page.getByRole('button', { name, exact: true })).first();
      if (!(await tab.count())) continue;
      await tab.click();
      await page.waitForTimeout(600);
      expect.soft(await lowContrast(page, '.mcm-page.analytics-b'), `dark ${path} › ${name}`).toEqual([]);
    }
  }
});

test('P55 light mode: the top bar is still white', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics');
  const light = await headerColours(page);
  expect(light.bar).toBe('rgb(255, 255, 255)');
  expect(ME_UUID).toBeTruthy();
});

/* ------------------------------------------------------------------ P18 */

const AGENT_ROWS = [
  { uuid: ME_UUID, first_name: 'Ada', last_name: 'Lovelace', extension: '1001', stats: { total_calls: 50, outgoing_calls: 45, answered_calls: 5, incoming_calls: 5, incoming_answered_calls: 5, time_on_calls_raw: 900 } },
  { uuid: OTHER_UUID, first_name: 'Grace', last_name: 'Hopper', extension: '1002', stats: { total_calls: 12, outgoing_calls: 2, answered_calls: 10, incoming_calls: 10, incoming_answered_calls: 10, time_on_calls_raw: 3600 } },
];

const agentsRoute = (sent: any[]) => async (p: Page) => {
  await p.route(/\/api\/tenant\/report\/agents/, (route) => {
    const b = route.request().postDataJSON() || {};
    sent.push(b);
    /* Without the gateway kit tenant-api refuses unknown keys; with it the gateway takes all_roles out. */
    const allowed = ['page', 'limit', 'sort', 'filter', 'filter_date', 'timezone', 'extensions', 'all_roles'];
    const bad = Object.keys(b).find((k) => !allowed.includes(k));
    if (bad) return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ success: false, error: { message: `"${bad}" is not allowed` } }) });
    const rows = b.all_roles ? AGENT_ROWS : AGENT_ROWS.slice(1);
    return route.fulfill(ok({ totalItems: rows.length, totalPages: 1, rows }));
  });
};

const recordLine = (page: Page) => page.getByText(/^\d+ record\(s\)$/).first();

test('P18 Agent performance, capability on: all_roles is sent and every person with an extension is listed; search recounts', async ({ page }) => {
  const sent: any[] = [];
  await open(page, 'ADMIN', '/analytics/contact-centre/agents?range=30d', { caps: { 'agents-all-roles': true }, extra: agentsRoute(sent) });
  await expect(page.getByText('Ada Lovelace').first()).toBeVisible();
  await expect(page.getByText('Grace Hopper').first()).toBeVisible();
  expect(sent.length).toBeGreaterThan(0);
  expect(sent.every((b) => b.all_roles === true)).toBe(true);
  await expect(recordLine(page)).toHaveText('2 record(s)');
  await page.getByRole('textbox', { name: 'Search', exact: true }).fill('nobody here');
  await expect(page.getByText('No agent reports found')).toBeVisible({ timeout: 5000 });
  await expect(recordLine(page)).toHaveText('0 record(s)');
  await page.getByRole('textbox', { name: 'Search', exact: true }).fill('ada');
  await expect(page.getByText('Grace Hopper')).toHaveCount(0, { timeout: 5000 });
  await expect(recordLine(page)).toHaveText('1 record(s)');
});

test('P18 Agent performance, capability off: the body is exactly as before (no all_roles)', async ({ page }) => {
  const sent: any[] = [];
  await open(page, 'ADMIN', '/analytics/contact-centre/agents?range=30d', { extra: agentsRoute(sent) });
  await expect(page.getByText('Grace Hopper').first()).toBeVisible();
  expect(sent.length).toBeGreaterThan(0);
  expect(sent.some((b) => 'all_roles' in b)).toBe(false);
});

/* ------------------------------------------------------------------ P25 */

test('P25 Goal by queue asks for campaign queues under its own cache key; campaign rows say Set by its campaign', async ({ page }) => {
  const bodies: any[] = [];
  await open(page, 'ADMIN', '/analytics/settings/definitions', {
    extra: async (p) => {
      await p.route('**/api/call-queue/list', (route) => {
        const b = route.request().postDataJSON() || {};
        bodies.push(b);
        const rows = [
          { uuid: 'q-1', name: 'Inbound - support', type: 'QUEUE' },
          ...(b.include_campaign ? [{ uuid: 'q-c1', name: 'Test Progressive Campaign', type: 'CAMPAIGN' }, { uuid: 'q-c2', name: 'New_Predictive', type: 'CAMPAIGN' }] : []),
        ];
        return route.fulfill(ok({ rows, total: rows.length, totalItems: rows.length }));
      });
    },
  });
  await expect(page.getByRole('row', { name: /Test Progressive Campaign/ })).toContainText('Set by its campaign');
  await expect(page.getByRole('row', { name: /New_Predictive/ })).toContainText('Set by its campaign');
  await expect(page.getByRole('row', { name: /Inbound - support/ })).toContainText('Edit in queue settings');
  expect(bodies.some((b) => b.include_campaign === true)).toBe(true);
  /* The live contact-centre list (its own key) still asks for phone queues only. */
  await page.goto('/analytics/contact-centre/queues-live');
  await expect.poll(() => bodies.filter((b) => !b.include_campaign).length).toBeGreaterThan(0);
});

test('P25 Goal by queue on a server without include_campaign: phone queues only, no error', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/settings/definitions', {
    extra: async (p) => {
      await p.route('**/api/call-queue/list', (route) => route.fulfill(ok({ rows: [{ uuid: 'q-1', name: 'Inbound - support' }], total: 1, totalItems: 1 })));
    },
  });
  await expect(page.getByRole('row', { name: /Inbound - support/ })).toContainText('Edit in queue settings');
  await expect(page.getByText('The queue list did not load')).toHaveCount(0);
});
