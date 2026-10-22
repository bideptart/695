import { expect, test, type Page } from '@playwright/test';
import { ME_UUID, mockApi, signedIn } from './support/api-mock';

/*
 * Analytics › Calls & numbers › All calls, round 2.
 *
 * - With the server's "calls-list" capability the table reads the exact list
 *   (POST /api/tenant/report/calls/list, server/analytics-kits/CONTRACT-calls-list.md):
 *   one paged list with internal calls, server search, an Internal chip, sort
 *   by time either way or by talk time, and a total equal to the Calls tile.
 * - Without it, today's call list plus the internal list (now scoped by role on
 *   the server) for every role that opens the page.
 * - A details panel per call, from a row or from ?call=<sipcall_id>, built from
 *   the route Call history expands a row with (report/history/:uuid), the same
 *   recording player and the stored AI recap.
 * The mocked answers follow tenant-api's shapes (CallListRepository.callHistoryById,
 * ReportController envelope).
 */

const PLAN = {
  reports: { IS_SHOW: true, action: { view: true, sms: true, call_recording_listen: true } },
  monitoring: { IS_SHOW: true, action: { view: true, listen: true } },
  phone_system_action: { IS_SHOW: true, access: { QUEUE: true, DEPARTMENT: true, IVR: true }, action: { view: true } },
  campaign: { IS_SHOW: true, action: { view: true } },
  ai: { IS_SHOW: true, action: { view: true } },
  video: { IS_SHOW: true, action: { view: true } },
  omni_channel: { IS_SHOW: true, action: { view: true } },
  advance_call_management: { IS_SHOW: true, access: { TRANSCRIPTION: true } },
};
type Role = 'ADMIN' | 'SUB-ADMIN' | 'MANAGER';
const asRole = (role: Role) =>
  role === 'ADMIN'
    ? {}
    : {
        user_info: {
          uuid: ME_UUID,
          extension: '1001',
          first_name: 'Ada',
          last_name: 'Lovelace',
          email: 'ada@example.invalid',
          role,
          role_data: { name: role, permission: { plan_features: PLAN } },
        },
      };

const envelope = (result: unknown) => ({
  status: 200,
  contentType: 'application/json',
  body: JSON.stringify({ success: true, data: { message: 'Success.', result } }),
});
const today = new Date().toISOString().slice(0, 10);
/* Call 0 is the newest, one minute apart. */
const at = (i: number) => new Date(Date.parse(`${today}T12:00:00.000Z`) - i * 60_000).toISOString();

