import { expect, test, type Page } from '@playwright/test';
import { OTHER_UUID } from './support/api-mock';
import { ALAN, EVERYONE, fits, json, ok, open, shot, tile } from './support/people-world';

/*
 * Analytics fix program, agent F1 (24 Oct 2026): the shared kit and formats.
 *   P2  phone numbers keep their "+"          P3  Direction says Incoming for a missed call
 *   P4  chart axis: unique whole steps        P5  tile sub-lines are whole sentences at zero
 *   P13 no bare "—" in the wrapped screens    P14 Last 7 / 30 Days are 7 / 30 calendar days
 *   P34 Not measured when nothing AI-scored   P42 the sort arrow matches the order
 *   P43 "since" carries the date              P46 empty panels, tiles and headers stay
 *   P53 company and viewer time zone          P54 long e-mail addresses end with …
 */

test.use({ timezoneId: 'UTC', viewport: { width: 1366, height: 768 } });

const GRACE = `/analytics/people/${OTHER_UUID}`;
const ymd = (daysBack: number) => new Date(Date.now() - daysBack * 86_400_000).toISOString().slice(0, 10);
const stat = (page: Page, label: string) => page.locator('.stat', { has: page.locator('.k', { hasText: new RegExp(`^${label}$`) }) });
/** No element in the page body whose whole text is a bare dash. */
const bareDashes = (page: Page) =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll('.ab-main *'))
      .filter((el) => el.children.length === 0 && (el.textContent || '').trim() === '—')
      .map((el) => (el as HTMLElement).outerHTML.slice(0, 120)),
  );

test('P2 + P3: a missed call from a bare-digit number reads Incoming, with the number as +digits', async ({ page }) => {
  await open(page, 'ADMIN', `${GRACE}?tab=calls`, {
    extra: async (p, w) => {
      await p.route(/\/api\/tenant\/report\/calls\/list/, (route) => {
        const b = route.request().postDataJSON() || {};
        const rows = [
          {
            id: 'bare-1', sipcall_id: 'bare-1', start: w.iso(30), end: w.iso(29), direction: 'in', outcome: 'missed',
            from: { number: '13159616248', name: null, extension: null }, to: { number: '919004583988', name: null, extension: '1002' },
            did: '+13155550100', route: null, agent: { extension: null, name: null }, talk_seconds: 0, wait_seconds: 20, mos: null, charge: null, has_recording: false, legs: 1,
          },
          {
            id: 'bare-2', sipcall_id: 'bare-2', start: w.iso(40), end: w.iso(39), direction: 'in', outcome: 'voicemail',
            from: { number: '16592427181', name: 'Lena Fox', extension: null }, to: { number: '', name: null, extension: '1002' },
            did: '+13155550100', route: null, agent: { extension: null, name: null }, talk_seconds: 30, wait_seconds: 20, mos: null, charge: null, has_recording: true, legs: 1,
          },
        ];
        return route.fulfill(ok({ range: { from: b.from, to: b.to, tz: b.tz }, scope: { level: 'company' }, page: b.page, limit: b.limit, total: rows.length, totals: { calls: 2, in: 2, out: 0, internal: 0 }, rows }));
      });
    },
  });
  const table = page.getByTestId('calls-table');
  const missed = table.locator('tbody tr', { hasText: '+13159616248' }).first();
  await expect(missed).toBeVisible();
  await expect(missed).toContainText('Incoming');
  await expect(missed).toContainText('Missed');
  const vm = table.locator('tbody tr', { hasText: 'Lena Fox' }).first();
  await expect(vm).toContainText('+16592427181');
  await expect(vm).toContainText('Incoming');
  await expect(vm).toContainText('Voicemail');
  await shot(page, 'f1-p2-p3-person-calls');
});

test('P4 + P46: Meetings by day has unique whole-number axis labels, and every tile has a sub-line', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/phone/meetings?range=7d', {
    extra: async (p) => {
      await p.route(/\/api\/video\/report\/meetings/, (route) =>
        route.fulfill(
          ok({
            total: 2, minutes: 50, avg_participants: 2, recorded: 1,
            by_day: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ day: ymd(6 - d), count: d === 2 || d === 5 ? 1 : 0 })),
            by_host: [{ user_uuid: OTHER_UUID, meetings: 2, minutes: 50, recorded: 1 }],
          }),
        ),
      );
    },
  });
  await expect(page.getByRole('heading', { name: 'Meetings per day' })).toBeVisible();
  const labels = await page.locator('svg.ab-svg text[text-anchor="end"]').allTextContents();
  expect(labels).toEqual(['0', '1']);
  await expect(tile(page, 'Meetings').locator('.ab-kd')).toHaveText('in this range');
  await expect(tile(page, 'Meeting time').locator('.ab-kd')).toHaveText('total of all meetings');
  await expect(tile(page, 'Avg people per meeting').locator('.ab-kd')).toHaveText('people who joined, per meeting');
  await expect(tile(page, 'Recorded').locator('.ab-kd')).toHaveText('of 2 meetings had a recording');
  await fits(page, 'Meetings');
});

