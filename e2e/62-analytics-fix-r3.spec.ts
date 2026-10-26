import { expect, test, type Page } from '@playwright/test';
import { OTHER_UUID } from './support/api-mock';
import { ALAN, fits, json, ok, open, tile } from './support/people-world';

/*
 * Analytics retest of 26 Oct 2026, round 3:
 *   R3-1 a break carried over from an earlier day is drawn from the day's
 *        start and listed with its date; it counts on the day it began, and
 *        only its minutes inside the day are added up (the agent-day
 *        summary's own rule) - person Today, person Workforce, Workforce ›
 *        Breaks and Agent performance › Day agree;
 *   R3-2 Agent performance › Day shows the adherence campaign-api measured
 *        against a published schedule, "No schedule" otherwise, and its note
 *        no longer says campaign calls only / schedules do not exist;
 *   R3-3 Targets & settings says which zone each kind of report counts in,
 *        and the requests prove it (browser zone to tenant-api's call
 *        reports, company zone to campaign-api's agent-day reports).
 */

test.use({ timezoneId: 'UTC', viewport: { width: 1366, height: 768 } });

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Yesterday 12:52 UTC, still open now: Grace's lunch carried over into today. */
const carried = (dayStart: number) => {
  const started = dayStart - 86_400_000 + (12 * 60 + 52) * 60_000;
  const d = new Date(started);
  return {
    started,
    label: `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, 12:52`,
    row: {
      user_uuid: OTHER_UUID, name: 'Grace Hopper', extension: '1002', reason: 'Lunch', reason_id: 'lunch', source: 'agent',
      started, ended: null, seconds: Math.round((Date.now() - started) / 1000), allowance_minutes: 30, over_by_s: Math.round((Date.now() - started) / 1000) - 1800,
    },
  };
};

/** Today's breaks list = the world's own lunch today plus the carried-over one. */
const withCarried = async (p: Page, w: any) => {
  const c = carried(w.dayStart);
  await p.route('**/api/call-queue/agent-day/breaks', (route) => route.fulfill(json({ success: true, data: { rows: [c.row, ...w.breaks], truncated: false } })));
};

/* ------------------------------------------------------------------ R3-1 */

test('R3-1 person Today: a carried-over lunch is drawn from midnight with its date, listed as "D Mon, 12:52", and not counted as a break today', async ({ page }) => {
  const { w } = await open(page, 'ADMIN', `/analytics/people/${OTHER_UUID}`, { extra: withCarried });
  const c = carried(w.dayStart);
  const events = page.getByTestId('person-events');
  const line = events.locator('li', { hasText: 'On break · Lunch (allowance 30 min)' });
  await expect(line).toHaveCount(2);
  await expect(line.locator('time').filter({ hasText: c.label })).toHaveCount(1);
  /* The timeline's break bar for it starts at the day's start; its tip carries the date. */
  const bar = page.locator('.wf-tl-bar.thin span[title*="Began on an earlier day"]');
  await expect(bar).toHaveCount(1);
  await expect(bar).toHaveAttribute('title', new RegExp(`^Break: Lunch ${c.label}–now`));
  /* Counted on the day it began: today has one break (the world's own lunch), and the strip says one came from earlier. */
  const strip = page.getByTestId('person-today-strip');
  await expect(strip).toContainText('1 break · 1 over · 1 from an earlier day');
  await fits(page, 'Person Today with a carried-over break');
});

test('R3-1 person Workforce, one day: the carried-over break is listed with its date and drawn when no schedule is published', async ({ page }) => {
  const { w } = await open(page, 'ADMIN', `/analytics/people/${OTHER_UUID}?tab=workforce&range=today`, {
    extra: async (p, world) => {
      await withCarried(p, world);
      /* No published schedule today: the duty history lane (with its breaks) is drawn. */
      await p.route('**/api/call-queue/workforce/schedule/list', (route) => route.fulfill(json({ success: true, data: { rows: [] } })));
    },
  });
  const c = carried(w.dayStart);
  const breaks = page.locator('.ab-panel', { has: page.getByText(/^Breaks \(\d+\)$/) });
  await expect(breaks.locator('tr', { hasText: c.label })).toHaveCount(1);
  await expect(page.locator('.wf-tl-bar.thin span[title*="Began on an earlier day"]')).toHaveCount(1);
  /* The KPI counts breaks that began today only. */
  await expect(tile(page, 'Breaks over allowance')).toContainText('of 1 breaks');
});

test('R3-1 Workforce › Breaks, today: started shows the date, Breaks taken leaves it out, minutes count only today', async ({ page }) => {
  const { w } = await open(page, 'ADMIN', '/analytics/workforce/breaks?tab=breaks', { extra: withCarried });
  const c = carried(w.dayStart);
  await expect(tile(page, 'Breaks taken')).toContainText('1');
  await expect(tile(page, 'Breaks taken')).toContainText('1 carried over from an earlier day');
  /* Only the lunch that began today is judged against its allowance. */
  await expect(tile(page, 'Over allowance')).toContainText('1');
  await expect(tile(page, 'Over allowance')).toContainText('10 min over in total');
  const row = page.locator('tr', { hasText: c.label });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('On it now');
  await expect(page.getByText('1 began before this day: listed with its date, counted on the day it began.')).toBeVisible();
  /* By person: one break today plus one from an earlier day; time on break is today's part (40 min + since midnight). */
  await page.getByRole('tab', { name: /By person/ }).click();
  const grace = page.locator('tr', { hasText: 'Grace Hopper' });
  await expect(grace.locator('td').nth(1)).toHaveText('1 + 1 from an earlier day');
  /* Today's lunch (40 min) + the carried one from midnight to now; never the carried break's whole length (over a day). */
  const text = (await grace.locator('td').nth(2).innerText()).trim();
  const [, h, m] = text.match(/^(?:(\d+)h )?(\d+)m$/) || [];
  const minutes = Number(h || 0) * 60 + Number(m);
  const expected = Math.floor((Date.now() - w.dayStart) / 60000) + 40;
  expect(Math.abs(minutes - expected), `time on break ${text}`).toBeLessThanOrEqual(2);
  await fits(page, 'Workforce breaks with a carried-over break');
});

