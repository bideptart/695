import { expect, test } from '@playwright/test';
import { ME_UUID, OTHER_UUID } from './support/api-mock';

/*
 * Analytics › People (owner-approved prototype Layout B v8): the People list
 * and one person's report page, read only from the server's real routes:
 *
 *   POST /api/user/list                              the people in the viewer's scope
 *   GET  /api/tenant/department/role-based-list       groups
 *   socket user-presence-list / dash-live-calls-response   presence and calls now
 *   POST /api/call-queue/agent/duty/list              the queue duty list
 *   POST /api/call-queue/agent-day/summary|breaks|intervals   today and the range
 *   POST /api/call-queue/workforce/schedule/list|timeoff/list
 *   POST /api/tenant/report/calls/users               calls, missed, talk per person
 *   POST /api/tenant/report/calls/list                one person's calls (user_uuids)
 *   POST /api/call-queue/list, /api/tenant/report/call-queue/series
 *   POST /api/ai/quality/report, /api/v1/sms/logs, /api/video/report/meetings
 *   captain-api reports/copilot
 *
 * The answers have the shapes those services send, cut to the caller's reach
 * the way the server cuts them. Times are built around the moment the test
 * runs, in UTC.
 */

import { ALAN, DOT, EVERYONE, KATH, fits, menu, open, shot, tile } from './support/people-world';

test.use({ timezoneId: 'UTC', viewport: { width: 1366, height: 768 } });

test('admin: People lists everyone in scope with what they are doing now and today’s figures', async ({ page }) => {
  const { seen } = await open(page, 'ADMIN', '/analytics/people');
  await expect(menu(page).getByRole('link', { name: 'People', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'People', exact: true })).toBeVisible();
  const table = page.getByTestId('people-table');
  await expect(table.locator('tbody tr')).toHaveCount(5);

  const grace = table.locator(`tr[data-person="${OTHER_UUID}"]`);
  await expect(grace).toContainText('Grace Hopper');
  await expect(grace).toContainText('Sales · London · Ext 1002');
  await expect(grace).toContainText('On a call');
  await expect(grace).toContainText('With Priya Sharma');
  await expect(grace).toContainText('On schedule');
  await expect(grace.locator('td').nth(3)).toContainText('12');
  await expect(grace.locator('td').nth(3)).toContainText('1h 00m talk');
  await expect(grace.locator('td').nth(4)).toHaveText('1');
  /* Handle time = (on call 6000 s + wrap-up 600 s) ÷ 12 connected calls; occupancy = 6600 ÷ (6600 + 4000). */
  await expect(grace.locator('td').nth(5)).toHaveText('9:10');
  await expect(grace.locator('td').nth(6)).toHaveText('62%');
  await expect(grace.locator('td').nth(7)).toHaveText('92%');

  const alan = table.locator(`tr[data-person="${ALAN}"]`);
  await expect(alan).toContainText('Available');
  await expect(alan).toContainText(/Off ·/);

  await expect(tile(page, 'People').locator('.ab-kv')).toHaveText('5');
  await expect(tile(page, 'On a call').locator('.ab-kv')).toHaveText('1');
  await expect(tile(page, 'Out of adherence').locator('.ab-kv')).toHaveText('1');
  await expect(tile(page, 'Missed today').locator('.ab-kv')).toHaveText('3');
  expect(seen.users.length, 'calls by person was asked for today').toBeGreaterThan(0);

  /* Filters: a group chip and the search. */
  await page.getByRole('group', { name: 'Group' }).getByRole('button', { name: /^Sales/ }).click();
  await expect(table.locator('tbody tr')).toHaveCount(2);
  await page.getByRole('group', { name: 'Group' }).getByRole('button', { name: /^Everyone/ }).click();
  await page.getByRole('searchbox', { name: 'Find a person' }).fill('kath');
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await page.getByRole('searchbox', { name: 'Find a person' }).fill('');
  await fits(page, 'People');
  await shot(page, '01-people-admin');

  await grace.getByRole('link', { name: /Grace Hopper/ }).click();
  await expect(page).toHaveURL(new RegExp(`/analytics/people/${OTHER_UUID}$`));
  await expect(page.getByTestId('person-page')).toBeVisible();
});