/* The exact list's calls: 139 in all, two of them internal. */
const TOTAL = 139;
const INTERNAL = new Set([5, 77]);
const exactRow = (i: number) => {
  const kind = i % 4;
  const base = {
    id: `row-${i}`,
    sipcall_id: `call-${i}`,
    start: at(i),
    end: at(i),
    did: '+13159616248',
    agent: { extension: '1001', name: 'Ada Lovelace' },
    talk_seconds: 30 + ((i * 37) % 400),
    wait_seconds: 4,
    mos: 4.3,
    charge: 0.02,
    has_recording: kind === 0,
    legs: 3,
  };
  if (INTERNAL.has(i))
    return { ...base, direction: 'internal', outcome: 'answered', did: null, from: { number: '1001', name: 'Ada Lovelace', extension: '1001' }, to: { number: '1002', name: 'Grace Hopper', extension: '1002' }, route: { type: 'EXTENSION', id: null, name: null }, wait_seconds: null, charge: 0 };
  if (kind === 0)
    return { ...base, direction: 'in', outcome: 'answered', from: { number: `+1415555${1000 + i}`, name: `Caller ${i}`, extension: null }, to: { number: null, name: 'Support', extension: null }, route: { type: 'QUEUE', id: 'q1', name: 'Support' } };
  if (kind === 1)
    return { ...base, direction: 'out', outcome: 'answered', mos: 3.2, wait_seconds: null, from: { number: '1001', name: 'Ada Lovelace', extension: '1001' }, to: { number: `+1212555${2000 + i}`, name: `Customer ${i}`, extension: null }, route: null };
  if (kind === 2)
    return { ...base, direction: 'in', outcome: 'missed', talk_seconds: 0, mos: null, charge: 0, agent: { extension: null, name: null }, wait_seconds: null, from: { number: `+1415555${1000 + i}`, name: null, extension: null }, to: { number: null, name: 'Main menu', extension: null }, route: { type: 'IVR', id: 'ivr1', name: 'Main menu' } };
  return { ...base, direction: 'in', outcome: 'voicemail', talk_seconds: 0, mos: 3.8, from: { number: `+1415555${1000 + i}`, name: null, extension: null }, to: { number: '1001', name: 'Ada Lovelace', extension: '1001' }, route: null };
};
const ALL = Array.from({ length: TOTAL }, (_, i) => exactRow(i));
const TOTALS = {
  calls: TOTAL,
  in: ALL.filter((r) => r.direction === 'in').length,
  out: ALL.filter((r) => r.direction === 'out').length,
  internal: ALL.filter((r) => r.direction === 'internal').length,
};
const SUMMARY = {
  range: { from: today, to: today, tz: 'UTC', interval: 'hour' },
  scope: { level: 'company', role: 'ADMIN' },
  totals: { ...TOTALS, answered: 100, missed: 30, abandoned: 0, flowed_out: 0, voicemail: 34, blocked: 0, talk_seconds: 5000, charge: 1.5 },
  buckets: [{ start: `${today} 09:00`, in: TOTALS.in, out: TOTALS.out, internal: TOTALS.internal, missed: 30 }],
  heat: [{ dow: 1, hour: 9, count: TOTAL }],
  outcomes: [{ key: 'answered', status: 'Answered', count: 100 }],
};

const listFor = (body: any) => {
  const dir = body.direction || 'all';
  const s = String(body.search || '').toLowerCase();
  let rows = ALL.filter((r) =>
    dir === 'all'
      ? true
      : dir === 'missed'
        ? r.outcome === 'missed' || r.outcome === 'abandoned'
        : dir === 'voicemail'
          ? r.outcome === 'voicemail'
          : r.direction === dir,
  );
  if (s)
    rows = rows.filter((r) =>
      [r.from.number, r.from.name, r.from.extension, r.to.number, r.to.name, r.to.extension, r.did].some((v) => String(v ?? '').toLowerCase().includes(s)),
    );
  const t = (r: any) => new Date(r.start).getTime();
  rows = [...rows].sort((a, b) => (body.sort === 'time_asc' ? t(a) - t(b) : body.sort === 'talk_desc' ? b.talk_seconds - a.talk_seconds : t(b) - t(a)));
  return {
    range: SUMMARY.range,
    scope: SUMMARY.scope,
    page: body.page,
    limit: body.limit,
    total: rows.length,
    totals: TOTALS,
    rows: rows.slice((body.page - 1) * body.limit, body.page * body.limit),
  };
};

/* Today's lists, as tenant-api writes them (getCallListNew / getLocalCallList). */
const listRow = (i: number) => ({
  id: i,
  sipcall_id: `call-${i}`,
  xml_cdr_uuid: `cdr-${i}-c`,
  start_stamp: at(i),
  extension: '1001',
  is_voicemail: 0,
  billsec: '00:01:05',
  billsectotal: 65,
  charge: '0.0200',
  chargeTotal: '0.0200',
  mos: 4.3,
  waitsec: '4',
  direction: 'Inbound',
  caller_id_number: `+1415555${1000 + i}`,
  display_caller_number: `+1415555${1000 + i}`,
  contact_name: `Caller ${i}`,
  caller_destination: '+13159616248',
  via_did: '+13159616248',
  forward_type: 'QUEUE',
  forward_name: 'Support',
  is_missed: 0,
  recording_file: i === 0 ? 'call-0.mp3' : null,
  count: 4,
});
const LIST_TOTAL = 137;
const localRows = [0, 1].map((i) => ({
  id: 900 + i,
  sipcall_id: `local-${i}`,
  xml_cdr_uuid: `local-cdr-${i}`,
  direction: 'local',
  start_stamp: `${today}T10:3${i}:00.000Z`,
  caller_id_number: '1001',
  destination_number: '1002',
  extension: '1001',
  billsec: '00:00:30',
  billsectotal: 30,
  is_voicemail: 0,
  charge: '0',
  chargeTotal: '0',
}));

