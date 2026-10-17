import { expect, test, type Page, type Route } from '@playwright/test';
import { mockApi, signedIn, socketConnected, socketEmits } from './support/api-mock';

/*
 * Analytics › Captain: one source, the same numbers everywhere.
 *
 * The owner put the Overview Captain card next to the Captain live page and
 * the figures disagreed: the card and the dashboard widgets read the legacy AI
 * board (campaign-api live_calls: AI dialler calls in progress only, deleted at
 * the end of each call, sentiment never written), the live page read the
 * Captain report and ALSO embedded that board, whose totals said 0 under tiles
 * that said 7 chats and 3 calls.
 *
 * Now every Captain total comes from captain-api's assistants report through
 * one hook, and only "AI calls live now" comes from the live call feed. These
 * journeys answer captain-api with a REAL answer (the 695 captain-api for the
 * test company, today, Asia/Calcutta; assistant names, hand-over reasons and
 * questions replaced by placeholders) and check that:
 *
 *   - the Overview card, the Captain live tiles and the Captain dashboard
 *     widgets show the same chats, calls, solved share, hand-overs and leads,
 *     worked out here from the report itself;
 *   - the live page no longer holds the legacy wallboard, and its Right now
 *     panel lists the AI calls on the live feed with a timer;
 *   - while captain-api is asked the card says Loading, and when it does not
 *     answer the card says so instead of showing 0.
 *
 * CONSIST_SHOTS=<dir> also saves screenshots of the Overview and the live page.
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

type Json = any;

/* Real captain-api answers for one day (see the header), free text replaced. */
const FIX: Json = {"capabilities":{"data":{"captain-reports":true,"captain-knowledge":true,"captain-tools":true,"captain-guardrails":false,"captain-copilot":true,"installed_at":"2026-10-17T03:44:13+00:00","kb_match_distance":0.6}},"assistants":{"data":{"range":{"from":"2026-10-17","to":"2026-10-17","tz":"Asia/Kolkata"},"totals":{"conversations":7,"ai_only":4,"handed":2,"handed_by_ai":2,"taken_over":0,"no_ai_reply":1,"no_message":1,"resolved":4,"open":3,"avg_seconds":76.7,"median_seconds":78.0,"csat_avg":4.0,"csat_count":1,"calls":3,"calls_ai_resolved":0,"calls_transferred":3,"calls_unfinished":0,"calls_no_exchange":0,"call_avg_seconds":173.7,"call_median_seconds":175,"leads":1},"assistants":[{"id":"34","name":"Sales assistant","conversations":5,"ai_only":2,"handed":2,"handed_by_ai":2,"taken_over":0,"no_ai_reply":1,"no_message":1,"resolved":3,"open":2,"avg_seconds":74.0,"median_seconds":78.0,"csat_avg":4.0,"csat_count":1,"calls":1,"calls_ai_resolved":0,"calls_transferred":1,"calls_unfinished":0,"calls_no_exchange":0,"call_avg_seconds":175.0,"call_median_seconds":175,"leads":1},{"id":"61","name":"Support assistant","conversations":2,"ai_only":2,"handed":0,"handed_by_ai":0,"taken_over":0,"no_ai_reply":0,"no_message":0,"resolved":1,"open":1,"avg_seconds":82.0,"median_seconds":82.0,"csat_avg":null,"csat_count":0,"calls":2,"calls_ai_resolved":0,"calls_transferred":2,"calls_unfinished":0,"calls_no_exchange":0,"call_avg_seconds":173.0,"call_median_seconds":173.0,"leads":0}],"by_day":[{"day":"2026-10-17","conversations":7,"ai_only":4,"handed":2,"calls":3,"calls_ai_resolved":0,"calls_transferred":3}],"handover":{"chat":[{"reason":"The AI handed the chat over","count":2},{"reason":"A person stepped in","count":0}],"chat_ai_reasons":[{"reason":"Customer asked for a person","count":1},{"reason":"Sample reason (placeholder)","count":1}],"chat_ai_reasons_since":"2026-10-17T03:44:13+00:00","voice":[{"reason":"caller asked for a person","count":2},{"reason":"sample reason (placeholder)","count":1}]}}},"knowledge":{"data":{"range":{"from":"2026-10-17","to":"2026-10-17","tz":"Asia/Kolkata"},"measured_since":"2026-10-17T03:44:13+00:00","match_distance":0.6,"turns":13,"checked":13,"unanswered":3,"unanswered_handed":1,"different":3,"answered_from_kb":6,"by_channel":[{"channel":"website","turns":10,"unanswered":2},{"channel":"voice","turns":3,"unanswered":1}],"gaps":[{"question":"Sample question 1 (placeholder)","assistant":"Sales assistant","assistant_id":"34","times":1,"handed":0,"channels":["website"],"last_at":"2026-10-17T06:42:45.181750+00:00"},{"question":"Sample question 2 (placeholder)","assistant":"Support assistant","assistant_id":"61","times":1,"handed":0,"channels":["website"],"last_at":"2026-10-17T05:49:40.768291+00:00"},{"question":"Sample question 3 (placeholder)","assistant":"Sales assistant","assistant_id":"34","times":1,"handed":1,"channels":["voice"],"last_at":"2026-10-17T03:35:49.262678+00:00"}],"sources":[{"name":"Sample document 1","type":"document","assistant":"Sales assistant","times":2},{"name":"Sample document 2","type":"document","assistant":"Sales assistant","times":1},{"name":"Sample document 3","type":"document","assistant":"Support assistant","times":1},{"name":"Sample document 4","type":"document","assistant":"Support assistant","times":1},{"name":"Sample document 5","type":"document","assistant":"Support assistant","times":1}],"documents_total":8,"documents_used":5}},"copilot":{"data":{"range":{"from":"2026-10-17","to":"2026-10-17","tz":"Asia/Kolkata"},"mine":false,"measured_since":"2026-10-17T03:44:13+00:00","requests":10,"succeeded":10,"failed":0,"by_action":[{"action":"suggest_reply","requests":5,"ok":5,"failed":0,"avg_seconds":2.42},{"action":"summary","requests":4,"ok":4,"failed":0,"avg_seconds":1.39},{"action":"suggest_replies","requests":1,"ok":1,"failed":0,"avg_seconds":1.13}],"by_day":[{"day":"2026-10-17","requests":10,"ok":10}],"cards":{"shown":9,"up":4,"down":1},"people":[]}}};

