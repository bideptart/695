import { expect, test, type Locator, type Page, type Request } from '@playwright/test';
import { mockApi, signedIn } from './support/api-mock';

/*
 * Analytics › Dashboards, the editor.
 *
 * A board is a flow layout on a 12-column grid: the order of its widgets is
 * their position, and each has a width in columns (w) and a height in row
 * units (h), saved on the person's account in users.settings.analytics. In
 * edit mode a widget is moved by dragging its header and resized by dragging
 * its right edge, bottom edge or corner; both work from the keyboard too.
 * These journeys drive the real pointer (page.mouse) and the keyboard, and
 * check what Done SENDS, not only what is drawn. Boards saved before widgets
 * could be resized ({ size: 's' | 'm' | 'l' } only) must still load.
 */

test.use({ viewport: { width: 1366, height: 768 } });

const PLAN = {
  reports: { IS_SHOW: true, action: { view: true, sms: true, call_recording_listen: true } },
  monitoring: { IS_SHOW: true, action: { view: true, listen: true } },
  phone_system_action: { IS_SHOW: true, access: { QUEUE: true, DEPARTMENT: true, IVR: true }, action: { view: true } },
  campaign: { IS_SHOW: true, action: { view: true } },
  ai: { IS_SHOW: true, action: { view: true } },
  video: { IS_SHOW: true, action: { view: true } },
  omni_channel: { IS_SHOW: true, action: { view: true } },
};

const BOARD = {
  id: 'board-ops',
  name: 'Ops board',
  section: 'phone',
  range: 'today',
  widgets: [
    { id: 'ph-calls', size: 's', w: 3, h: 3 },
    { id: 'ph-missed', size: 's', w: 3, h: 3 },
    { id: 'ph-voicemail', size: 's', w: 3, h: 3 },
    { id: 'ph-quality', size: 's', w: 3, h: 3 },
    { id: 'ph-by-hour', size: 'm', w: 6, h: 6 },
    { id: 'ph-return', size: 'm', w: 6, h: 6 },
  ],
};

/* Saved by an older copy of the app: S / M / L only. */
const OLD_BOARD = {
  id: 'board-old',
  name: 'Old board',
  section: 'phone',
  range: 'today',
  widgets: [{ id: 'ph-calls', size: 's' }, { id: 'ph-by-hour', size: 'm' }, { id: 'ph-latest', size: 'l' }],
};

const SHOTS = process.env.DASH_SHOTS || 'test-results/dashedit';

const now = Date.now();
/* call_history DATETIME, as the call list returns it */
const stamp = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString().slice(0, 19).replace('T', ' ');
const callRow = (i: number, direction: string) => ({
  id: i,
  xml_cdr_uuid: `cdr-${i}`,
  sipcall_id: `sip-${i}`,
  start_stamp: stamp(10 + (i % 6) * 55),
  end_stamp: stamp(8 + (i % 6) * 55),
  duration: 120,
  billsec: '00:01:40',
  billsectotal: 100,
  is_voicemail: 0,
  is_missed: 0,
  status: 'SUCCESS',
  hangup_cause: 'NORMAL_CLEARING',
  direction,
  extension: '1001',
  caller_id_number: '12125550142',
  display_caller_number: '12125550142',
  destination_number: '13155550100',
  contact_name: 'Priya Sharma',
  charge: 0,
  chargeTotal: 0,
});
const CALLS = Array.from({ length: 24 }, (_, i) => callRow(i + 1, ['Inbound', 'Outbound', 'Local'][i % 3]));

const open = async (page: Page, boards: unknown[], board: string, theme?: 'dark' | 'light') => {
  await mockApi(page, { planFeatures: PLAN, myRecord: { settings: { analytics: { dashboards: boards } } } });
  /* Calls today, so Calls by hour draws its chart. */
  await page.route('**/api/tenant/report/call-list', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ status: true, message: 'Success', data: { result: { rows: CALLS, total: CALLS.length, page: 1, limit: 200, totalPages: 1 } } }),
    }),
  );
  if (theme) await page.addInitScript((t) => window.localStorage.setItem('mcm-theme', t), theme);
  await signedIn(page);
  await page.goto(`/analytics/dashboards?section=phone&d=${board}`);
  await expect(page.getByRole('heading', { name: (boards as { id: string; name: string }[]).find((b) => b.id === board)!.name })).toBeVisible();
  await expect(page.locator('.ab-dx-grid > article.ab-d-w').first()).toBeVisible();
};

