import { expect, test, type Page, type Route } from '@playwright/test';
import { fits, ok, open, shot } from './support/people-world';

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