interface CaptainMock {
  /** Answer every capability question with 502. */
  down?: boolean;
  /** Hold every report answer this long (ms). */
  reportDelay?: number;
}

const mockCaptain = async (page: Page, opts: CaptainMock = {}) => {
  const state = { reports: [] as { name: string; body: Json }[] };
  await page.route(/\/captain-api\/api\/captain\//, async (route: Route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^.*\/api\/captain/, '');
    const json = (payload: Json, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(payload) });
    if (path === '/reports/capabilities') return opts.down ? json({ detail: 'Bad gateway' }, 502) : json(FIX.capabilities);
    const report = path.match(/^\/reports\/([a-z]+)$/);
    if (report) {
      let body: Json = {};
      try {
        body = req.postDataJSON() || {};
      } catch {
        body = {};
      }
      state.reports.push({ name: report[1], body });
      if (opts.reportDelay) await new Promise((r) => setTimeout(r, opts.reportDelay));
      const r = FIX[report[1]];
      return r ? json(r) : json({ detail: 'Not Found' }, 404);
    }
    return json({ data: [], meta: { total_count: 0 } });
  });
  return state;
};

const open = async (page: Page, path: string, opts: CaptainMock & { socket?: boolean } = {}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await mockApi(page, { planFeatures: PLAN, ...(opts.socket ? { socket: {} } : {}) });
  const captain = await mockCaptain(page, opts);
  await signedIn(page);
  await page.goto(path);
  return captain;
};

/* What the figures must be, worked out from the report here (not by the app's code). */
const T = FIX.assistants.data.totals;
const fmt = (n: number) => Math.round(n).toLocaleString('en-GB');
const EXPECT = {
  chats: fmt(T.conversations),
  calls: fmt(T.calls),
  solved: `${(((T.ai_only + T.calls_ai_resolved) / (T.conversations + T.calls)) * 100).toFixed(0)}%`,
  handed: fmt(T.handed + T.calls_transferred),
  leads: fmt(T.leads),
};

