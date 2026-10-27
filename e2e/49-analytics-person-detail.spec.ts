import { expect, test, type Page, type Route } from '@playwright/test';
import { ME_UUID, OTHER_UUID } from './support/api-mock';
import { ALAN, fits, json, ok, open, shot, tile, type world } from './support/people-world';

/*
 * Analytics › People › one person, in detail (20 Oct 2026): the Contact menu,
 * the twelve tabs and every per-person report 695 can produce, with each
 * report from server/analytics-kits/CONTRACT-backend-gaps.md used only while
 * /api/analytics/capabilities (or captain-api's list) names its key:
 *
 *   calls-rings        Queues: rings offered / answered / not answered per queue
 *   coaching-notes     Quality & coaching: list, add, edit, delete
 *   sms-by-person      Messages: sent, delivered, failed, received, cost
 *   captain-copilot-person  Captain: Copilot by day for this person
 *   meetings-report    Meetings: the meetings they hosted (rows by host)
 *   monitor-sessions   Today / Quality: who monitored their calls
 *   ai-topics          Quality: what their calls were about
 *   report-schedules-person (+ -webhook)  header: Schedule by e-mail
 *
 * Off, each place keeps today's source and says what waits for the server;
 * on, the note goes and the report renders from the contract's shapes.
 */

test.use({ timezoneId: 'UTC', viewport: { width: 1366, height: 768 } });

const P = `/analytics/people/${OTHER_UUID}`;
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const body = (route: Route) => {
  try {
    return route.request().postDataJSON() || {};
  } catch {
    return {};
  }
};

const ALL_ON = {
  'calls-rings': true,
  'coaching-notes': true,
  'sms-by-person': true,
  'monitor-sessions': true,
  'ai-topics': true,
  'report-schedules-person': true,
  'report-schedules-webhook': true,
};

/** The sign-in sessions the presence service answers over the socket. */
const ACKS = () => ({
  'user-activity-list': {
    data: [
      {
        userId: OTHER_UUID,
        activity: [
          { activity: 'online', timestamp: ago(300), data: { device_type: 'desktop' } },
          { activity: 'offline', timestamp: ago(270), data: {} },
          { activity: 'online', timestamp: ago(240), data: { device_type: 'desktop' } },
        ],
      },
    ],
  },
});

type Sent = { path: string; body: any }[];

/** Routes every person-page test answers the same way, on or off. */
const everyday = async (page: Page, w: ReturnType<typeof world>, sent: Sent) => {
  /* Voicemail is the exact list asked for voicemail only. */
  await page.route(/\/api\/tenant\/report\/calls\/list/, (route) => {
    const b = body(route);
    if (b.direction !== 'voicemail') return route.fallback();
    sent.push({ path: 'calls-list-voicemail', body: b });
    const rows = (b.user_uuids || []).includes(OTHER_UUID)
      ? [
          {
            id: 'call-v', sipcall_id: 'call-v', start: w.iso(100), end: w.iso(99), direction: 'in', outcome: 'voicemail',
            from: { number: '+447700900555', name: 'Omar Haddad', extension: null }, to: { number: '+13155550100', name: 'Support line', extension: '1002' },
            did: '+13155550100', route: null, agent: { extension: '1002', name: 'Grace Hopper' }, talk_seconds: 0, wait_seconds: null, mos: null, charge: null, has_recording: true, legs: 1,
          },
        ]
      : [];
    return route.fulfill(ok({ page: b.page, limit: b.limit, total: rows.length, totals: { calls: rows.length }, rows }));
  });
  await page.route('**/api/call-queue/agent-day/preview', (route) => {
    sent.push({ path: 'agent-day-preview', body: body(route) });
    return route.fulfill(
      json({
        success: true,
        data: {
          rows: [
            { user_uuid: OTHER_UUID, date: w.today, campaign_id: 'cmp-1', campaign_name: 'Autumn renewals', connected_calls: 8, talk_seconds: 1200, wrapup_seconds: 240, leads_previewed: 3 },
            { user_uuid: OTHER_UUID, date: w.today, campaign_id: 'cmp-2', campaign_name: 'Win-back', connected_calls: 2, talk_seconds: 300, wrapup_seconds: 60, leads_previewed: 0 },
          ],
          truncated: false,
        },
      }),
    );
  });
  await page.route('**/api/tenant/coaching-team/list', (route) =>
    route.fulfill(
      ok({
        rows: [
          { uuid: 'team-1', name: 'Support coaching', coaches: [{ user_uuid: ME_UUID, extension: '1001', name: 'Ada Lovelace' }], trainees: [{ user_uuid: OTHER_UUID, extension: '1002', name: 'Grace Hopper' }] },
          { uuid: 'team-2', name: 'Sales coaching', coaches: [{ user_uuid: ME_UUID, extension: '1001', name: 'Ada Lovelace' }], trainees: [{ user_uuid: ALAN, extension: '1003', name: 'Alan Turing' }] },
        ],
        total: 2,
      }),
    ),
  );
  /* inbox-api: conversations assigned to Grace, counted with the filter's meta. */
  await page.route(/\/api\/conversations\/filter/, (route) => {
    const b = body(route);
    sent.push({ path: 'inbox-filter', body: b });
    const conds: any[] = b.payload || [];
    const status = conds.find((c) => c.attribute_key === 'status')?.values?.[0];
    const forGrace = conds.some((c) => c.attribute_key === 'assignee_id' && c.values?.[0] === OTHER_UUID);
    const count = !forGrace ? 0 : status === 'resolved' ? 3 : status === 'pending' ? 1 : 6;
    const data = forGrace && !status
      ? [
          { id: 11, uuid: 'cv-11', inbox_id: 1, contact_uuid: null, assignee_uuid: OTHER_UUID, status: 'open', created_at: w.iso(60), first_reply_created_at: w.iso(58), csat_rating: null },
          { id: 12, uuid: 'cv-12', inbox_id: 1, contact_uuid: null, assignee_uuid: OTHER_UUID, status: 'resolved', created_at: w.iso(90), first_reply_created_at: w.iso(86), csat_rating: 5 },
        ]
      : [];
    return route.fulfill(json({ data, meta: { mine_count: 0, unassigned_count: 0, all_count: count } }));
  });
  await page.route(/\/api\/inboxes$/, (route) =>
    route.request().method() === 'GET' ? route.fulfill(json({ data: [{ id: 1, uuid: 'in-1', name: 'Website chat', channel_type: 'Channel::WebWidget', channel_id: 1 }] })) : route.fallback(),
  );
};