/* The legs of call-0 as report/history/:uuid answers them (newest first). */
const LEGS = [
  {
    xml_cdr_uuid: 'cdr-0-d', sipcall_id: 'call-0', direction: 'Missed', start_stamp: `${today}T12:00:40.000Z`, extension: '1002', caller_id_number: '+14155551000',
    display_caller_number: '+14155551000', caller_destination: '+13159616248', destination_number: '1002', via_did: '+13159616248', forward_type: 'EXTENSION', forward_value: '1002', forward_name: null,
    billsec: '00:00:00', duration: 15, status: 'NO_ANSWER', is_voicemail: 0, charge: '0', recording_file: null, transcript_file: null, mos: null, jitter_ms: null, packet_loss_pct: null,
  },
  {
    xml_cdr_uuid: 'cdr-0-c', sipcall_id: 'call-0', direction: 'Inbound', start_stamp: `${today}T12:00:30.000Z`, extension: '1001', caller_id_number: '+14155551000', contact_name: 'Caller 0',
    display_caller_number: '+14155551000', caller_destination: '+13159616248', destination_number: '1001', via_did: '+13159616248', forward_type: 'EXTENSION', forward_value: '1001', forward_name: null,
    billsec: '00:01:05', duration: 71, status: 'SUCCESS', is_voicemail: 0, charge: '0.0200', recording_file: 'call-0.mp3', transcript_file: null, mos: 4.3, jitter_ms: 3, packet_loss_pct: 0.1,
  },
  {
    xml_cdr_uuid: 'cdr-0-b', sipcall_id: 'call-0', direction: 'Inbound', start_stamp: `${today}T12:00:20.000Z`, extension: '', caller_id_number: '+14155551000', contact_name: 'Caller 0',
    display_caller_number: '+14155551000', caller_destination: '+13159616248', destination_number: '+13159616248', via_did: '+13159616248', forward_type: 'QUEUE', forward_value: 'q1', forward_name: 'Support',
    billsec: '00:01:30', duration: 90, status: 'SUCCESS', is_voicemail: 0, charge: '0', recording_file: null, transcript_file: null, mos: null,
  },
  {
    xml_cdr_uuid: 'cdr-0-a', sipcall_id: 'call-0', direction: 'Inbound', start_stamp: `${today}T12:00:00.000Z`, extension: '', caller_id_number: '+14155551000', contact_name: 'Caller 0', did_name: 'Main line',
    display_caller_number: '+14155551000', caller_destination: '+13159616248', destination_number: '+13159616248', via_did: '+13159616248', forward_type: 'IVR', forward_value: 'ivr1', forward_name: 'Main menu',
    billsec: '00:00:20', duration: 20, status: 'SUCCESS', is_voicemail: 0, charge: '0', recording_file: null, transcript_file: null, mos: null,
  },
];

const seen = { list: [] as any[], history: [] as string[], recapGenerate: 0, media: 0 };
const exactCalls = () => seen.list.filter((b) => b.direction !== undefined);