test('P14: Last 7 Days asks for today and the 6 days before; Last 30 Days for today and 29 before', async ({ page }) => {
  const asked: any[] = [];
  const meetings = async (p: Page) => {
    await p.route(/\/api\/video\/report\/meetings/, (route) => {
      asked.push(route.request().postDataJSON() || {});
      return route.fulfill(ok({ total: 0, minutes: 0, avg_participants: 0, recorded: 0, by_day: [], by_host: [] }));
    });
  };
  await open(page, 'ADMIN', '/analytics/phone/meetings?range=7d', { extra: meetings });
  await expect.poll(() => asked.find((b) => b.to === ymd(0))?.from).toBe(ymd(6));
  asked.length = 0;
  await page.goto('/analytics/phone/meetings?range=30d');
  await expect.poll(() => asked.find((b) => b.to === ymd(0))?.from).toBe(ymd(29));
});

test('P5: a Copilot person with no cards shown and a host with no meetings read as whole sentences', async ({ page }) => {
  await open(page, 'ADMIN', `/analytics/people/${ALAN}?tab=captain`, {
    extra: async (p) => {
      await p.route(/\/api\/video\/report\/meetings/, (route) => route.fulfill(ok({ total: 0, minutes: 0, avg_participants: 0, recorded: 0, by_day: [], by_host: [], rows: [] })));
    },
  });
  const helpful = tile(page, 'Marked helpful');
  await expect(helpful.locator('.ab-kd')).toHaveText('none shown yet');
  await expect(page.locator('.ab-main')).not.toContainText('of shown');
  await page.getByRole('tab', { name: 'Meetings', exact: true }).click();
  await expect(tile(page, 'Participants').locator('.ab-kv')).toHaveText('0');
});

test('P13: a queue with no calls in the range shows 0 and No calls, never a bare dash', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/contact-centre/queues/q-support?range=7d');
  await expect(stat(page, 'Offered').locator('.v')).toHaveText('0');
  await expect(stat(page, 'Handled').locator('.v')).toHaveText('0');
  await expect(stat(page, 'Abandoned').locator('.v')).toHaveText('0');
  await expect(stat(page, 'Abandon rate').locator('.v')).toHaveText('No calls');
  await expect(stat(page, 'Service level').locator('.v')).toHaveText('No calls');
  await expect(stat(page, 'Avg wait').locator('.v')).toHaveText('No calls');
  await expect(stat(page, 'Talk time').locator('.v')).toHaveText('00:00');
  expect(await bareDashes(page)).toEqual([]);
  await shot(page, 'f1-p13-queue-page');
});

test('P34: with nothing AI-scored, the Scorecard and person Quality say Not measured, not 0%', async ({ page }) => {
  const empty = async (p: Page) => {
    await p.route(/\/api\/ai\/quality\/report/, (route) => route.fulfill(ok({ summary: { evaluated: 0, issue_resolved_pct: 0, policy_adherence_pct: 0, avg_predicted_csat: 0 }, rows: [] })));
  };
  await open(page, 'ADMIN', '/analytics/contact-centre/quality?tab=scorecard', { extra: empty });
  await expect(stat(page, 'Evaluated interactions').locator('.v')).toHaveText('0');
  for (const label of ['Resolved', 'Evidenced policy followed', 'Predicted CSAT']) {
    await expect(stat(page, label).locator('.v')).toHaveText('Not measured');
  }
  await page.goto(`${GRACE}?tab=quality`);
  await expect(tile(page, 'Predicted CSAT').locator('.ab-kv')).toHaveText('Not measured');
  await expect(tile(page, 'Predicted CSAT').locator('.ab-kd')).toHaveText('No AI-scored calls');
  await expect(tile(page, 'Policy followed').locator('.ab-kv')).toHaveText('Not measured');
  await expect(page.locator('.ab-main')).not.toContainText('4 very satisfied');
});