/** The contract's reports, in their shapes, with coaching notes kept like the server would. */
const contract = async (page: Page, w: ReturnType<typeof world>, sent: Sent) => {
  await page.route(/\/api\/tenant\/report\/calls\/rings/, (route) => {
    sent.push({ path: 'rings', body: body(route) });
    return route.fulfill(
      ok({
        rows: [
          { user_uuid: OTHER_UUID, extension: '1002', queue_uuid: 'q-support', route_type: 'QUEUE', offered: 5, answered: 3, not_answered: 2, avg_ring_seconds: 9 },
          { user_uuid: OTHER_UUID, extension: '1002', queue_uuid: null, route_type: 'DIRECT', offered: 4, answered: 3, not_answered: 1, avg_ring_seconds: 12 },
        ],
        totals: { offered: 9, answered: 6, not_answered: 3 },
      }),
    );
  });
  await page.route(/\/api\/tenant\/report\/sms\/by-person/, (route) => {
    sent.push({ path: 'sms-by-person', body: body(route) });
    return route.fulfill(ok({ rows: [{ user_uuid: OTHER_UUID, sent: 12, delivered: 10, failed: 2, received: 7, cost: 0.36 }] }));
  });
  await page.route(/\/api\/call-queue\/monitor\/sessions/, (route) => {
    sent.push({ path: 'monitor-sessions', body: body(route) });
    return route.fulfill(
      ok({
        rows: [{ id: 'ms-1', company_uuid: 'c', actor_uuid: ME_UUID, actor_name: 'Ada Lovelace', action: 'whisper', call_id: 'call-a', target_agent_uuid: OTHER_UUID, queue_uuid: 'q-support', started_at: w.iso(19), ended_at: w.iso(17) }],
        totals: { sessions: 1 },
      }),
    );
  });
  await page.route(/\/api\/ai\/report\/topics/, (route) => {
    sent.push({ path: 'ai-topics', body: body(route) });
    return route.fulfill(
      ok({
        rows: [
          { topic: 'Billing question', calls: 5, share: 0.625, avg_sentiment: -0.2 },
          { topic: 'Password reset', calls: 3, share: 0.375, avg_sentiment: 0.4 },
        ],
        by_agent: [{ user_uuid: OTHER_UUID, name: 'Grace Hopper', calls: 8, top_topics: ['Billing question', 'Password reset'] }],
        measured_calls: 8,
      }),
    );
  });
  await page.route(/\/api\/video\/report\/meetings/, (route) => {
    sent.push({ path: 'meetings', body: body(route) });
    return route.fulfill(
      ok({
        totals: { meetings: 2, minutes: 75, participants: 9 },
        by_day: [],
        by_host: [
          { user_uuid: OTHER_UUID, name: 'Grace Hopper', meetings: 1, minutes: 45, participants: 5 },
          { user_uuid: ALAN, name: 'Alan Turing', meetings: 1, minutes: 30, participants: 4 },
        ],
        rows: [
          { id: 'mt-1', title: 'Weekly support sync', host_uuid: OTHER_UUID, start: w.iso(180), end: w.iso(135), minutes: 45, participants: 5, recorded: true },
          { id: 'mt-2', title: 'Sales stand-up', host_uuid: ALAN, start: w.iso(120), end: w.iso(90), minutes: 30, participants: 4, recorded: false },
        ],
      }),
    );
  });
  await page.route(/\/captain-api\/api\/captain\/reports\/copilot/, (route) =>
    route.fulfill(
      json({
        data: {
          requests: 7, succeeded: 6, failed: 1, by_action: [], by_day: [], cards: { shown: 6, up: 3, down: 0 },
          people: [{ user_uuid: OTHER_UUID, requests: 7, ok: 6, failed: 1, by_action: { rewrite: 2, ask: 3, suggest_reply: 1 }, cards_shown: 6, cards_up: 3, cards_down: 0, last_at: w.iso(10) }],
          by_person: [{ user_uuid: OTHER_UUID, by_day: [{ day: w.today, requests: 7, ok: 6, failed: 1 }] }],
        },
      }),
    ),
  );
  let notes = [
    { id: 'note-1', user_uuid: OTHER_UUID, author_uuid: 'boss-uuid', author_name: 'Mary Jackson', sipcall_id: 'call-a', note: 'Great empathy on the Priya call.', tags: ['empathy'], created_at: w.iso(400), updated_at: w.iso(400) },
  ];
  await page.route(/\/api\/tenant\/coaching\/notes\//, (route) => {
    const action = new URL(route.request().url()).pathname.split('/').pop() || '';
    const b = body(route);
    sent.push({ path: `notes-${action}`, body: b });
    if (action === 'list') return route.fulfill(ok({ rows: notes.filter((n) => n.user_uuid === b.user_uuid) }));
    if (action === 'create') {
      const row = { id: `note-${notes.length + 1}`, user_uuid: b.user_uuid, author_uuid: ME_UUID, author_name: 'Ada Lovelace', sipcall_id: b.sipcall_id || null, note: b.note, tags: b.tags || [], created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
      notes = [...notes, row];
      return route.fulfill(ok(row));
    }
    if (action === 'update') {
      notes = notes.map((n) => (n.id === b.id ? { ...n, note: b.note, tags: b.tags || n.tags, updated_at: new Date(Date.now() + 1000).toISOString() } : n));
      return route.fulfill(ok(notes.find((n) => n.id === b.id)));
    }
    if (action === 'delete') {
      notes = notes.filter((n) => n.id !== b.id);
      return route.fulfill(ok({ deleted: true }));
    }
    return route.fulfill(ok(null));
  });
  await page.route(/\/api\/tenant\/report\/schedules\//, (route) => {
    const action = new URL(route.request().url()).pathname.split('/').pop() || '';
    if (action === 'types') return route.fulfill(ok([{ value: 'call-list', label: 'Call list' }, { value: 'agents', label: 'Agent performance' }]));
    if (action === 'list') return route.fulfill(ok([]));
    sent.push({ path: `schedule-${action}`, body: body(route) });
    return route.fulfill(ok({ ...body(route), uuid: 'sched-new' }));
  });
};