test('admin: a person’s page renders every tab from real-shaped data, and Calls asks for that person only', async ({ page }) => {
  test.setTimeout(120_000);
  const { seen } = await open(page, 'ADMIN', `/analytics/people/${OTHER_UUID}`);
  const pp = page.getByTestId('person-page');
  await expect(pp.getByRole('heading', { name: 'Grace Hopper', level: 1 })).toBeVisible();
  const head = page.locator('.pp-head');
  await expect(head).toContainText('Ext 1002');
  await expect(head).toContainText('Group Sales');
  await expect(head).toContainText('Office London');
  await expect(head).toContainText('Queues Support');
  await expect(page.getByTestId('person-now')).toContainText('On a call');
  await expect(page.getByTestId('person-now').getByRole('button', { name: /Listen to Grace Hopper/ })).toBeVisible();
  /* Contact says which way of reaching them each action is (no bare "Message"). */
  await expect(page.getByRole('link', { name: 'Message' })).toHaveCount(0);
  await page.getByTestId('person-contact').click();
  await expect(page.getByTestId('contact-chat')).toHaveAttribute('href', `/messenger?chatId=${OTHER_UUID}&chatType=chat`);
  await page.keyboard.press('Escape');

  /* Today. */
  const strip = page.getByTestId('person-today-strip');
  await expect(strip).toContainText('Calls12');
  await expect(strip).toContainText('Adherence today92%');
  await expect(strip).toContainText('Occupancy62%');
  const events = page.getByTestId('person-events');
  await expect(events).toContainText('Answered a call from Priya Sharma (Support) · 4:00');
  await expect(events).toContainText('Called Lena Fox · 1:35');
  await expect(events).toContainText('Missed a call from +447700900999 (Support)');
  await expect(events).toContainText('On break · Lunch (allowance 30 min)');
  await expect(page.getByTestId('person-doing-now')).toContainText('In adherence');
  expect(seen.intervals.some((b) => (b.user_uuids || []).includes(OTHER_UUID)), 'half-hour duty intervals asked for this person').toBe(true);
  expect(seen.callsList.every((b) => JSON.stringify(b.user_uuids) === JSON.stringify([OTHER_UUID])), 'every call list request is for this person').toBe(true);
  await fits(page, 'person › Today');
  await shot(page, '02-person-today');

  const tabs = page.getByRole('tablist');
  /* Calls: the All calls table, asked with user_uuids. */
  const before = seen.callsList.length;
  await tabs.getByRole('tab', { name: 'Calls' }).click();
  await expect(page).toHaveURL(/tab=calls/);
  const table = page.getByTestId('calls-table');
  await expect(table.locator('tbody tr')).toHaveCount(3);
  await expect.poll(() => seen.callsList.slice(before).some((b) => b.direction === 'all' && b.limit === 25 && JSON.stringify(b.user_uuids) === JSON.stringify([OTHER_UUID]))).toBe(true);
  await expect(tile(page, 'Answered').locator('.ab-kv')).toHaveText('10');
  await expect(tile(page, 'Missed').locator('.ab-kv')).toHaveText('1');
  await fits(page, 'person › Calls');
  await shot(page, '03-person-calls');

  await tabs.getByRole('tab', { name: 'Performance' }).click();
  const cmp = page.getByTestId('person-compare');
  await expect(cmp.locator('tr', { hasText: 'Calls answered' })).toContainText('10');
  await expect(cmp.locator('tr', { hasText: 'Average handle time' })).toContainText('9:10');
  await fits(page, 'person › Performance');
  await shot(page, '04-person-performance');

  await tabs.getByRole('tab', { name: 'Queues' }).click();
  const q = page.getByTestId('person-queues');
  await expect(q.locator('tbody tr', { hasText: 'Support' })).toContainText('25%');
  await expect(tile(page, 'Queue calls answered').locator('.ab-kv')).toHaveText('1');
  await fits(page, 'person › Queues');

  await tabs.getByRole('tab', { name: 'Workforce' }).click();
  await expect(page.getByTestId('person-timeoff')).toContainText('Vacation');
  await expect(page.getByTestId('person-timeoff')).toContainText('Approved');
  await fits(page, 'person › Workforce');
  await shot(page, '05-person-workforce');

  await tabs.getByRole('tab', { name: 'Quality' }).click();
  const card = page.getByTestId('person-scorecard');
  await expect(card.locator('tbody tr')).toHaveCount(1);
  await expect(card).toContainText('Priya Sharma');
  await expect(card).not.toContainText('Someone Else');
  await expect(tile(page, 'Average MOS').locator('.ab-kv')).toHaveText('3.75');
  await fits(page, 'person › Quality');
  await shot(page, '06-person-quality');

  await tabs.getByRole('tab', { name: 'Messages' }).click();
  await expect(tile(page, 'SMS sent').locator('.ab-kv')).toHaveText('2');
  await expect(tile(page, 'SMS failed').locator('.ab-kv')).toHaveText('1');
  await expect(page.getByTestId('person-sms').locator('tbody tr')).toHaveCount(2);
  await expect(page.getByText('Needs backend work').first()).toBeVisible();
  await fits(page, 'person › Messages');

  await tabs.getByRole('tab', { name: 'Captain' }).click();
  await expect(tile(page, 'Copilot requests').locator('.ab-kv')).toHaveText('7');
  await expect(tile(page, 'Rewrites').locator('.ab-kv')).toHaveText('2');
  await fits(page, 'person › Captain');

  await tabs.getByRole('tab', { name: 'Meetings' }).click();
  await expect(tile(page, 'Hosted').locator('.ab-kv')).toHaveText('3');
  await fits(page, 'person › Meetings');
});