test('P42: the first click on Calls today puts the busiest first under a down arrow', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/people');
  const table = page.getByTestId('people-table');
  await expect(table.locator(`tr[data-person="${OTHER_UUID}"]`)).toBeVisible();
  await table.getByRole('button', { name: 'Sort by Calls today' }).click();
  const th = table.locator('th', { has: page.getByRole('button', { name: 'Sort by Calls today' }) });
  await expect(th).toHaveAttribute('aria-sort', 'descending');
  await expect(th).toContainText('↓');
  await expect(table.locator('tbody tr').first()).toContainText('Grace Hopper');
  await table.getByRole('button', { name: 'Sort by Calls today' }).click();
  await expect(th).toHaveAttribute('aria-sort', 'ascending');
  await expect(th).toContainText('↑');
  await expect(table.locator('tbody tr').first()).not.toContainText('Grace Hopper');
});

test('P43: a duty change on an earlier day shows its date', async ({ page }) => {
  const since = Date.now() - 3 * 86_400_000;
  await open(page, 'ADMIN', GRACE, {
    extra: async (p) => {
      await p.route('**/api/call-queue/agent/duty/list', (route) =>
        route.fulfill(
          json({ success: true, data: { rows: [{ user_uuid: OTHER_UUID, extension: '1002', name: 'Grace Hopper', duty: 'off_duty', on_call: false, reason: '', reason_id: '', since: Math.round(since / 1000), pending: null, no_answer_count: 0, max_no_answer: 3, missed_too_many: false, queues: 1 }] } }),
        ),
      );
    },
  });
  const d = new Date(since);
  const day = `${d.getUTCDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]}`;
  const time = `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  await expect(page.getByText(`since ${day}, ${time}`).first()).toBeVisible();
});

test('P46: Time off with no requests keeps its columns; SMS log always has a Cost tile', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/workforce/time-off', {
    extra: async (p) => {
      await p.route('**/api/call-queue/workforce/timeoff/list', (route) => route.fulfill(json({ success: true, data: { rows: [] } })));
    },
  });
  const requests = page.getByRole('table').filter({ has: page.getByRole('cell', { name: 'No time-off requests' }) });
  await expect(requests.locator('thead th', { hasText: /^Code$/ })).toBeVisible();
  await expect(requests.locator('thead th', { hasText: /^Dates$/ })).toBeVisible();
  await expect(requests.locator('thead th', { hasText: /^Status$/ })).toBeVisible();
  await page.goto('/analytics/phone/sms');
  await expect(tile(page, 'Cost')).toBeVisible();
  await expect(tile(page, 'Cost').locator('.ab-kv')).toHaveText(/^(0\.00|Not measured)$/);
});

test('P53: Targets & settings shows the company zone and the viewer’s zone', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/settings/definitions');
  await expect(page.getByTestId('set-time-zone')).toHaveText('Company: UTC · Yours: UTC');
});

test('P54: a long e-mail stays on one line and ends with an ellipsis, at 1366×768, 1365×615 and in dark mode', async ({ page }) => {
  const long = 'rajangupta2.with.a.very.long.mailbox.name@ucaas-company-example.invalid';
  const roster = EVERYONE.map((p) => (p.uuid === OTHER_UUID ? { ...p, email: long } : p));
  for (const [w, h, theme] of [[1366, 768, undefined], [1365, 615, undefined], [1366, 768, 'dark']] as const) {
    await page.setViewportSize({ width: w, height: h });
    await open(page, 'ADMIN', '/analytics/people', { roster, ...(theme ? { theme } : {}) });
    const email = page.getByTestId('people-table').locator(`tr[data-person="${OTHER_UUID}"] .pl-email`);
    await expect(email).toHaveAttribute('title', long);
    const m = await email.evaluate((el) => {
      const s = getComputedStyle(el);
      return { ws: s.whiteSpace, to: s.textOverflow, clipped: el.scrollWidth > el.clientWidth, h: el.getBoundingClientRect().height, lh: parseFloat(s.lineHeight) || parseFloat(s.fontSize) * 1.5 };
    });
    expect(m.ws).toBe('nowrap');
    expect(m.to).toBe('ellipsis');
    expect(m.clipped).toBe(true);
    expect(m.h).toBeLessThan(m.lh * 1.6);
    await fits(page, `People ${w}x${h}${theme ? ' dark' : ''}`);
    await shot(page, `f1-p54-people-${w}x${h}${theme ? '-dark' : ''}`);
  }
});