const tabs = (page: Page) => page.getByRole('tablist');
const goTab = async (page: Page, name: string) => {
  await tabs(page).getByRole('tab', { name, exact: true }).click();
};
const needs = (page: Page) => page.locator('.ab-main .ab-needs');

test('every tab is listed, and older or friendlier addresses open the tab that holds them', async ({ page }) => {
  const sent: Sent = [];
  await open(page, 'ADMIN', `${P}?tab=recordings`, { extra: (p, w) => everyday(p, w, sent) });
  await expect(page.getByTestId('person-page')).toBeVisible();
  await expect(page).toHaveURL(/tab=voicemail/);
  const names = await tabs(page).getByRole('tab').allInnerTexts();
  expect(names.map((n) => n.trim())).toEqual([
    'Today',
    'Calls',
    'Voicemail & recordings',
    'Performance',
    'Queues',
    'Workforce',
    'Activity & sign-ins',
    'Quality & coaching',
    'Messages',
    'Campaigns',
    'Captain',
    'Meetings',
  ]);
  await expect(tabs(page).getByRole('tab', { name: 'Voicemail & recordings' })).toHaveAttribute('aria-selected', 'true');
  /* Every tab shows on screen at 1366 wide (they wrap rather than scroll away). */
  for (const t of await tabs(page).getByRole('tab').all()) await expect(t).toBeInViewport();
  await page.goto(`${P}?tab=coaching`);
  await expect(page).toHaveURL(/tab=quality/);
  await expect(tabs(page).getByRole('tab', { name: 'Quality & coaching' })).toHaveAttribute('aria-selected', 'true');
  await page.goto(`${P}?tab=sms`);
  await expect(page).toHaveURL(/tab=messages/);
  await page.goto(`${P}?tab=performance`);
  await expect(tabs(page).getByRole('tab', { name: 'Performance' })).toHaveAttribute('aria-selected', 'true');
});