const tiles = (page: Page) => page.locator('.ab-dx-grid > article.ab-d-w');
const tile = (page: Page, id: string) => page.locator(`.ab-dx-grid > article.ab-d-w[data-widget="${id}"]`);
const order = (page: Page) => tiles(page).evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.widget));
const sizeOf = async (t: Locator) => ({ w: Number(await t.getAttribute('data-w')), h: Number(await t.getAttribute('data-h')) });

const savedBoard = (req: Request, id: string) => {
  const body = req.postDataJSON();
  return (body?.value?.analytics?.dashboards || []).find((d: { id: string }) => d.id === id);
};
const waitForSave = (page: Page) => page.waitForRequest((r) => r.url().includes('/api/update-user-setting') && r.method() === 'POST');

const startEditing = async (page: Page) => {
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.getByText('Drag a widget to move it. Drag its edge or corner to resize.')).toBeVisible();
};

const centre = async (l: Locator) => {
  await l.scrollIntoViewIfNeeded();
  const b = (await l.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, b };
};

/** Column pitch of the board: one column and one gap, in px. */
const pitch = async (page: Page) => {
  const w = await page.locator('.ab-dx-grid').evaluate((el) => el.clientWidth);
  return (w + 12) / 12;
};

const noSidewaysScroll = async (page: Page, what: string) => {
  const over = await page.evaluate(() => {
    const main = document.querySelector('.ab-main');
    return Math.max(main ? main.scrollWidth - main.clientWidth : 0, document.documentElement.scrollWidth - window.innerWidth);
  });
  expect(over, `${what}: no sideways scroll`).toBeLessThanOrEqual(2);
};

