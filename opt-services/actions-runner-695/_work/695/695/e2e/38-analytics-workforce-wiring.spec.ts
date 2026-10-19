import { expect, test, type Page, type Request } from '@playwright/test';
import { ME_UUID, OTHER_UUID, mockApi, signedIn } from './support/api-mock';

/*
 * Analytics › Workforce reads real figures (owner, 17 Oct 2026: "wire up
 * everything properly so that real values update properly in the correct
 * place").
 *
 * campaign-api (MCM_ANALYTICS_WIRING_V1) now works adherence out of PUBLISHED
 * schedules against the duty history and puts it on the agent-day summary
 * rows: adherence, scheduled_s, in_adherence_s, conformance_pct, exceptions[].
 * The page asks for every published day (include_scheduled, so a person who
 * never signed in counts as 0 %) and sends each activity code's category,
 * which the server cannot read (codes live in company settings).
 *
 * Coverage counts published days only and cuts the half hours in the zone the
 * schedules are written in; the page shows that zone.
 *
 * Shapes are the server's, read from the patched repository and side-car
 * (server/analytics-kits/campaign-analytics), never from a live call.
 */

const PLAN = {
  reports: { IS_SHOW: true, action: { view: true, sms: true, call_recording_listen: true } },
  monitoring: { IS_SHOW: true, action: { view: true, listen: true } },
  phone_system_action: { IS_SHOW: true, access: { QUEUE: true, DEPARTMENT: true, IVR: true }, action: { view: true } },
  campaign: { IS_SHOW: true, action: { view: true } },
  ai: { IS_SHOW: true, action: { view: true } },
  video: { IS_SHOW: true, action: { view: true } },
  omni_channel: { IS_SHOW: true, action: { view: true } },
};

const json = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

const BREAK_REASONS = {
  schema_version: 2,
  reasons: [
    { id: 'lunch', name: 'Lunch', category: 'meal', limit_minutes: 30, max_per_day: null, built_in: true },
    { id: 'break', name: 'Break', category: 'break', limit_minutes: 15, max_per_day: null, built_in: true },
    { id: 'vacation', name: 'Vacation', category: 'time_off', limit_minutes: null, max_per_day: null, built_in: false },
  ],
};

const day = (date: string, extra: Record<string, unknown>) => ({
  date,
  signed_in_s: 28800,
  on_duty_s: 27000,
  on_call_s: 3600,
  wrapup_s: 300,
  free_s: 23100,
  break_s: 1800,
  breaks: [],
  connected_calls: 12,
  ...extra,
});

const ROWS = [
  day('2026-10-16', {
    user_uuid: ME_UUID, name: 'Ada Lovelace', adherence: 95.8, adherence_pct: 95.8, scheduled_s: 28800, in_adherence_s: 27600,
    conformance_pct: 95.6, scheduled_on_queue_s: 27000, worked_on_queue_s: 25800, schedule_timezone: 'Asia/Kolkata',
    exceptions: [
      { start: '09:00', end: '09:10', expected: 'on_queue', actual: 'off_duty', seconds: 600 },
      { start: '13:30', end: '13:40', expected: 'on_queue', actual: 'on_break', seconds: 600 },
    ],
  }),
  day('2026-10-16', {
    user_uuid: OTHER_UUID, name: 'Grace Hopper', signed_in_s: 0, on_duty_s: 0, on_call_s: 0, connected_calls: 0, no_activity: true,
    adherence: 0, adherence_pct: 0, scheduled_s: 28800, in_adherence_s: 0, conformance_pct: 0, exceptions: [
      { start: '09:00', end: '17:00', expected: 'on_queue', actual: 'off_duty', seconds: 28800 },
    ],
  }),
  day('2026-10-17', { user_uuid: 'u-3', name: 'Alan Turing', adherence: null, adherence_reason: 'not started yet', scheduled_s: 0, in_adherence_s: 0, exceptions: [] }),
  day('2026-10-16', { user_uuid: 'u-4', name: 'Katherine Johnson', adherence: null, adherence_reason: 'needs schedules' }),
];