test('Contact: Chat in Messenger, Call and Email, each said in words; no SMS or Captain chat', async ({ page }) => {
  await open(page, 'ADMIN', P);
  await expect(page.getByRole('link', { name: 'Message', exact: true })).toHaveCount(0);
  await page.getByTestId('person-contact').click();
  const menu = page.getByRole('menu', { name: 'Contact Grace Hopper' });
  await expect(menu).toBeVisible();
  /* Chat, Call, Email and Copy e-mail address (P52: for a browser with no mail program). */
  await expect(menu.getByRole('menuitem')).toHaveCount(4);
  await expect(menu.getByTestId('contact-chat')).toContainText('Chat in Messenger');
  await expect(menu.getByTestId('contact-chat')).toContainText('A one-to-one team chat with Grace');
  await expect(menu.getByTestId('contact-chat')).toHaveAttribute('href', `/messenger?chatId=${OTHER_UUID}&chatType=chat`);
  await expect(menu.getByTestId('contact-call')).toContainText('Rings extension 1002 from your phone');
  await expect(menu.getByTestId('contact-email')).toHaveAttribute('href', 'mailto:grace@example.invalid');
  await expect(menu).not.toContainText(/SMS|Captain/);
  await shot(page, 'pd-01-contact-menu');
  /* Call goes through the console dialer, which refuses while this browser's phone is not registered. */
  await menu.getByTestId('contact-call').click();
  await expect(page.getByText(/Your phone is not registered yet/)).toBeVisible();
  await expect(menu).toHaveCount(0);
  /* Escape closes the menu; Chat opens Messenger on the one-to-one chat. */
  await page.getByTestId('person-contact').click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.getByTestId('person-contact').click();
  await page.getByTestId('contact-chat').click();
  await expect(page).toHaveURL(new RegExp(`/messenger\\?chatId=${OTHER_UUID}&chatType=chat`));
});