test('edit mode has no arrow or S / M / L buttons, and outside edit mode no handles', async ({ page }) => {
  await open(page, [BOARD], 'board-ops');
  await expect(page.locator('.ab-dx-grip, .ab-dx-corner, .ab-dx-edge')).toHaveCount(0);
  await expect(tile(page, 'ph-calls').getByRole('link', { name: /^Open / })).toBeVisible();
  await startEditing(page);
  for (const name of ['Move left', 'Move right', 'S', 'M', 'L']) {
    await expect(page.getByRole('button', { name, exact: true }), `no ${name} button`).toHaveCount(0);
  }
  await expect(page.getByText(/Move widgets with/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Move Calls logged', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Resize Calls logged', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove Calls logged', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add Business Phone widget', exact: true })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/01-edit-mode-light.png` });
  await noSidewaysScroll(page, 'edit mode');

  /* Remove takes the widget off the draft. */
  await page.getByRole('button', { name: 'Remove Call quality', exact: true }).click();
  await expect(tile(page, 'ph-quality')).toHaveCount(0);
});

test('dragging a widget by its header moves it, and Done saves the new order', async ({ page }) => {
  await open(page, [BOARD], 'board-ops');
  await startEditing(page);
  const from = await centre(page.getByRole('button', { name: 'Move Calls logged', exact: true }));
  const target = await centre(tile(page, 'ph-voicemail'));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 10, from.y + 2, { steps: 3 });
  /* To the second half of Voicemails: Calls logged goes after it. */
  await page.mouse.move(target.b.x + target.b.width * 0.75, target.y, { steps: 18 });
  await expect(page.locator('.ab-dx-overlay')).toBeVisible();
  await expect(tile(page, 'ph-calls')).toHaveClass(/is-placeholder/);
  await expect.poll(() => order(page)).toEqual(['ph-missed', 'ph-voicemail', 'ph-calls', 'ph-quality', 'ph-by-hour', 'ph-return']);
  await page.screenshot({ path: `${SHOTS}/02-mid-drag.png` });
  await page.mouse.up();
  await expect(page.locator('.ab-dx-overlay')).toHaveCount(0);
  await expect.poll(() => order(page)).toEqual(['ph-missed', 'ph-voicemail', 'ph-calls', 'ph-quality', 'ph-by-hour', 'ph-return']);

  /* A drag on the header itself (not the grip) works too: By hour after Missed calls to return. */
  const head = await centre(tile(page, 'ph-by-hour').locator('.ab-d-wt'));
  const ret = (await tile(page, 'ph-return').boundingBox())!;
  await page.mouse.move(head.x, head.y);
  await page.mouse.down();
  await page.mouse.move(head.x + 10, head.y, { steps: 3 });
  await page.mouse.move(ret.x + ret.width * 0.8, head.y + 20, { steps: 18 });
  await expect.poll(() => order(page)).toEqual(['ph-missed', 'ph-voicemail', 'ph-calls', 'ph-quality', 'ph-return', 'ph-by-hour']);
  await page.mouse.up();

  const save = waitForSave(page);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  const board = savedBoard(await save, 'board-ops');
  expect(board.widgets.map((x: { id: string }) => x.id)).toEqual(['ph-missed', 'ph-voicemail', 'ph-calls', 'ph-quality', 'ph-return', 'ph-by-hour']);
  expect(board.widgets[0]).toEqual({ id: 'ph-missed', size: 's', w: 3, h: 3 });
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeVisible();
  await expect.poll(() => order(page)).toEqual(['ph-missed', 'ph-voicemail', 'ph-calls', 'ph-quality', 'ph-return', 'ph-by-hour']);
});

test('dragging the corner resizes in whole columns and rows, the edge only the width, and Done saves w and h', async ({ page }) => {
  await open(page, [BOARD], 'board-ops');
  await startEditing(page);
  const px = await pitch(page);
  const byHour = tile(page, 'ph-by-hour');
  const before = (await byHour.boundingBox())!;
  const corner = await centre(page.getByRole('button', { name: 'Resize Calls by hour', exact: true }));
  await page.mouse.move(corner.x, corner.y);
  await page.mouse.down();
  await page.mouse.move(corner.x + px * 2 + 6, corner.y + 52 + 4, { steps: 12 });
  await expect(byHour.getByTestId('dash-size')).toHaveText('8 × 7');
  await expect(page.locator('.ab-dx-guides')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/03-resizing.png` });
  await page.mouse.up();
  await expect(byHour.getByTestId('dash-size')).toHaveCount(0);
  expect(await sizeOf(byHour)).toEqual({ w: 8, h: 7 });
  const after = (await byHour.boundingBox())!;
  expect(after.width - before.width).toBeGreaterThan(px * 2 - 4);
  expect(after.height - before.height).toBeGreaterThan(48);

  /* Never past a widget's limits: a figure tile cannot go under two columns. */
  const edge = await centre(tile(page, 'ph-calls').locator('.ab-dx-edge.e'));
  await page.mouse.move(edge.x, edge.y);
  await page.mouse.down();
  await page.mouse.move(edge.x - px * 5, edge.y + 80, { steps: 10 });
  await expect(tile(page, 'ph-calls').getByTestId('dash-size')).toHaveText('2 × 3');
  await page.mouse.move(edge.x + px + 4, edge.y, { steps: 10 });
  await expect(tile(page, 'ph-calls').getByTestId('dash-size')).toHaveText('4 × 3');
  await page.mouse.up();

  /* The chart in the resized tile fills it, without spilling out. */
  const fit = await byHour.evaluate((el) => {
    const svg = el.querySelector('svg.ab-svg');
    const body = el.querySelector('.ab-d-wb') as HTMLElement;
    if (!svg) return { has: false, over: 0, wide: 0 };
    const s = svg.getBoundingClientRect();
    const b = body.getBoundingClientRect();
    return { has: true, over: Math.max(0, s.right - b.right, s.bottom - b.bottom), wide: s.width / b.width };
  });
  if (fit.has) {
    expect(fit.over).toBeLessThanOrEqual(1);
    expect(fit.wide).toBeGreaterThan(0.8);
  }

  const save = waitForSave(page);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  const board = savedBoard(await save, 'board-ops');
  expect(board.widgets.find((x: { id: string }) => x.id === 'ph-by-hour')).toEqual({ id: 'ph-by-hour', size: 'm', w: 8, h: 7 });
  expect(board.widgets.find((x: { id: string }) => x.id === 'ph-calls')).toEqual({ id: 'ph-calls', size: 's', w: 4, h: 3 });
});