const card = (page: Page) => page.locator('.ab-ov-card[data-product="captain"]');
const fig = (page: Page, label: string) =>
  card(page).locator('.ab-ov-f > span').filter({ has: page.locator('small', { hasText: new RegExp(`^${label}$`) }) }).locator('b');
const tile = (page: Page, label: string) =>
  page.locator('.ab-kpi').filter({ has: page.locator('.ab-kl', { hasText: new RegExp(`^${label}$`) }) }).locator('.ab-kv');
const widget = (page: Page, id: string) => page.locator(`article.ab-d-w[data-widget="${id}"] .ab-d-kvv b`);

test('the Overview card, the Captain live tiles and the Captain dashboard show the same numbers', async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const captain = await open(page, '/analytics');

  /* Overview. */
  await expect(fig(page, 'AI chats today')).toHaveText(EXPECT.chats);
  await expect(fig(page, 'AI calls today')).toHaveText(EXPECT.calls);
  await expect(fig(page, 'Solved by AI')).toHaveText(EXPECT.solved);
  await expect(fig(page, 'AI calls live now')).toHaveText('0');
  /* The same 60% goal the Captain pages judge against, and the rule says so. */
  await expect(card(page).locator('.ab-pill')).toHaveText('Watch');
  await expect(card(page).locator('.ab-ov-rule')).toContainText('60% goal');
  await expect(card(page).locator('.ab-ov-note')).toHaveText('No trend line: the Captain report counts by day, not by hour.');
  await expect(card(page)).not.toContainText('AI board');
  const asked = captain.reports.find((r) => r.name === 'assistants');
  expect(asked?.body.from, 'the card asks for one day').toBe(asked?.body.to);

  /* Captain live. */
  await page.goto('/analytics/captain/live');
  await expect(tile(page, 'AI chats today')).toHaveText(EXPECT.chats);
  await expect(tile(page, 'AI calls today')).toHaveText(EXPECT.calls);
  await expect(tile(page, 'Solved without a person')).toHaveText(EXPECT.solved);
  await expect(tile(page, 'Handed to a person')).toHaveText(EXPECT.handed);
  await expect(tile(page, 'Leads captured')).toHaveText(EXPECT.leads);
  await expect(page.getByRole('heading', { name: 'Why conversations were handed over today' })).toBeVisible();

  /* The Captain dashboard (Today, the ready-made board). */
  await page.goto('/analytics/dashboards?section=captain');
  await expect(widget(page, 'ai-solved')).toHaveText(EXPECT.solved);
  await expect(widget(page, 'ai-hand')).toHaveText(EXPECT.handed);
  await expect(widget(page, 'ai-leads')).toHaveText(EXPECT.leads);
  await expect(widget(page, 'ai-copilot')).toHaveText(fmt(FIX.copilot.data.requests));
  await expect(page.locator('article.ab-d-w[data-widget="ai-gaps"] li')).toHaveCount(FIX.knowledge.data.gaps.length);
  await expect(page.locator('article.ab-d-w[data-widget="ai-assist"] .ab-hbar')).toHaveCount(
    FIX.assistants.data.assistants.filter((a: Json) => a.conversations + a.calls > 0).length,
  );
  /* No source for sentiment: said so, nothing drawn. */
  await expect(page.locator('article.ab-d-w[data-widget="ai-sent"]')).toContainText('caller sentiment is not recorded');
  await expect(page.locator('.ab-d-grid')).not.toContainText('AI board');
  expect(errors, 'no script errors').toEqual([]);
});