const open = async (page: Page, tab: string) => {
  await mockApi(page, { planFeatures: PLAN });
  await page.route('**/api/tenant/user/company-settings/get', (route) =>
    route.fulfill(json({ status: true, message: 'Success', data: { result: { section: 'break_reasons', settings: BREAK_REASONS, version: 3 } } })),
  );
  const summaries: Request[] = [];
  await page.route('**/api/call-queue/agent-day/summary', (route) => {
    summaries.push(route.request());
    return route.fulfill(json({
      success: true,
      data: {
        rows: ROWS,
        range: { date_from: '2026-10-11', date_to: '2026-10-17', timezone: 'Asia/Kolkata', days: 7 },
        now: Date.now(),
        sources: { adherence: 'published schedules compared minute by minute with the duty history; a day without a published schedule says needs schedules' },
        truncated: false,
      },
    }));
  });
  const coverages: Request[] = [];
  await page.route('**/api/call-queue/workforce/coverage', (route) => {
    coverages.push(route.request());
    return route.fulfill(json({
      success: true,
      data: {
        message: 'Success', date: '2026-10-16', timezone: 'Europe/London', weeks_used: 4, handle_seconds: 61, occupancy: 0.85,
        scheduled_people: 11, published_days: 12, bucket_timezone: 'Asia/Kolkata',
        buckets: Array.from({ length: 48 }, (_, i) => {
          const start = `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`;
          const scheduled = i >= 18 && i < 36 ? 11 : 0;
          const need = i === 32 ? 12 : i >= 20 && i < 34 ? 1 : 0;
          return { start, scheduled, need, gap: scheduled - need, calls: need ? 1.5 : 0 };
        }),
        note: 'Need = average calls of the last four same weekdays × handle time ÷ 30 min ÷ occupancy target.',
      },
    }));
  });
  await signedIn(page);
  await page.goto(`/analytics/contact-centre/workforce?tab=${tab}`);
  return { summaries, coverages };
};

test('Adherence shows the measured figures, counts a no-show, and asks for published days with activity categories', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  /* The old address lands on Workforce › Adherence & conformance (17 Oct: the section moved). */
  const { summaries } = await open(page, 'adherence');
  await expect(page).toHaveURL(/\/analytics\/workforce\/adherence$/);

  const table = page.locator('.ab-panel', { has: page.getByRole('heading', { name: 'Agents' }) }).locator('table');
  await expect(table.locator('tr', { hasText: 'Ada Lovelace' })).toContainText('96%');
  await expect(table.locator('tr', { hasText: 'Ada Lovelace' })).toContainText('95.6%');
  await expect(table.getByText('not signed in')).toBeVisible();
  await expect(table.locator('tr', { hasText: 'Grace Hopper' })).toContainText('0%');
  await expect(table.getByText('Not started yet')).toBeVisible();
  await expect(table.getByText('Needs schedules')).toBeVisible();

  /* Tiles: two measured person-days (95.8 % and the no-show's 0 %), totalled from minutes: 27600 ÷ 57600 = 47.9 %. */
  const tile = (label: string) => page.locator('.ab-kpi', { has: page.locator('.ab-kl', { hasText: new RegExp(`^${label}$`) }) });
  await expect(tile('Measured days')).toContainText('2');
  await expect(tile('Measured days')).toContainText('1 need a published schedule');
  await expect(tile('Measured days')).toContainText('1 not signed in');
  await expect(tile('Adherence')).toContainText('47.9%');

  /* Every exception has a row of its own under Exceptions. */
  await page.getByRole('tab', { name: /Exceptions/ }).click();
  await expect(page.locator('tr', { hasText: 'Ada Lovelace' }).filter({ hasText: '09:00–09:10' })).toContainText('Off duty');

  await expect(page.getByText(/Source: published schedules compared minute by minute/)).toBeVisible();

  /* What the page asked for: every published day, and the categories of the codes. */
  await expect.poll(() => summaries.length).toBeGreaterThan(0);
  const body = summaries[summaries.length - 1].postDataJSON();
  expect(body.include_scheduled).toBe(true);
  expect(body.activity_categories).toMatchObject({ lunch: 'meal', break: 'break', vacation: 'time_off' });
  expect(errors, 'no script errors').toEqual([]);
});

test('Coverage shows people on queue in published days and the zone the half hours are cut in', async ({ page }) => {
  const { coverages } = await open(page, 'coverage');
  await expect(page).toHaveURL(/\/analytics\/workforce\/coverage$/);
  const tile = page.locator('.ab-kpi', { has: page.locator('.ab-kl', { hasText: /^Scheduled people$/ }) });
  await expect(tile).toContainText('11');
  await expect(tile).toContainText('on queue in a published day');
  await expect(page.getByText('Half hours in Asia/Kolkata')).toBeVisible();
  await expect.poll(() => coverages.length).toBeGreaterThan(0);
  expect(coverages[0].postDataJSON().timezone).toBeTruthy();
});