test('keyboard: Space lifts, arrows move, Space drops; the corner resizes with the arrows', async ({ page }) => {
  await open(page, [BOARD], 'board-ops');
  await startEditing(page);
  const status = page.getByTestId('dash-edit-status');
  await page.getByRole('button', { name: 'Move Calls logged', exact: true }).focus();
  await page.keyboard.press('Space');
  await page.waitForTimeout(150);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(250);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(250);
  await expect(status).toHaveText(/Calls logged moved to position 3 of 6/);
  await page.keyboard.press('Space');
  await expect.poll(() => order(page)).toEqual(['ph-missed', 'ph-voicemail', 'ph-calls', 'ph-quality', 'ph-by-hour', 'ph-return']);
  await expect(page.locator('.ab-dx-overlay')).toHaveCount(0);

  /* Escape puts a lifted widget back. */
  await page.getByRole('button', { name: 'Move Call quality', exact: true }).focus();
  await page.keyboard.press('Space');
  await page.waitForTimeout(150);
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(250);
  await expect.poll(() => order(page)).toEqual(['ph-missed', 'ph-voicemail', 'ph-quality', 'ph-calls', 'ph-by-hour', 'ph-return']);
  await page.keyboard.press('Escape');
  await expect.poll(() => order(page)).toEqual(['ph-missed', 'ph-voicemail', 'ph-calls', 'ph-quality', 'ph-by-hour', 'ph-return']);

  const corner = page.getByRole('button', { name: 'Resize Voicemails', exact: true });
  await corner.focus();
  await expect(tile(page, 'ph-voicemail').getByTestId('dash-size')).toHaveText('3 × 3');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await expect(tile(page, 'ph-voicemail').getByTestId('dash-size')).toHaveText('4 × 4');
  await expect(status).toHaveText(/Voicemails: 4 columns wide, 4 rows tall/);
  for (let i = 0; i < 4; i += 1) await page.keyboard.press('ArrowLeft');
  await expect(tile(page, 'ph-voicemail').getByTestId('dash-size')).toHaveText('2 × 4');
  await expect(status).toHaveText(/already at its narrowest/);
  await page.keyboard.press('ArrowRight');

  const save = waitForSave(page);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  const board = savedBoard(await save, 'board-ops');
  expect(board.widgets.map((x: { id: string }) => x.id)).toEqual(['ph-missed', 'ph-voicemail', 'ph-calls', 'ph-quality', 'ph-by-hour', 'ph-return']);
  expect(board.widgets[1]).toEqual({ id: 'ph-voicemail', size: 's', w: 3, h: 4 });
});

test('Cancel puts every move and resize back and saves nothing', async ({ page }) => {
  await open(page, [BOARD], 'board-ops');
  const saves: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/update-user-setting')) saves.push(r.url());
  });
  await startEditing(page);
  await page.getByRole('button', { name: 'Move Calls logged', exact: true }).focus();
  await page.keyboard.press('Space');
  await page.waitForTimeout(150);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(250);
  await page.keyboard.press('Space');
  await page.getByRole('button', { name: 'Resize Calls by hour', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  expect(await sizeOf(tile(page, 'ph-by-hour'))).toEqual({ w: 8, h: 6 });
  await page.getByRole('button', { name: 'Remove Call quality', exact: true }).click();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect.poll(() => order(page)).toEqual(BOARD.widgets.map((x) => x.id));
  expect(await sizeOf(tile(page, 'ph-by-hour'))).toEqual({ w: 6, h: 6 });
  expect(saves).toEqual([]);
});