const open = async (page: Page, o: { exact?: boolean; role?: Role; path?: string; theme?: 'dark'; plan?: Record<string, unknown> } = {}) => {
  seen.list = [];
  seen.history = [];
  seen.recapGenerate = 0;
  seen.media = 0;
  await page.setViewportSize({ width: 1366, height: 768 });
  await mockApi(page, { planFeatures: o.plan || PLAN, myRecord: asRole(o.role || 'ADMIN') });
  await page.route(/\/api\/analytics\/capabilities/, (route) =>
    route.fulfill(envelope({ 'calls-summary': true, 'calls-repeat': true, 'calls-dids': true, ...(o.exact ? { 'calls-list': true } : {}) })),
  );
  await page.route(/\/api\/tenant\/report\/calls\/summary/, (route) => route.fulfill(envelope(SUMMARY)));
  await page.route(/\/api\/tenant\/report\/calls\/list/, (route) => {
    const body = route.request().postDataJSON() || {};
    seen.list.push(body);
    return route.fulfill(envelope(listFor(body)));
  });
  await page.route(/\/api\/tenant\/local-call-list/, (route) => {
    const body = route.request().postDataJSON() || {};
    return route.fulfill(envelope({ limit: body.limit, currentPage: body.page, totalItems: localRows.length, rows: localRows.slice((body.page - 1) * body.limit, body.page * body.limit) }));
  });
  await page.route(/\/api\/tenant\/report\/call-list/, (route) => {
    const body = route.request().postDataJSON() || {};
    const all = Array.from({ length: LIST_TOTAL }, (_, i) => listRow(i));
    return route.fulfill(envelope({ limit: body.limit, currentPage: body.page, totalItems: all.length, rows: all.slice((body.page - 1) * body.limit, body.page * body.limit), call_stats: { total_calls: all.length } }));
  });
  await page.route(/\/api\/tenant\/report\/history\/([^/?#]+)/, (route) => {
    const id = decodeURIComponent(route.request().url().match(/history\/([^/?#]+)/)?.[1] || '');
    seen.history.push(id);
    if (id === 'call-0') return route.fulfill(envelope({ success: true, message: 'Call history retrieved successfully.', data: LEGS }));
    if (id.startsWith('local-'))
      return route.fulfill(envelope({ success: true, message: 'ok', data: [{ ...localRows[Number(id.slice(6))], billsec: '00:00:30', duration: 34, status: 'SUCCESS' }] }));
    return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ success: false, data: { message: 'Failed. Call not found.' } }) });
  });
  await page.route(/\/api\/ai\/call\/recap\/get/, (route) =>
    route.fulfill(
      envelope({
        recap: {
          call_uuid: 'cdr-0-c',
          summary: 'The caller asked to move a delivery to Friday; the agent rebooked it.',
          action_items: ['Confirm Friday slot by e-mail'],
          purpose: 'Delivery change',
          outcome: 'Rebooked',
          keywords: ['delivery'],
          intent: 'reschedule',
          sentiment: { positive: 0.7, neutral: 0.3, negative: 0 },
          edited: false,
          generated_at: `${today}T09:10:00.000Z`,
        },
      }),
    ),
  );
  await page.route(/\/api\/ai\/call\/recap$/, (route) => {
    seen.recapGenerate += 1;
    return route.fulfill(envelope({}));
  });
  await page.route(/\/api\/media\//, (route) => {
    seen.media += 1;
    return route.fulfill({ status: 200, contentType: 'audio/mpeg', body: Buffer.from('ID3fake-audio') });
  });
  if (o.theme) await page.addInitScript((t) => { try { localStorage.setItem('mcm-theme', t); } catch { /* none */ } }, o.theme);
  await signedIn(page);
  await page.goto(o.path || '/analytics/phone/calls?tab=calls');
};