test('capability OFF: every new tab reads today’s sources, and what waits for the server says so', async ({ page }) => {
  test.setTimeout(150_000);
  const sent: Sent = [];
  await open(page, 'ADMIN', P, { acks: ACKS(), extra: (p, w) => everyday(p, w, sent) });
  await expect(page.getByTestId('person-today-strip')).toContainText('Calls12');
  await expect(page.getByTestId('person-monitored-today')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Schedule by e-mail' })).toHaveCount(0);

  /* Calls: unanswered calls, and whether each was returned. */
  await goTab(page, 'Calls');
  const missed = page.getByTestId('person-missed');
  await expect(missed.locator('tbody tr')).toHaveCount(1);
  await expect(missed).toContainText('+447700900999');
  await expect(missed).toContainText('Not yet');
  await fits(page, 'Calls');

  /* Voicemail & recordings. */
  await goTab(page, 'Voicemail & recordings');
  await expect(page.getByTestId('person-voicemail').locator('tbody tr')).toHaveCount(1);
  await expect(page.getByTestId('person-voicemail')).toContainText('Omar Haddad');
  await expect(page.getByTestId('person-recordings').locator('tbody tr')).toHaveCount(1);
  await expect(page.getByTestId('person-recordings')).toContainText('Priya Sharma');
  await expect(tile(page, 'Voicemails').locator('.ab-kv')).toHaveText('1');
  await expect(tile(page, 'Playback').locator('.ab-kv')).toHaveText('Allowed');
  expect(sent.some((s) => s.path === 'calls-list-voicemail' && JSON.stringify(s.body.user_uuids) === JSON.stringify([OTHER_UUID])), 'voicemail asked for this person').toBe(true);
  await fits(page, 'Voicemail & recordings');
  await shot(page, 'pd-02-voicemail');
  await page.getByTestId('person-recordings').getByRole('button').first().click();
  await expect(page).toHaveURL(/call=call-a/);
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');

  /* Queues: rings wait for the ring report. */
  await goTab(page, 'Queues');
  await expect(page.getByTestId('person-queues')).toContainText('Needs backend work');
  await expect(tile(page, 'Rings offered')).toHaveCount(0);

  /* Activity & sign-ins: devices now, sessions from the presence service, hours by day. */
  await goTab(page, 'Activity & sign-ins');
  await expect(tile(page, 'Signed in now').locator('.ab-kv')).toHaveText('1 device');
  await expect(page.getByTestId('person-devices')).toContainText('Desktop app');
  const sessions = page.getByTestId('person-sessions');
  await expect(sessions.locator('tbody tr')).toHaveCount(2);
  await expect(sessions.locator('tbody tr').first()).toContainText('Still signed in');
  await expect(sessions.locator('tbody tr').nth(1)).toContainText('30m');
  await expect(page.getByTestId('person-signin-days')).toContainText('4h 00m');
  await fits(page, 'Activity');
  await shot(page, 'pd-03-activity');

  /* Quality & coaching: teams are real now; notes, topics and monitoring wait for the server. */
  await goTab(page, 'Quality & coaching');
  await expect(page.getByTestId('person-coaching-teams')).toContainText('Support coaching');
  await expect(page.getByTestId('person-coaching-teams')).toContainText('Trainee');
  await expect(page.getByTestId('person-coaching-teams')).not.toContainText('Sales coaching');
  await expect(page.getByTestId('person-coaching')).toContainText('Coaching notes about Grace are kept once the server has');
  await expect(page.getByText('Top topics for Grace come from the AI topics report')).toBeVisible();
  await expect(page.getByText('Who listened to, whisper-coached or barged into Grace’s calls')).toBeVisible();
  await fits(page, 'Quality');

  /* Messages: which messages these are, SMS from the log, Inbox by assignee (no backend). */
  await goTab(page, 'Messages');
  await expect(page.getByTestId('person-messages-kinds')).toContainText('SMS');
  await expect(page.getByTestId('person-messages-kinds')).toContainText('Inbox conversations');
  await expect(page.getByTestId('person-messages-kinds')).toContainText('Team chat in Messenger is private');
  await expect(tile(page, 'SMS sent').locator('.ab-kv')).toHaveText('2');
  await expect(tile(page, 'SMS received')).toHaveCount(0);
  await expect(page.getByText('SMS received, delivered and cost:')).toBeVisible();
  const inbox = page.getByTestId('person-inbox-counts');
  await expect(inbox).toContainText('Assigned6');
  await expect(inbox).toContainText('Open2');
  await expect(inbox).toContainText('Pending1');
  await expect(inbox).toContainText('Resolved3');
  await expect(page.getByTestId('person-inbox').locator('tbody tr')).toHaveCount(2);
  await expect(page.getByTestId('person-inbox')).toContainText('Website chat');
  expect(sent.filter((s) => s.path === 'inbox-filter').every((s) => s.body.payload.some((c: any) => c.attribute_key === 'assignee_id' && c.values[0] === OTHER_UUID)), 'every Inbox count is for this person').toBe(true);
  await fits(page, 'Messages');
  await shot(page, 'pd-04-messages-off');

  /* Campaigns: agent-day campaign figures for this person. */
  await goTab(page, 'Campaigns');
  await expect(tile(page, 'Campaigns worked').locator('.ab-kv')).toHaveText('2');
  await expect(tile(page, 'Calls connected').locator('.ab-kv')).toHaveText('10');
  await expect(page.getByTestId('person-campaigns').locator('tbody tr').first()).toContainText('Autumn renewals');
  expect(sent.some((s) => s.path === 'agent-day-preview' && JSON.stringify(s.body.user_uuids) === JSON.stringify([OTHER_UUID]))).toBe(true);
  await fits(page, 'Campaigns');

  /* Captain and Meetings keep their notes. */
  await goTab(page, 'Captain');
  await expect(tile(page, 'Copilot requests').locator('.ab-kv')).toHaveText('7');
  await expect(page.getByTestId('person-copilot-days')).toHaveCount(0);
  await expect(needs(page)).toHaveCount(1);
  await goTab(page, 'Meetings');
  await expect(tile(page, 'Hosted').locator('.ab-kv')).toHaveText('3');
  await expect(page.getByTestId('person-meetings')).toHaveCount(0);
  await expect(needs(page)).toHaveCount(1);
});

test('capability ON: each contract report renders from its shape, and its “Needs backend work” goes', async ({ page }) => {
  test.setTimeout(150_000);
  const sent: Sent = [];
  await open(page, 'ADMIN', P, {
    caps: ALL_ON,
    captainCaps: { 'captain-copilot-person': true },
    acks: ACKS(),
    extra: async (p, w) => {
      await everyday(p, w, sent);
      await contract(p, w, sent);
    },
  });
  /* Today: who monitored them today. */
  const today = page.getByTestId('person-monitored-today');
  await expect(today).toContainText('Ada Lovelace');
  await expect(today).toContainText('Whisper');
  await expect(today).toContainText('2:00');
  expect(sent.some((s) => s.path === 'monitor-sessions' && JSON.stringify(s.body.target_uuids) === JSON.stringify([OTHER_UUID]))).toBe(true);
  await shot(page, 'pd-05-today-on');

  /* Queues: rings per queue. */
  await goTab(page, 'Queues');
  const q = page.getByTestId('person-queues');
  await expect(q.locator('tbody tr', { hasText: 'Support' })).toContainText('2 of 5 rings');
  await expect(tile(page, 'Rings offered').locator('.ab-kv')).toHaveText('9');
  await expect(tile(page, 'Rings not answered').locator('.ab-kv')).toHaveText('3');
  await expect(page.getByTestId('person-rings-direct')).toContainText('4 rings offered, 1 not answered');
  await expect(needs(page)).toHaveCount(0);
  expect(sent.find((s) => s.path === 'rings')?.body.user_uuids).toEqual([OTHER_UUID]);
  await fits(page, 'Queues on');
  await shot(page, 'pd-06-queues-on');

  /* Quality & coaching: notes, topics, monitored by. */
  await goTab(page, 'Quality & coaching');
  await expect(page.getByTestId('person-notes')).toContainText('Great empathy on the Priya call.');
  await expect(page.getByTestId('person-notes')).toContainText('Mary Jackson');
  await expect(page.getByTestId('person-topics')).toContainText('Billing question');
  await expect(page.getByTestId('person-topics')).toContainText('Counted from 8 calls that have an AI recap');
  await expect(page.getByTestId('person-monitored')).toContainText('Whisper');
  await expect(needs(page)).toHaveCount(0);
  expect(sent.find((s) => s.path === 'ai-topics')?.body.user_uuids).toEqual([OTHER_UUID]);
  await fits(page, 'Quality on');
  await shot(page, 'pd-07-quality-on');

  /* Messages: texts per person from the server. */
  await goTab(page, 'Messages');
  await expect(tile(page, 'SMS sent').locator('.ab-kv')).toHaveText('12');
  await expect(tile(page, 'SMS delivered').locator('.ab-kv')).toHaveText('10');
  await expect(tile(page, 'SMS failed').locator('.ab-kv')).toHaveText('2');
  await expect(tile(page, 'SMS received').locator('.ab-kv')).toHaveText('7');
  await expect(tile(page, 'SMS cost').locator('.ab-kv')).toContainText('0.36');
  await expect(needs(page)).toHaveCount(0);
  await fits(page, 'Messages on');
  await shot(page, 'pd-08-messages-on');

  /* Captain: Copilot by day for this person. */
  await goTab(page, 'Captain');
  await expect(page.getByTestId('person-copilot-days')).toBeVisible();
  await expect(needs(page)).toHaveCount(0);

  /* Meetings: the meetings they hosted, not anybody else's. */
  await goTab(page, 'Meetings');
  const m = page.getByTestId('person-meetings');
  await expect(m.locator('tbody tr')).toHaveCount(1);
  await expect(m).toContainText('Weekly support sync');
  await expect(m).not.toContainText('Sales stand-up');
  await expect(tile(page, 'Participants').locator('.ab-kv')).toHaveText('5');
  await expect(needs(page)).toHaveCount(0);
  expect(sent.find((s) => s.path === 'meetings')?.body.user_uuids).toEqual([OTHER_UUID]);
  await fits(page, 'Meetings on');
  await shot(page, 'pd-09-meetings-on');

  /* Schedule by e-mail: the Library's drawer, already cut to Grace. */
  await page.getByRole('button', { name: 'Schedule by e-mail' }).click();
  const drawer = page.getByRole('dialog', { name: 'New schedule' });
  await expect(drawer.getByLabel('People in this schedule')).toContainText('Grace Hopper');
  await expect(drawer.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('Report for Grace Hopper');
  await drawer.getByRole('combobox', { name: 'Report', exact: true }).selectOption('agents');
  await drawer.getByRole('textbox', { name: 'Webhook URL' }).fill('https://hooks.example.invalid/grace');
  await drawer.getByRole('textbox', { name: 'E-mail address to add' }).fill('lead@example.invalid');
  await shot(page, 'pd-10-schedule');
  await drawer.getByRole('button', { name: 'Create schedule' }).click();
  await expect.poll(() => sent.filter((s) => s.path === 'schedule-create').length).toBe(1);
  const created = sent.find((s) => s.path === 'schedule-create')!.body;
  expect(created.filters).toEqual({ user_uuids: [OTHER_UUID] });
  expect(created.webhook_url).toBe('https://hooks.example.invalid/grace');
  expect(created.report_type).toBe('agents');
  expect(created.recipients).toEqual(['lead@example.invalid']);
});

test('coaching notes: add, edit and delete send the contract’s bodies, and delete asks in the page first', async ({ page }) => {
  const sent: Sent = [];
  page.on('dialog', (d) => {
    throw new Error(`a browser dialog opened: ${d.message()}`);
  });
  await open(page, 'ADMIN', `${P}?tab=quality`, {
    caps: { 'coaching-notes': true },
    extra: async (p, w) => {
      await everyday(p, w, sent);
      await contract(p, w, sent);
    },
  });
  const notes = page.getByTestId('person-notes');
  await expect(notes.locator('li')).toHaveCount(1);
  expect(sent.find((s) => s.path === 'notes-list')?.body).toEqual({ user_uuid: OTHER_UUID });

  await page.getByRole('textbox', { name: 'New coaching note' }).fill('Practise the hold script.');
  await page.getByRole('textbox', { name: 'Tags' }).fill('script, hold');
  await page.getByRole('button', { name: 'Add note' }).click();
  await expect(notes.locator('li')).toHaveCount(2);
  expect(sent.find((s) => s.path === 'notes-create')?.body).toEqual({ user_uuid: OTHER_UUID, note: 'Practise the hold script.', tags: ['script', 'hold'] });
  const mine = notes.locator('li[data-note="note-2"]');
  await expect(mine).toContainText('Ada Lovelace');

  /* Ada is the account admin: she may change her own note and anyone's. */
  await mine.getByRole('button', { name: 'Edit' }).click();
  await mine.getByRole('textbox', { name: 'Edit coaching note' }).fill('Practise the hold script twice a day.');
  await mine.getByRole('button', { name: 'Save' }).click();
  await expect(notes).toContainText('Practise the hold script twice a day.');
  expect(sent.find((s) => s.path === 'notes-update')?.body).toEqual({ id: 'note-2', note: 'Practise the hold script twice a day.', tags: ['script', 'hold'] });

  const edited = notes.locator('li[data-note="note-2"]');
  await edited.getByRole('button', { name: 'Delete' }).click();
  await expect(edited.getByRole('group', { name: 'Delete this note?' })).toContainText('It cannot be brought back.');
  await edited.getByRole('button', { name: 'Keep it' }).click();
  expect(sent.filter((s) => s.path === 'notes-delete')).toHaveLength(0);
  await edited.getByRole('button', { name: 'Delete' }).click();
  await shot(page, 'pd-11-note-confirm');
  await edited.getByRole('button', { name: 'Delete', exact: true }).last().click();
  await expect(notes.locator('li')).toHaveCount(1);
  expect(sent.find((s) => s.path === 'notes-delete')?.body).toEqual({ id: 'note-2' });
  await fits(page, 'Quality notes');
});

test('agent, own page: no contact actions to themselves, notes read-only, and only their own figures', async ({ page }) => {
  const sent: Sent = [];
  await open(page, 'AGENT', `/analytics/people/${ME_UUID}?tab=quality`, {
    caps: ALL_ON,
    extra: async (p, w) => {
      await everyday(p, w, sent);
      await contract(p, w, sent);
      await p.route(/\/api\/tenant\/coaching\/notes\/list/, (route) =>
        route.fulfill(ok({ rows: [{ id: 'n-a', user_uuid: ME_UUID, author_uuid: 'boss-uuid', author_name: 'Mary Jackson', sipcall_id: null, note: 'Good first week.', tags: [], created_at: w.iso(300), updated_at: w.iso(300) }] })),
      );
    },
  });
  await expect(page.getByRole('heading', { name: 'My reports', level: 1 })).toBeVisible();
  await expect(page.getByTestId('person-contact')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Schedule by e-mail' })).toHaveCount(0);
  await expect(page.getByTestId('person-notes')).toContainText('Good first week.');
  await expect(page.getByRole('textbox', { name: 'New coaching note' })).toHaveCount(0);
  await expect(page.getByTestId('person-notes').getByRole('button')).toHaveCount(0);
  /* Monitoring lists are for the people who manage them. */
  await expect(page.getByTestId('person-monitored')).toHaveCount(0);
  await fits(page, 'My reports › Quality');
  await shot(page, 'pd-12-agent-quality');
  await goTab(page, 'Today');
  await expect(page.getByTestId('person-monitored-today')).toHaveCount(0);
});

test('Quality › Topics: the AI topics report when the server has it, with each agent’s top topics', async ({ page }) => {
  const sent: Sent = [];
  await open(page, 'ADMIN', '/analytics/contact-centre/quality?tab=topics', {
    caps: { 'ai-topics': true },
    extra: (p, w) => contract(p, w, sent),
  });
  const table = page.getByTestId('quality-topics');
  await expect(table.locator('tbody tr')).toHaveCount(2);
  await expect(table).toContainText('Billing question');
  await expect(page.getByTestId('quality-topics-agents')).toContainText('Grace Hopper');
  await expect(page.getByTestId('quality-topics-agents').getByRole('link', { name: 'Grace Hopper' })).toHaveAttribute('href', `/analytics/people/${OTHER_UUID}?tab=quality`);
  await expect(page.getByText('Only the 8 calls that have a recap are counted')).toBeVisible();
  await fits(page, 'Quality › Topics');
  await shot(page, 'pd-13-quality-topics');
});

test('dark mode: the Contact menu and the new tabs draw on the dark tokens and fit at 1366×768', async ({ page }) => {
  const sent: Sent = [];
  await open(page, 'ADMIN', `${P}?tab=quality`, {
    theme: 'dark',
    caps: ALL_ON,
    acks: ACKS(),
    extra: async (p, w) => {
      await everyday(p, w, sent);
      await contract(p, w, sent);
    },
  });
  await expect(page.getByTestId('person-notes')).toBeVisible();
  await page.getByTestId('person-contact').click();
  const bg = await page.evaluate(() => getComputedStyle(document.querySelector('.pp-menu')!).backgroundColor);
  const [r, g, b] = (bg.match(/\d+/g) || ['255', '255', '255']).map(Number);
  expect(r + g + b, `the menu is dark (${bg})`).toBeLessThan(200);
  await shot(page, 'pd-14-dark-contact');
  await page.keyboard.press('Escape');
  for (const name of ['Voicemail & recordings', 'Activity & sign-ins', 'Messages', 'Campaigns']) {
    await goTab(page, name);
    await fits(page, `${name} (dark)`);
  }
  await shot(page, 'pd-15-dark-campaigns');
});

test('Queues: a call answered in a removed queue with no goal - not a link, no 0 % goal, no "No queue calls"', async ({ page }) => {
  const sent: Sent = [];
  await open(page, 'ADMIN', `${P}?tab=queues`, {
    caps: ALL_ON,
    captainCaps: { 'captain-copilot-person': true },
    acks: ACKS(),
    extra: async (p, w) => {
      await everyday(p, w, sent);
      await contract(p, w, sent);
      /* Registered last, so it answers first: only one queue call, in a queue the company has since removed. */
      await p.route(/\/api\/tenant\/report\/calls\/list/, (route) => {
        const b = body(route);
        if (b.direction === 'voicemail' || !(b.user_uuids || []).includes(OTHER_UUID)) return route.fallback();
        const rows = [
          {
            id: 'call-gone', sipcall_id: 'call-gone', start: w.iso(300), end: w.iso(298), direction: 'in', outcome: 'answered',
            from: { number: '+447700900111', name: null, extension: null }, to: { number: '+13155550100', name: null, extension: '1002' },
            did: '+13155550100', route: { type: 'QUEUE', id: 'q-gone', name: 'Inbound - testing' }, agent: { extension: '1002', name: 'Grace Hopper' },
            talk_seconds: 61, wait_seconds: 9, mos: null, charge: null, has_recording: false, legs: 1,
          },
        ];
        return route.fulfill(ok({ page: b.page, limit: b.limit, total: rows.length, totals: { calls: rows.length }, rows }));
      });
    },
  });
  const q = page.getByTestId('person-queues');
  const gone = q.locator('tbody tr', { hasText: 'Inbound - testing' });
  await expect(gone).toContainText('(removed)');
  await expect(gone.getByRole('link')).toHaveCount(0);
  /* Its share cell, like the tile: answered calls in a queue with no totals are not counted, not "No calls". */
  const answeredCell = (await gone.locator('td').nth(1).textContent())?.trim();
  await expect(gone.locator('td').nth(2)).toHaveText(answeredCell === '0' ? 'No calls' : 'Not counted');
  await expect(tile(page, 'Answered within goal').locator('.ab-kv')).toHaveText('No goal set');
  await expect(tile(page, 'Share of queue calls').locator('.ab-kv')).not.toHaveText('No queue calls');
});