test('a board saved with S / M / L only loads at 3 / 6 / 12 columns, and its next save adds w and h', async ({ page }) => {
  await open(page, [OLD_BOARD], 'board-old');
  expect(await order(page)).toEqual(['ph-calls', 'ph-by-hour', 'ph-latest']);
  expect(await sizeOf(tile(page, 'ph-calls'))).toEqual({ w: 3, h: 3 });
  expect(await sizeOf(tile(page, 'ph-by-hour'))).toEqual({ w: 6, h: 6 });
  expect(await sizeOf(tile(page, 'ph-latest'))).toEqual({ w: 12, h: 7 });
  const gridW = await page.locator('.ab-dx-grid').evaluate((el) => el.clientWidth);
  const col = (gridW - 11 * 12) / 12;
  const width = async (id: string) => (await tile(page, id).boundingBox())!.width;
  expect(Math.abs((await width('ph-calls')) - (col * 3 + 24))).toBeLessThan(3);
  expect(Math.abs((await width('ph-by-hour')) - (col * 6 + 60))).toBeLessThan(3);
  expect(Math.abs((await width('ph-latest')) - gridW)).toBeLessThan(3);
  await noSidewaysScroll(page, 'old board');

  await startEditing(page);
  const save = waitForSave(page);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  const board = savedBoard(await save, 'board-old');
  expect(board.widgets).toEqual([
    { id: 'ph-calls', size: 's', w: 3, h: 3 },
    { id: 'ph-by-hour', size: 'm', w: 6, h: 6 },
    { id: 'ph-latest', size: 'l', w: 12, h: 7 },
  ]);
});

test('no sideways scroll at 1366 × 768, even with a widget at full width, and dark mode draws from the tokens', async ({ page }) => {
  await open(page, [BOARD], 'board-ops', 'dark');
  await noSidewaysScroll(page, 'view');
  await startEditing(page);
  const corner = page.getByRole('button', { name: 'Resize Missed calls to return', exact: true });
  await corner.focus();
  for (let i = 0; i < 8; i += 1) await page.keyboard.press('ArrowRight');
  expect((await sizeOf(tile(page, 'ph-return'))).w).toBe(12);
  await noSidewaysScroll(page, 'edit, full width');
  await page.screenshot({ path: `${SHOTS}/04-edit-mode-dark.png` });
  const from = await centre(page.getByRole('button', { name: 'Move Missed calls', exact: true }));
  const target = await centre(tile(page, 'ph-quality'));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 10, from.y, { steps: 3 });
  await page.mouse.move(target.x + 30, target.y + 10, { steps: 14 });
  await page.screenshot({ path: `${SHOTS}/05-mid-drag-dark.png` });
  await page.mouse.up();
  const bg = await page.evaluate(() => getComputedStyle(document.querySelector('.ab-dx-tile')!).backgroundColor);
  expect(bg).not.toBe('rgb(255, 255, 255)');
});

test('a narrow window stacks the widgets one per row and turns resizing off, saying so', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 900 });
  await open(page, [BOARD], 'board-ops');
  await expect(page.locator('.ab-dx-grid')).toHaveAttribute('data-layout', 'stack');
  const gridW = await page.locator('.ab-dx-grid').evaluate((el) => el.clientWidth);
  for (const id of BOARD.widgets.map((x) => x.id)) {
    expect(Math.abs((await tile(page, id).boundingBox())!.width - gridW), `${id} is full width`).toBeLessThan(3);
  }
  await noSidewaysScroll(page, 'narrow view');
  await startEditing(page);
  await expect(page.getByText(/Your window is narrow, so widgets are shown one per row and resizing is off/)).toBeVisible();
  await expect(page.locator('.ab-dx-corner, .ab-dx-edge')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Move Calls logged', exact: true })).toBeVisible();
  await noSidewaysScroll(page, 'narrow edit');
  await page.screenshot({ path: `${SHOTS}/06-narrow-edit.png`, fullPage: false });
});