const table = (page: Page) => page.getByTestId('calls-table');
const chip = (page: Page, name: string) => page.getByRole('group', { name: 'Call type' }).getByRole('button', { name: new RegExp(`^${name}`) });
const drawer = (page: Page) => page.getByTestId('call-details');
const tileFigure = (page: Page, label: string) =>
  page.locator('.ab-kpi', { has: page.locator('.ab-kl', { hasText: new RegExp(`^${label}$`) }) }).locator('.ab-kv');
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png` });
};

/* ---------------------------------------------------------------- fallback */

test('fallback (no calls-list): today\'s lists, internal calls merged for a scoped role, no company-only note', async ({ page }) => {
  await open(page, { role: 'SUB-ADMIN' });
  await expect(table(page)).toHaveAttribute('data-source', 'today');
  await expect(page.getByTestId('calls-range')).toHaveText(`1–25 of ${LIST_TOTAL + localRows.length}`);
  await expect(chip(page, 'Internal')).toBeVisible();
  await expect(page.getByText('Internal calls are listed for company-wide roles')).toHaveCount(0);
  expect(seen.list).toHaveLength(0);
  await chip(page, 'Internal').click();
  await expect(page.getByTestId('calls-range')).toHaveText('1–2 of 2');
  await expect(table(page).locator('tbody tr').first()).toContainText('Internal');
});

test('fallback: a row opens its details from the legs route', async ({ page }) => {
  await open(page);
  await expect(table(page).locator('tbody tr')).toHaveCount(25);
  await table(page).locator('tbody tr').first().locator('td').nth(2).click();
  await expect(drawer(page)).toBeVisible();
  expect(seen.history).toContain('call-0');
  await expect(drawer(page).getByTestId('call-legs').locator('li')).toHaveCount(4);
  await expect(page).toHaveURL(/[?&]call=call-0/);
});

/* ---------------------------------------------------------------- exact list */

test('contract: one server-paged list, its total equals the Calls tile, no mismatch note', async ({ page }) => {
  await open(page, { exact: true });
  await expect(table(page)).toHaveAttribute('data-source', 'exact');
  await expect(page.getByTestId('calls-range')).toHaveText(`1–25 of ${TOTAL}`);
  await expect(tileFigure(page, 'Calls')).toHaveText(String(TOTAL));
  await expect(page.getByText(/the Calls tile counts/)).toHaveCount(0);
  expect(exactCalls()[0]).toMatchObject({ from: today, to: today, page: 1, limit: 25, sort: 'time_desc', direction: 'all' });
  await expect(chip(page, 'Internal')).toContainText(String(TOTALS.internal));
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByTestId('calls-range')).toHaveText(`26–50 of ${TOTAL}`);
  expect(exactCalls().at(-1)).toMatchObject({ page: 2, limit: 25 });
  await page.getByRole('button', { name: 'Last page' }).click();
  await expect(page.getByTestId('calls-range')).toHaveText(`126–${TOTAL} of ${TOTAL}`);
  /* Never the two-list calls in this mode. */
  await shot(page, 'calls-table-exact-light');
});

test('contract: Internal chip, search across all calls and sort go to the server', async ({ page }) => {
  await open(page, { exact: true });
  await expect(page.getByTestId('calls-range')).toHaveText(`1–25 of ${TOTAL}`);
  await chip(page, 'Internal').click();
  await expect(page.getByTestId('calls-range')).toHaveText('1–2 of 2');
  expect(exactCalls().at(-1).direction).toBe('internal');
  await expect(table(page).locator('tbody tr').first()).toContainText('Grace Hopper');
  /* Search is open on Internal too, and covers every call. */
  await page.getByLabel('Search calls by number or name').fill('grace');
  await expect.poll(() => exactCalls().at(-1).search).toBe('grace');
  await expect(page.getByTestId('calls-range')).toHaveText('1–2 of 2');
  await chip(page, 'All').click();
  await expect.poll(() => exactCalls().at(-1).direction).toBe('all');
  await expect(page.getByTestId('calls-range')).toHaveText('1–2 of 2');
  await expect(page.getByText('Search covers calls to and from outside numbers, not internal calls')).toHaveCount(0);
  await page.getByLabel('Search calls by number or name').fill('');
  await expect(page.getByTestId('calls-range')).toHaveText(`1–25 of ${TOTAL}`);
  /* Time ascending, then talk time longest first. */
  await table(page).locator('thead th').first().getByRole('button').click();
  await expect.poll(() => exactCalls().at(-1).sort).toBe('time_asc');
  await expect(table(page).locator('thead th').first()).toHaveAttribute('aria-sort', 'ascending');
  await table(page).locator('thead').getByRole('button', { name: /^Duration/ }).click();
  await expect.poll(() => exactCalls().at(-1).sort).toBe('talk_desc');
  const longest = Math.max(...ALL.map((r) => r.talk_seconds));
  await expect(table(page).locator('tbody tr').first().locator('td').nth(7)).toHaveText(`${Math.floor(longest / 60)}:${String(longest % 60).padStart(2, '0')}`);
});

test('contract: internal calls are listed for a scoped role (the server limits them)', async ({ page }) => {
  await open(page, { exact: true, role: 'SUB-ADMIN' });
  await expect(page.getByTestId('calls-range')).toHaveText(`1–25 of ${TOTAL}`);
  await expect(table(page).getByText('Internal', { exact: true }).first()).toBeVisible();
  await expect(table(page).locator('thead th', { hasText: /^Cost/ })).toHaveCount(0);
  await chip(page, 'Internal').click();
  await expect(page.getByTestId('calls-range')).toHaveText('1–2 of 2');
});

/* ---------------------------------------------------------------- details */

test('details: opens from a row with legs, route, quality, recording and recap; Esc closes', async ({ page }) => {
  await open(page, { exact: true });
  const firstOpen = table(page).locator('tbody tr').first().getByRole('button', { name: /^Call details/ });
  await firstOpen.click();
  const d = drawer(page);
  await expect(d).toBeVisible();
  await expect(page).toHaveURL(/[?&]call=call-0/);
  await expect(d.getByRole('heading', { name: 'Incoming call' })).toBeVisible();
  await expect(d.getByTestId('call-legs').locator('li')).toHaveCount(4);
  await expect(d.getByTestId('call-legs')).toContainText('No answer');
  await expect(d.getByTestId('call-legs')).toContainText('0:06 before answer');
  const route = d.getByTestId('call-route');
  await expect(route).toContainText('+13159616248 (Main line)');
  await expect(route).toContainText('Main menu');
  await expect(route).toContainText('Support');
  await expect(route).toContainText('Answered by');
  await expect(d).toContainText('MOS, good against your targets');
  await expect(d.getByText('Cost')).toBeVisible();
  await expect(d.getByTestId('call-recap')).toContainText('move a delivery to Friday');
  expect(seen.recapGenerate).toBe(0);
  await d.getByRole('button', { name: 'Play recording' }).click();
  await expect(d.locator('.ab-cd-player')).toBeVisible();
  await expect.poll(() => seen.media).toBeGreaterThan(0);
  await shot(page, 'call-details-light');
  await page.keyboard.press('Escape');
  await expect(d).toHaveCount(0);
  await expect(page).not.toHaveURL(/[?&]call=/);
  await expect(firstOpen).toBeFocused();
});

test('details: opens from ?call= on a fresh load, and says so when the call is out of reach', async ({ page }) => {
  await open(page, { exact: true, path: '/analytics/phone/calls?tab=calls&call=call-0' });
  const d = drawer(page);
  await expect(d).toBeVisible();
  await expect(d.getByTestId('call-legs').locator('li')).toHaveCount(4);
  await expect(d.getByRole('button', { name: 'Close call details' })).toBeFocused();
  await expect(d.getByRole('link', { name: 'Open in Call history' })).toHaveAttribute('href', /\/analytics\/phone\/history\?tab=in/);
  await page.goto('/analytics/phone/calls?tab=calls&call=gone-1');
  await expect(d.getByText('This call is not available')).toBeVisible();
  await d.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(d).toHaveCount(0);
});

test('details: no play control without the listen permission (same rule as Call history)', async ({ page }) => {
  await open(page, { exact: true, plan: { ...PLAN, reports: { IS_SHOW: true, action: { view: true, sms: true, call_recording_listen: false } } }, path: '/analytics/phone/calls?tab=calls&call=call-0' });
  const d = drawer(page);
  await expect(d.getByTestId('call-legs').locator('li')).toHaveCount(4);
  await expect(d).toContainText('Your role does not include listening to call recordings.');
  await expect(d.getByRole('button', { name: /Play/ })).toHaveCount(0);
  expect(seen.media).toBe(0);
});

test('details: a call without a recording says so', async ({ page }) => {
  await open(page, { exact: true });
  await page.route(/\/api\/tenant\/report\/history\/call-1(?:[/?#]|$)/, (route) =>
    route.fulfill(envelope({ success: true, data: [{ ...LEGS[1], sipcall_id: 'call-1', xml_cdr_uuid: 'cdr-1', direction: 'Outbound', recording_file: null }] })),
  );
  await table(page).locator('tbody tr').nth(1).getByRole('button', { name: /^Call details/ }).click();
  await expect(drawer(page)).toContainText('This call was not recorded.');
  await expect(drawer(page).getByRole('button', { name: /Play/ })).toHaveCount(0);
});

test('details: fits a 1366x768 laptop and a short 1365x615 window, light and dark', async ({ page }) => {
  await open(page, { exact: true, path: '/analytics/phone/calls?tab=calls&call=call-0' });
  const d = drawer(page);
  await expect(d.getByTestId('call-legs').locator('li')).toHaveCount(4);
  for (const size of [
    { width: 1366, height: 768 },
    { width: 1365, height: 615 },
  ]) {
    await page.setViewportSize(size);
    for (const target of [d.getByRole('button', { name: 'Close call details' }), d.getByRole('link', { name: 'Open in Call history' }), d.getByRole('button', { name: 'Close', exact: true })]) {
      const box = await target.boundingBox();
      expect(box, 'the control is drawn').toBeTruthy();
      expect(box!.y).toBeGreaterThanOrEqual(0);
      expect(box!.y + box!.height).toBeLessThanOrEqual(size.height);
      expect(box!.x + box!.width).toBeLessThanOrEqual(size.width);
    }
    const panel = await d.boundingBox();
    expect(panel!.width).toBeLessThanOrEqual(481);
    const sideways = await d.evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(sideways).toBeLessThanOrEqual(1);
  }
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.evaluate(() => document.documentElement.classList.add('dark'));
  const bg = await d.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(bg, 'the panel is not drawn white in dark').not.toBe('rgb(255, 255, 255)');
  await shot(page, 'call-details-dark');
  await d.locator('.ab-cd-b').evaluate((el) => el.scrollTo(0, 10_000));
  await shot(page, 'call-details-dark-bottom');
  await d.getByRole('button', { name: 'Close call details' }).click();
  await shot(page, 'calls-table-exact-dark');
});

test('contract: From and To show the extension and the phone number under the name, and Number the company number', async ({ page }) => {
  await open(page, { exact: true });
  await expect(page.getByTestId('calls-range')).toHaveText(`1–25 of ${TOTAL}`);
  /* Outgoing: the caller is a person on extension 1001 who called out on the company number. */
  const out = table(page).locator('tbody tr', { hasText: 'Customer 1' }).first();
  const from = out.locator('td').nth(2);
  await expect(from).toContainText('Ada Lovelace');
  await expect(from.locator('small')).toHaveText(/^Ext 1001 · \+?1?\s?\(?315/);
  await expect(out.locator('td').nth(4)).not.toHaveText('None');
  /* An extension is never shown as if it were a phone number. */
  await expect(from.locator('small')).not.toHaveText(/1001 · 1001/);
  /* Internal: both sides are people, each with their extension. */
  await chip(page, 'Internal').click();
  await expect(page.getByTestId('calls-range')).toHaveText('1–2 of 2');
  const internal = table(page).locator('tbody tr').first();
  await expect(internal.locator('td').nth(2).locator('small')).toHaveText('Ext 1001');
  await expect(internal.locator('td').nth(3)).toContainText('Grace Hopper');
  await expect(internal.locator('td').nth(3).locator('small')).toHaveText('Ext 1002');
});