/* ------------------------------------------------------------------ R3-1 + R3-2 */

test('R3-2 Agent performance › Day: measured adherence is shown, No schedule otherwise; a carried-over break is not "×0"; the note is current', async ({ page }) => {
  const asked: any[] = [];
  await open(page, 'ADMIN', '/analytics/contact-centre/agents?range=today', {
    extra: async (p, w) => {
      await p.route('**/api/call-queue/agent-day/summary', (route) => {
        const b = route.request().postDataJSON() || {};
        asked.push(b);
        const rows = w.summary.map((r: any) =>
          r.user_uuid === OTHER_UUID
            ? { ...r, name: 'Grace Hopper', extension: '1002', adherence: 6, breaks: [{ reason: 'Lunch', reason_id: 'lunch', count: 0, seconds: 3600 }] }
            : { ...r, name: 'Alan Turing', extension: '1003', breaks: [] },
        );
        return route.fulfill(json({ success: true, data: { rows, range: { date_from: b.date_from, date_to: b.date_to, timezone: 'UTC', days: 1 }, now: Date.now(), truncated: false } }));
      });
    },
  });
  await page.getByRole('tab', { name: 'Day', exact: true }).click();
  const table = page.locator('table', { has: page.locator('th', { hasText: /^Adherence$/ }) });
  const col = await table.locator('th').allInnerTexts();
  const adh = col.findIndex((t) => /^adherence$/i.test(t.trim()));
  const brk = col.findIndex((t) => /^breaks$/i.test(t.trim()));
  const grace = table.locator('tr', { hasText: 'Grace Hopper' });
  const alan = table.locator('tr', { hasText: 'Alan Turing' });
  await expect(grace.locator('td').nth(adh)).toHaveText('6%');
  await expect(alan.locator('td').nth(adh)).toHaveText('No schedule');
  await expect(grace.locator('td').nth(brk)).toHaveText('Lunch (began on an earlier day) 1:00:00');
  await expect(table).not.toContainText('×0');
  await expect(table).not.toContainText('Needs schedules');
  /* The request carries each activity code's category, as Workforce's does, so both judge a block alike. */
  expect(asked.some((b) => b.activity_categories?.lunch === 'meal' && b.activity_categories?.break === 'break')).toBe(true);
  const note = page.getByText(/^Days are cut at midnight/);
  await expect(note).toContainText('On calls is every call that reached the person: queue, direct and campaign.');
  await expect(note).toContainText('Adherence is measured on a day with a published schedule');
  await expect(note).not.toContainText('campaign calls only');
  await expect(note).not.toContainText('do not exist yet');
  expect(ALAN).toBeTruthy();
});

/* ------------------------------------------------------------------ R3-3 */

test.describe('R3-3 a New York browser, a Kolkata company', () => {
  test.use({ timezoneId: 'America/New_York' });

  const kolkata = async (p: Page) => {
    await p.route('**/api/site/list', (route) => route.fulfill(ok({ rows: [{ uuid: 'site-London', name: 'London', is_main: true, timezone: 'Asia/Kolkata' }], total: 1 })));
  };

  test('Targets & settings says which zone each kind of report counts in', async ({ page }) => {
    await open(page, 'ADMIN', '/analytics/settings/definitions', { extra: kolkata });
    await expect(page.getByTestId('set-time-zone')).toHaveText('Company: Asia/Kolkata · Yours: America/New_York');
    const rule = page.getByTestId('set-time-zone-rule');
    await expect(rule).toContainText('Call, queue, message and Captain reports count days and hours in this browser’s zone (America/New_York)');
    await expect(rule).toContainText('the server counts in the zone it is sent');
    await expect(rule).toContainText('Agent performance › Day and Breaks count in the company’s zone (Asia/Kolkata), so everyone reads the same day.');
    await expect(rule).not.toContainText('time zone of the browser they are opened in');
  });

  test('the requests match the sentence: call reports send the browser zone, agent-day reports the company zone', async ({ page }) => {
    const calls: any[] = [];
    const day: any[] = [];
    await open(page, 'ADMIN', '/analytics/phone/calls', {
      extra: async (p) => {
        await kolkata(p);
        await p.route(/\/api\/tenant\/report\/calls\/summary/, (route) => {
          calls.push(route.request().postDataJSON() || {});
          return route.fulfill(ok({ totals: { calls: 0, in: 0, out: 0, internal: 0, answered: 0, missed: 0, abandoned: 0, voicemail: 0, talk_seconds: 0, charge: 0 }, buckets: [], heat: [], outcomes: [] }));
        });
        await p.route('**/api/call-queue/agent-day/breaks', (route) => {
          day.push(route.request().postDataJSON() || {});
          return route.fulfill(json({ success: true, data: { rows: [], truncated: false } }));
        });
      },
    });
    await expect.poll(() => calls.length).toBeGreaterThan(0);
    expect(calls.every((b) => b.tz === 'America/New_York')).toBe(true);
    await page.goto('/analytics/workforce/breaks');
    await expect.poll(() => day.length).toBeGreaterThan(0);
    expect(day.every((b) => b.timezone === 'Asia/Kolkata')).toBe(true);
  });
});
