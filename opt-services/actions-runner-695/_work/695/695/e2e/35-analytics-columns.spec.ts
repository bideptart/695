import { expect, test, type Page } from '@playwright/test';
import { ME_UUID, mockApi, signedIn } from './support/api-mock';

/*
 * Analytics: columns that were empty because the screen read a field the
 * server does not send (owner, 17 Oct 2026: "in many tables most of the
 * columns are empty").
 *
 * Each journey answers with the shapes the 695 services really return
 * (read from their code, cited beside each answer) and checks the column now
 * shows the value:
 *
 *   - queue list rows carry Mongo `_id`, no `uuid` (campaign-api
 *     QueueRepository.list $project): the queue page, its agents, the
 *     callbacks' queue names and the Definitions links all keyed on `uuid`;
 *   - the call list rewrites an unanswered inbound call's direction to
 *     'Missed' (tenant-api CallListRepository getCallListNew): repeat callers
 *     and "missed calls to return" dropped every plain missed call;
 *   - the agent report sends talk time as whole minutes AND as seconds
 *     (`*_raw`): the "(mm:ss)" columns showed minutes, a missing last name
 *     printed "null", and the search went in `filter` while the gateway reads
 *     `filters`;
 *   - one SMS log row is one message with its thread joined: Date/Time showed
 *     the thread's last time on every message, and the list kept to dates
 *     only through filter [{ key: 'date' }];
 *   - the Received list sits one level deeper, so the gateway never adds
 *     to_display_name: names now come from the people directory;
 *   - IVR entries matched flows by name, which ingest cuts to 25 characters;
 *   - the AI scorecard printed evaluated_at raw and a null confidence as 0%.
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

test.use({ viewport: { width: 1366, height: 768 } });

type Json = Record<string, unknown>;
const ok = (result: unknown) => ({ status: true, message: 'Success', data: { result } });

/** Answer one endpoint (registered after mockApi, so it wins) and keep what was posted. */
const answer = async (page: Page, suffix: string, body: unknown) => {
  const hits = { n: 0, bodies: [] as Json[] };
  await page.route(`**${suffix}`, async (route) => {
    hits.n += 1;
    try {
      hits.bodies.push((route.request().postDataJSON() || {}) as Json);
    } catch {
      hits.bodies.push({});
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  return hits;
};

const open = async (page: Page) => {
  await mockApi(page, { planFeatures: PLAN, socket: {} });
  await signedIn(page);
};

const now = new Date();
const stamp = (minutesAgo: number) => {
  const d = new Date(now.getTime() - minutesAgo * 60_000);
  /* call_history DATETIME, as the call list returns it */
  return d.toISOString().slice(0, 19).replace('T', ' ');
};

/* The queue list as campaign-api returns it: _id, name, members, settings - no uuid. */
const QUEUE_ID = '6ab76e31ee1418f8a9f21285';
const QUEUE_LIST = ok({
  rows: [
    {
      _id: QUEUE_ID,
      name: 'Support line',
      extension: '8001',
      members: [
        { name: 'Ada Lovelace', extension: '1001', user_uuid: ME_UUID },
        { first_name: 'Grace', last_name: 'Hopper', extension: '1002' },
      ],
      settings: { after_call: { service_level: { enabled: true, percent: 80, seconds: 20 } } },
      created_at: '2026-10-01T09:00:00.000Z',
    },
  ],
  total: 1,
  page: 1,
  limit: 200,
  totalPages: 1,
});

/* Call-list rows (tenant-api getCallListNew): direction is 'Missed' for an
   inbound call nobody answered; queue calls carry forward_value = queue _id. */
const callRow = (i: number, over: Json) => ({
  id: i,
  xml_cdr_uuid: `cdr-${i}`,
  sipcall_id: `sip-${i}`,
  start_stamp: stamp(200 - i * 5),
  end_stamp: stamp(198 - i * 5),
  duration: 120,
  billsec: '00:01:40',
  billsectotal: 100,
  is_voicemail: 0,
  is_missed: 0,
  status: 'SUCCESS',
  hangup_cause: 'NORMAL_CLEARING',
  extension: '1001',
  caller_id_number: '12125550142',
  display_caller_number: '12125550142',
  destination_number: '13155550100',
  via_did: '13155550100',
  contact_name: 'Priya Sharma',
  charge: 0,
  chargeTotal: 0,
  ...over,
});

test('Queue page: named and its agents counted although the list sends _id and no uuid', async ({ page }) => {
  await open(page);
  await answer(page, '/api/call-queue/list', QUEUE_LIST);
  await answer(page, '/api/tenant/report/call-list', ok({
    rows: [
      callRow(1, { direction: 'Inbound', forward_type: 'QUEUE', forward_value: QUEUE_ID, forward_name: 'Support line', waitsec: 12 }),
      callRow(2, { direction: 'Inbound', forward_type: 'QUEUE', forward_value: QUEUE_ID, forward_name: 'Support line', waitsec: 30 }),
      callRow(3, { direction: 'Inbound', forward_type: 'QUEUE', forward_value: QUEUE_ID, forward_name: 'Support line', extension: '1002', waitsec: 8 }),
    ],
    totalItems: 3,
    call_stats: { total_calls: 3, inbound_calls: 3, outbound_calls: 0, missed_calls: 0, voicemail: 0 },
  }));
  await page.goto(`/analytics/contact-centre/queues/${QUEUE_ID}`);

  /* The title is the queue's name, not the "Queue" placeholder. */
  await expect(page.locator('h1').first()).toHaveText(/^Support line/);
  /* Its agents, with the calls each one handled from the call log. */
  const ada = page.locator('tr', { hasText: 'Ada Lovelace' });
  await expect(ada).toBeVisible();
  await expect(ada.locator('td').nth(3)).toHaveText('2');
  /* A member saved with first/last name only is named, not "Unknown". */
  const grace = page.locator('tr', { hasText: 'Grace Hopper' });
  await expect(grace).toBeVisible();
  await expect(grace.locator('td').nth(3)).toHaveText('1');
});

test('Callbacks and Definitions: the queue is found by its _id', async ({ page }) => {
  await open(page);
  await answer(page, '/api/call-queue/list', QUEUE_LIST);
  const nowS = Math.floor(now.getTime() / 1000);
  await answer(page, '/api/call-queue/callbacks/list', ok({
    rows: [
      {
        id: 'cb-1',
        queue_uuid: QUEUE_ID,
        caller_name: 'Liam Smith',
        number: '+12125550177',
        requested_at: nowS - 600,
        first_seen: nowS - 600,
        holding_for: 600,
        attempts: 1,
        max_attempts: 3,
        status: 'pending',
        expires_at: nowS + 3000,
      },
    ],
  }));
  await page.goto('/analytics/contact-centre/callbacks');
  const row = page.locator('tr', { hasText: 'Liam Smith' });
  await expect(row).toBeVisible();
  await expect(row.locator('td').first()).toHaveText('Support line');

  await page.goto('/analytics/settings/definitions');
  /* Targets & settings lists each queue's goal and links to that queue's own
     settings (the Routing tab holds the service-level card), keyed by its _id. */
  const link = page.locator('tr', { hasText: 'Support line' }).getByRole('link', { name: 'Edit in queue settings' });
  await expect(link).toHaveAttribute('href', `/admin-settings/phone/queues/${QUEUE_ID}/routing`);
  await expect(page.locator('tr', { hasText: 'Support line' })).toContainText('80% within 20 s');
});

test('Repeat callers: a plain missed call (direction "Missed") counts as an incoming, abandoned call', async ({ page }) => {
  await open(page);
  await answer(page, '/api/tenant/report/call-list', ok({
    rows: [
      callRow(1, { direction: 'Inbound', forward_type: 'EXTENSION', forward_value: '1001', forward_name: 'Ada Lovelace' }),
      callRow(2, { direction: 'Missed', billsec: '00:00:00', billsectotal: 0, forward_type: 'EXTENSION', forward_value: '1001', forward_name: 'Ada Lovelace', status: 'NO_ANSWER' }),
      callRow(3, { direction: 'Missed', billsec: '00:00:00', billsectotal: 0, forward_type: 'EXTENSION', forward_value: '1001', forward_name: 'Ada Lovelace', status: 'CANCEL' }),
    ],
    totalItems: 3,
    call_stats: { total_calls: 3, inbound_calls: 1, outbound_calls: 0, missed_calls: 2, voicemail: 0 },
  }));
  await page.goto('/analytics/phone/calls?tab=repeat');
  const row = page.locator('tr', { hasText: '12125550142' });
  await expect(row).toBeVisible();
  const cells = row.locator('td');
  await expect(cells.nth(1)).toHaveText('Priya Sharma');
  await expect(cells.nth(2)).toHaveText('3'); // calls
  await expect(cells.nth(3)).toHaveText('1'); // answered
  await expect(cells.nth(4)).toHaveText('2'); // abandoned
});

test('Agent performance › Calls: names without "null", talk time as mm:ss from seconds, search done here (tenant-api refuses `filters`)', async ({ page }) => {
  await open(page);
  const hits = await answer(page, '/api/tenant/report/agents', ok({
    rows: [
      {
        uuid: 'agent-1',
        first_name: 'Kiran',
        last_name: null,
        extension: '5901',
        stats: {
          extension: '5901',
          total_calls: 9,
          outgoing_calls: 4,
          answered_calls: 7,
          time_on_calls_raw: 125,
          time_on_calls_minutes: 2,
          time_on_calls_seconds: 5,
          incoming_calls: 5,
          incoming_answered_calls: 3,
          time_on_incoming_calls_raw: 61,
          time_on_incoming_calls_minutes: 1,
        },
      },
    ],
    totalItems: 1,
    totalPages: 1,
  }));
  await page.goto('/analytics/contact-centre/agents');
  const row = page.locator('tr', { hasText: 'Kiran' }).last();
  await expect(row).toBeVisible();
  await expect(row.locator('td').first()).toHaveText('Kiran');
  await expect(row).not.toContainText('null');
  await expect(row.locator('td').nth(4)).toHaveText('02:05');
  await expect(row.locator('td').nth(7)).toHaveText('01:01');

  await page.getByRole('textbox', { name: 'Search', exact: true }).fill('Kir');
  /* The search asks one page of up to 200 people and narrows it here. */
  await expect.poll(() => hits.bodies.some((b) => b.limit === 200), { timeout: 8000 }).toBe(true);
  await expect(page.locator('tr', { hasText: 'Kiran' }).last()).toBeVisible();
  await page.getByRole('textbox', { name: 'Search', exact: true }).fill('Zed');
  await expect(page.locator('tr', { hasText: 'Kiran' })).toHaveCount(0, { timeout: 8000 });
  /* report/agents' schema (tenant-api schemas/Calls.js) refuses any `filters` key with 422. */
  expect(hits.bodies.every((b) => !('filters' in b))).toBe(true);
});

test('SMS log: each message shows its own time, and the list is asked for the chosen dates', async ({ page }) => {
  await open(page);
  /* sms-api smsLogs: one did_message_lists document per row, its thread as messages[]. */
  const sent = new Date(now.getTime() - 3 * 3600_000);
  sent.setMinutes(7, 0, 0);
  const threadLast = new Date(now.getTime() - 3600_000);
  threadLast.setMinutes(42, 0, 0);
  const hits = await answer(page, '/api/v1/sms/logs', ok({
    rows: [
      {
        _id: 'm-1',
        message: 'Your order has shipped.',
        direction: 'Outbound',
        fromName: 'Ada Lovelace',
        toName: 'Noah King',
        dlrStatus: 'Delivered',
        messageMimeType: 'sms',
        messageCost: '0.0079',
        createdAt: sent.toISOString(),
        messages: [{ from: '+13155550100', to: '+12125550133', metaData: { direction: 'Inbound', timestamp: threadLast.toISOString() } }],
      },
    ],
    total: 1,
    totalPages: 1,
  }));
  await page.goto('/analytics/phone/sms');
  const row = page.locator('tr', { hasText: 'Your order' }).or(page.locator('tr', { hasText: 'Ada Lovelace' })).first();
  await expect(row).toBeVisible();
  const hh = String(((sent.getHours() + 11) % 12) + 1).padStart(2, '0');
  await expect(row.locator('td').first()).toContainText(`${hh}:07`);
  await expect(row.locator('td').first()).not.toContainText(':42');
  await expect.poll(() => hits.bodies.some((b) => (b.filter as any[] | undefined)?.some?.((f) => f?.key === 'date' && f?.value?.from)), { timeout: 8000 }).toBe(true);
});

test('Call history › Received: the person answering is named from the directory', async ({ page }) => {
  await open(page);
  /* inbound-calls nests its rows one level deeper (result.data.data), so the gateway adds no display names. */
  await answer(page, '/api/tenant/report/inbound-calls', ok({
    data: {
      data: [
        {
          id: 1,
          sipcall_id: 'sip-in-1',
          xml_cdr_uuid: 'cdr-in-1',
          start_stamp: stamp(30),
          direction: 'Inbound',
          caller_id_number: '12125550188',
          destination_number: '1002',
          via_did: '13155550100',
          forward_type: null,
          billsec: '00:02:00',
          status: 'SUCCESS',
          extension: '1002',
        },
      ],
      totalItems: 1,
      totalPages: 1,
      call_stats: { total_calls: 1, inbound_calls: 1 },
    },
  }));
  await page.goto('/analytics/phone/history?tab=in');
  const row = page.locator('tr', { hasText: '(1002)' }).first();
  await expect(row).toBeVisible();
  await expect(row).toContainText('Grace Hopper');
});

test('IVR flows: entries found by the flow uuid even when the stored name was cut short', async ({ page }) => {
  await open(page);
  await answer(page, '/api/tenant/ivr/list', ok({
    rows: [{ uuid: 'ivr-1', name: 'After-hours menu for weekend callers', extension: '7001', site: JSON.stringify({ label: 'Head office', value: 'site-1' }) }],
    totalItems: 1,
  }));
  await answer(page, '/api/tenant/report/call-list', ok({
    rows: [
      /* cdr-ingest cuts forward_name to 25 characters */
      callRow(1, { direction: 'Inbound', forward_type: 'IVR', forward_value: 'ivr-1', forward_name: 'After-hours menu for week' }),
      callRow(2, { direction: 'Inbound', forward_type: 'IVR', forward_value: 'ivr-1', forward_name: 'After-hours menu for week' }),
    ],
    totalItems: 2,
    call_stats: { total_calls: 2, inbound_calls: 2 },
  }));
  await page.goto('/analytics/contact-centre/flows');
  const row = page.locator('tr', { hasText: 'After-hours menu for weekend callers' }).last();
  await expect(row).toBeVisible();
  await expect(row.locator('td').last()).toHaveText('2');
});

test('AI scorecard: evaluated time is readable and an unknown confidence is not 0%', async ({ page }) => {
  await open(page);
  /* default-api AiQualityService.getQualityReport: occurred_at = evaluated_at (ISO), confidence may be null */
  await answer(page, '/api/ai/quality/report', ok({
    summary: { evaluated: 1, issue_resolved_pct: 100, policy_adherence_pct: 100, avg_predicted_csat: 3.6 },
    rows: [
      {
        call_uuid: 'call-q-1',
        occurred_at: '2026-10-16T09:41:00.000Z',
        agent_name: 'Ada Lovelace',
        agent_uuid: ME_UUID,
        sentiment: 'positive',
        predicted_csat: 3.6,
        confidence: null,
        issue_resolved: true,
        policy_adherence: true,
        factual_consistency: true,
        escalation_needed: false,
        tags: ['billing'],
      },
    ],
  }));
  await page.goto('/analytics/contact-centre/quality');
  const row = page.locator('tr', { hasText: 'call-q-1' });
  await expect(row).toBeVisible();
  await expect(row.locator('td').first()).not.toContainText('T09:41');
  await expect(row.locator('td').first()).toContainText('Oct');
  await expect(row).toContainText('Ada Lovelace');
  await expect(row.locator('td').last()).not.toHaveText('0%');
});