test('location admin: only their people are listed, and anyone else is outside their scope', async ({ page }) => {
  const scoped = EVERYONE.filter((p) => [ME_UUID, OTHER_UUID, DOT].includes(p.uuid));
  const { seen } = await open(page, 'MANAGER', '/analytics/people', { roster: scoped });
  await expect(page.getByTestId('people-table').locator('tbody tr')).toHaveCount(3);
  await expect(page.getByTestId('people-table')).not.toContainText('Katherine Johnson');
  await expect(tile(page, 'Missed today').locator('.ab-kv')).toHaveText('1');

  await page.goto(`/analytics/people/${KATH}`);
  await expect(page.getByTestId('person-out-of-scope')).toBeVisible();
  await expect(page.getByTestId('person-out-of-scope')).toContainText('This person is outside your scope');
  expect(seen.callsList.some((b) => (b.user_uuids || []).includes(KATH)), 'nothing is asked about a person out of scope').toBe(false);
  await shot(page, '07-person-out-of-scope');

  await page.goto(`/analytics/people/${OTHER_UUID}`);
  await expect(page.getByTestId('person-page')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Grace Hopper', level: 1 })).toBeVisible();
});

test('agent: the menu says My reports and opens only their own page', async ({ page }) => {
  await open(page, 'AGENT', '/analytics/people');
  await expect(menu(page).getByRole('link', { name: 'My reports' })).toBeVisible();
  await expect(menu(page).getByRole('link', { name: 'People', exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'My reports', level: 1 })).toBeVisible();
  await expect(page.getByTestId('person-page')).toHaveAttribute('data-person', ME_UUID);
  await expect(page.getByTestId('person-contact')).toHaveCount(0);
  await expect(page.getByRole('link', { name: /Back to People/ })).toHaveCount(0);
  await fits(page, 'My reports');
  await shot(page, '08-agent-my-reports');

  await page.goto(`/analytics/people/${OTHER_UUID}`);
  await expect(page.getByTestId('person-out-of-scope')).toBeVisible();
});

test('names on Calls & presence and on Contact centre › Agent performance open the person’s page', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/phone/live');
  const row = page.getByTestId('presence-table').first().locator('tr[data-person="1002"]');
  await row.getByRole('link', { name: /Grace Hopper/ }).click();
  await expect(page).toHaveURL(new RegExp(`/analytics/people/${OTHER_UUID}$`));
  await expect(page.getByRole('heading', { name: 'Grace Hopper', level: 1 })).toBeVisible();

  await page.goto('/analytics/contact-centre/agents-live');
  const link = page.getByRole('link', { name: 'Grace Hopper', exact: true }).first();
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href', `/analytics/people/${OTHER_UUID}`);
  await link.click();
  await expect(page).toHaveURL(new RegExp(`/analytics/people/${OTHER_UUID}$`));
});

test('dark mode: People and a person’s page draw on the dark tokens and fit at 1366×768', async ({ page }) => {
  await open(page, 'ADMIN', '/analytics/people', { theme: 'dark' });
  await expect(page.getByTestId('people-table').locator('tbody tr')).toHaveCount(5);
  const bg = await page.evaluate(() => getComputedStyle(document.querySelector('.pp-tbl')!.closest('.ab-panel')!).backgroundColor);
  const [r, g, b] = (bg.match(/\d+/g) || ['255', '255', '255']).map(Number);
  expect(r + g + b, `the panel is dark (${bg})`).toBeLessThan(200);
  await fits(page, 'People (dark)');
  await shot(page, '09-people-dark');
  await page.goto(`/analytics/people/${OTHER_UUID}`);
  await expect(page.getByTestId('person-today-strip')).toContainText('Calls12');
  const head = await page.evaluate(() => getComputedStyle(document.querySelector('.pp-head')!).backgroundColor);
  const [hr, hg, hb] = (head.match(/\d+/g) || ['255', '255', '255']).map(Number);
  expect(hr + hg + hb, `the person card is dark (${head})`).toBeLessThan(200);
  await fits(page, 'person (dark)');
  await shot(page, '10-person-dark');
});