test('the live page has no legacy wallboard; Right now lists the AI calls on the live feed', async ({ page }) => {
  test.setTimeout(60_000);
  await open(page, '/analytics/captain/live', { socket: true });
  await expect(tile(page, 'AI chats today')).toHaveText(EXPECT.chats);
  for (const legacy of ['Live AI Wallboard', 'Avg sentiment', 'At risk', 'Total AI calls', 'Total AI chats', 'Most common intents', 'AI AHT']) {
    await expect(page.getByText(legacy, { exact: false }), `${legacy} is gone`).toHaveCount(0);
  }
  const now = page.getByTestId('ai-right-now');
  await expect(now).toContainText('No AI calls in progress.');
  await expect(now.locator('.ab-pill')).toHaveText('0 AI calls in progress');

  await expect.poll(() => socketConnected(page), { timeout: 15_000 }).toBe(true);
  const at = Date.now();
  socketEmits(page, 'dash-live-calls-response', {
    data: {
      result: [
        {
          call_uuid: 'ai-1',
          status: 'answered',
          direction: 'inbound',
          call_type: 'ai',
          forward_type: 'AI',
          forward_name: 'Support assistant',
          ai_agent_status: 'Connected',
          caller_number: '+447700900111',
          did_number: '+12025550100',
          answered_time: at - 75_000,
        },
        /* Not an AI call: stays off the panel. */
        { call_uuid: 'x-1', status: 'answered', direction: 'inbound', call_type: 'extension', caller_number: '+447700900222', answered_time: at - 30_000 },
      ],
    },
  });
  await expect(now.locator('tbody tr')).toHaveCount(1);
  const cells = now.locator('tbody tr').first().locator('td');
  await expect(cells.nth(0)).toContainText('+447700900111');
  await expect(cells.nth(1)).toContainText('Support assistant');
  await expect(cells.nth(1)).toContainText('+12025550100');
  await expect(cells.nth(2)).toHaveText('Connected');
  await expect(cells.nth(3)).toHaveText(/^1:\d\d$/);
  await expect(now.locator('.ab-pill').first()).toHaveText('1 AI call in progress');
});

test('Overview: Loading while captain-api is asked, a short note when it does not answer, never 0', async ({ page }) => {
  test.setTimeout(60_000);
  await open(page, '/analytics', { reportDelay: 2500 });
  await expect(fig(page, 'AI chats today')).toHaveText('Loading');
  await expect(fig(page, 'Solved by AI')).toHaveText('Loading');
  await expect(fig(page, 'AI chats today')).toHaveText(EXPECT.chats, { timeout: 15_000 });

  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await open(page, '/analytics', { down: true });
  await expect(card(page).locator('.ab-ov-note')).toContainText('The Captain report did not answer', { timeout: 20_000 });
  await expect(fig(page, 'AI chats today')).toHaveText('Not shown');
  await expect(fig(page, 'AI calls today')).toHaveText('Not shown');
  await expect(fig(page, 'Solved by AI')).toHaveText('Not shown');
  await expect(card(page).locator('.ab-pill')).toHaveText('Not measured');
});

const SHOTS = process.env.CONSIST_SHOTS;
test('screenshots of the Overview and the Captain live page (CONSIST_SHOTS)', async ({ page }) => {
  test.skip(!SHOTS, 'set CONSIST_SHOTS=<dir> to save them');
  await open(page, '/analytics', { socket: true });
  await expect(fig(page, 'AI chats today')).toHaveText(EXPECT.chats);
  await page.screenshot({ path: `${SHOTS}/overview.png`, fullPage: true });
  await page.goto('/analytics/captain/live');
  await expect(tile(page, 'AI chats today')).toHaveText(EXPECT.chats);
  await expect.poll(() => socketConnected(page), { timeout: 15_000 }).toBe(true);
  socketEmits(page, 'dash-live-calls-response', {
    data: {
      result: [
        {
          call_uuid: 'ai-1', status: 'answered', direction: 'inbound', call_type: 'ai', forward_type: 'AI', forward_name: 'Support assistant',
          ai_agent_status: 'Connected', caller_number: '+447700900111', did_number: '+12025550100', answered_time: Date.now() - 75_000,
        },
      ],
    },
  });
  await expect(page.getByTestId('ai-right-now').locator('tbody tr')).toHaveCount(1);
  await page.screenshot({ path: `${SHOTS}/captain-live.png`, fullPage: true });
  await page.goto('/analytics/dashboards?section=captain');
  await expect(widget(page, 'ai-solved')).toHaveText(EXPECT.solved);
  await page.screenshot({ path: `${SHOTS}/captain-dashboard.png`, fullPage: true });
});
