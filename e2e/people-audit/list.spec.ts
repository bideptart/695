import { test, expect, type Page, type Locator } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import {
  openPeople,
  toasts,
  ME_UUID,
  OTHER_UUID,
  KATHERINE_UUID,
  BARBARA_UUID,
  AGENT_PERMISSION_UUID,
} from './list-fixtures';
import { AGENT_ROLE_UUID } from '../support/api-mock';

/* Admin › People, list area: one test per audit row. Run unchanged against
   the build before the fixes and the build after them. Mocked API only, so a
   row that also needs the backend is proven here for its frontend half. */

const SHOTS = process.env.SHOTS_DIR || '';
const SHOT_TAG = process.env.SHOT_TAG || 'run';
const shot = async (page: Page, row: string) => {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${row}-${SHOT_TAG}.png`) });
};

const DESKTOP = { width: 1366, height: 625 };
test.use({ viewport: DESKTOP, deviceScaleFactor: 1 });

const rowOf = (page: Page, name: string) => page.locator('tbody tr', { hasText: name }).first();
const visibleNames = (page: Page) =>
  page.locator('tbody tr').evaluateAll((trs) =>
    trs.map((tr) => (tr.querySelector('td .font-medium')?.textContent || '').trim()).filter(Boolean),
  );

async function openMenu(page: Page, name: string) {
  const trigger = page.getByRole('button', { name: `Actions for ${name}` });
  await trigger.scrollIntoViewIfNeeded();
  await trigger.click();
  return page.getByRole('menu');
}

async function inViewport(locator: Locator) {
  return locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.top >= -1 && r.left >= -1 && r.bottom <= window.innerHeight + 1 && r.right <= window.innerWidth + 1;
  });
}

/* ---------------------------------------------------------------- L1 */
test('L1 a non-administrator gets no Export CSV and no Edit on other people', async ({ page }) => {
  await openPeople(page, { myRole: 'AGENT' });
  await expect(page.getByRole('button', { name: 'Edit Ada Lovelace' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export CSV' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Edit Grace Hopper' })).toHaveCount(0);
});

/* ---------------------------------------------------------------- L2 */
test('L2 the list is not re-fetched every 2 seconds (at most 1 /api/user/list in 10 s idle)', async ({ page }) => {
  const mock = await openPeople(page);
  await page.waitForTimeout(3000);
  const start = Date.now();
  await page.waitForTimeout(10_000);
  const listCalls = mock.count('/api/user/list', (c) => c.at >= start);
  const stateCalls = mock.count('/api/person/state', (c) => c.at >= start);
  test.info().annotations.push({ type: 'counts', description: `user/list=${listCalls} person/state=${stateCalls} in 10 s` });
  expect(listCalls).toBeLessThanOrEqual(1);
  expect(stateCalls).toBeLessThanOrEqual(1);
});

test('L2 an action refreshes the list straight away', async ({ page }) => {
  const mock = await openPeople(page);
  await page.waitForTimeout(2500);
  const menu = await openMenu(page, 'Grace Hopper');
  await menu.getByRole('menuitem', { name: 'Suspend' }).click();
  const before = mock.count('/api/user/list');
  await page.getByRole('button', { name: /^(Yes|Confirm|Suspend|Ok|Yes, suspend)$/i }).last().click();
  await expect.poll(() => mock.count('/api/user/list') - before, { timeout: 4000 }).toBeGreaterThan(0);
});

/* ---------------------------------------------------------------- L3 */
test('L3 Last signed in shows the real date, not "Never", and the filter works', async ({ page }) => {
  await openPeople(page);
  const grace = rowOf(page, 'Grace Hopper');
  await expect(grace).toContainText('30 Sep');
  await expect(grace).not.toContainText('Never');
  await page.locator('select[aria-label="Last signed in"]').selectOption('today');
  await expect.poll(() => visibleNames(page)).toEqual(['Ada Lovelace']);
});

/* ---------------------------------------------------------------- L4 */
test('L4 the Location filter shows only that location\'s people', async ({ page }) => {
  await openPeople(page);
  await page.locator('select[aria-label="Location"]').selectOption({ label: 'Remote (US East)' });
  await page.waitForTimeout(1500);
  const names = await visibleNames(page);
  expect(names.sort()).toEqual(['Adele Goldberg', 'Dennis Ritchie', 'Frances Allen', 'Guido van Rossum', 'Katherine Johnson', 'Sophie Wilson', 'Tim Berners-Lee']);
});

/* ---------------------------------------------------------------- L5 */
test('L5 a person turned off by the plan reads "Off: plan inactive" and offers no Reactivate', async ({ page }) => {
  await openPeople(page);
  const olive = rowOf(page, 'Olive Planoff');
  await expect(olive).toContainText('Off: plan inactive');
  const menu = await openMenu(page, 'Olive Planoff');
  await expect(menu.getByRole('menuitem', { name: 'Reactivate' })).toHaveCount(0);
});

/* ---------------------------------------------------------------- L8 */
test('L8 a Group filter narrows the list to that group', async ({ page }) => {
  await openPeople(page);
  const groupSelect = page.locator('select[aria-label="Group"]');
  await expect(groupSelect).toHaveCount(1);
  await groupSelect.selectOption({ label: 'Sales' });
  await expect.poll(async () => (await visibleNames(page)).sort()).toEqual(['Grace Hopper', 'Katherine Johnson']);
});

/* ---------------------------------------------------------------- L9 */
test('L9 clicking the Person heading sorts by name', async ({ page }) => {
  await openPeople(page);
  const th = page.locator('thead th', { hasText: 'Person' }).first();
  const button = th.locator('button');
  if (await button.count()) await button.click(); else await th.click();
  await page.waitForTimeout(300);
  const names = await visibleNames(page);
  const sorted = [...names].sort((a, b) => a.localeCompare(b));
  expect(names).toEqual(sorted);
  await expect(page.locator('thead th', { hasText: 'Person' }).first()).toHaveAttribute('aria-sort', 'ascending');
});

/* ---------------------------------------------------------------- L10 */
test('L10 a company of more than 200 people is listed in full', async ({ page }) => {
  /* 25 in the base roster (4 of them invited) plus 206 more: 227 active, 231 in all. */
  await openPeople(page, { extraPeople: 206 });
  await expect(page.getByRole('tab', { name: /^Active/ })).toContainText('227', { timeout: 20_000 });
});

/* ---------------------------------------------------------------- L11 */
test('L11 the Removed count updates after a removal', async ({ page }) => {
  await openPeople(page);
  await expect(page.getByRole('tab', { name: /^Removed/ })).toContainText('0');
  const menu = await openMenu(page, 'Grace Hopper');
  await menu.getByRole('menuitem', { name: /Remove/ }).click();
  await page.getByRole('button', { name: /^(Yes|Confirm|Remove|Ok|Yes, remove)$/i }).last().click();
  await expect(page.getByRole('tab', { name: /^Removed/ })).toContainText('1', { timeout: 5000 });
});

test('L11 expired invites are counted from the search, and "Showing" leaves the Removed tab', async ({ page }) => {
  await openPeople(page);
  await page.getByPlaceholder('Search name, e-mail, extension').fill('Grace');
  await expect.poll(() => visibleNames(page), { timeout: 5000 }).toEqual(['Grace Hopper']);
  await expect(page.getByText(/\d+ expired/)).toHaveCount(0);
  await page.getByRole('tab', { name: /^Removed/ }).click();
  await expect(page.getByText(/^Showing$/)).toHaveCount(0);
});

/* ---------------------------------------------------------------- L12 */
test('L12 Export CSV carries every number and no "—" placeholders', async ({ page }) => {
  await openPeople(page);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()]);
  const file = await download.path();
  const csv = fs.readFileSync(String(file), 'utf8');
  const graceLine = csv.split(/\r\n/).find((line) => line.includes('Grace Hopper')) || '';
  expect(graceLine).toContain('+12135550101 +13105550144');
  expect(csv).not.toContain('"—"');
});

/* ---------------------------------------------------------------- L13 */
test('L13 Resend says so when the e-mail did not go', async ({ page }) => {
  await openPeople(page, { resendNoMail: true });
  await page.getByRole('tab', { name: /^Pending/ }).click();
  await rowOf(page, 'Linus Torvalds').getByRole('button', { name: 'Resend' }).click();
  await expect.poll(() => toasts(page)).toContainEqual(expect.stringMatching(/could not be sent/));
  expect(await toasts(page)).not.toContainEqual(expect.stringMatching(/Invite sent again/));
});

test('L13 a refused resend shows one message, and expired invites can be re-sent together', async ({ page }) => {
  await openPeople(page, { resendRefused: 'Please wait a minute before sending another link.' });
  await page.getByRole('tab', { name: /^Pending/ }).click();
  await expect(page.getByRole('button', { name: /Re-invite all expired/ })).toBeVisible();
  await rowOf(page, 'Linus Torvalds').getByRole('button', { name: 'Resend' }).click();
  await page.waitForTimeout(1500);
  const shown = (await toasts(page)).filter((t) => t.includes('Please wait a minute'));
  expect(shown).toHaveLength(1);
});

/* ---------------------------------------------------------------- L15 */
test('L15 changing one person\'s role refreshes the list', async ({ page }) => {
  const mock = await openPeople(page);
  await page.waitForTimeout(2500);
  const menu = await openMenu(page, 'Grace Hopper');
  await menu.getByRole('menuitem', { name: 'Change role' }).click();
  const dialog = page.getByRole('dialog').filter({ hasText: 'Change role' });
  await dialog.getByText('Supervisor', { exact: true }).first().click();
  const before = mock.count('/api/user/list');
  /* The prototype's dialog asks once more before it sends ("Change role", then
     "Yes, change role"); the request and the refresh are the same. */
  await dialog.getByRole('button', { name: 'Change role', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Yes, change role' }).click();
  await expect.poll(() => mock.count('/api/user/list') - before, { timeout: 4000 }).toBeGreaterThan(0);
});

/* ---------------------------------------------------------------- L16 */
async function bulkChangeRole(page: Page, people: string[]) {
  for (const name of people) await page.getByRole('checkbox', { name: `Select ${name}` }).check();
  await page.getByRole('button', { name: 'Change role', exact: true }).click();
  const select = page.getByLabel('New role');
  const value = await select.evaluate((el) => {
    const option = Array.from((el as HTMLSelectElement).options).find((o) => /^agent$/i.test(o.text.trim()));
    return option?.value || '';
  });
  await select.selectOption(value);
  return value;
}

test('L16 bulk Change role sends the built-in role\'s role_uuid', async ({ page }) => {
  const mock = await openPeople(page);
  await bulkChangeRole(page, ['Grace Hopper', 'Katherine Johnson']);
  const request = page.waitForRequest((r) => r.url().endsWith('/api/user/assign-role-bulk-users'));
  await page.getByRole('button', { name: 'Apply' }).click();
  const body = (await request).postDataJSON();
  expect(body.role_uuid).toBe(AGENT_ROLE_UUID);
  expect(body.role_uuid).not.toBe(AGENT_PERMISSION_UUID);
  expect([...body.users].sort()).toEqual([OTHER_UUID, KATHERINE_UUID].sort());
  await expect.poll(() => toasts(page)).toContainEqual(expect.stringMatching(/^2 done\.$/));
  void mock;
});

test('L16 one refusal names only that person and the rest are still changed', async ({ page }) => {
  const mock = await openPeople(page, { roleRefused: KATHERINE_UUID });
  await bulkChangeRole(page, ['Grace Hopper', 'Katherine Johnson']);
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect.poll(() => toasts(page)).toContainEqual(expect.stringMatching(/1 done; not done for Katherine Johnson/));
  const last = mock.calls.filter((c) => c.url.endsWith('/api/user/assign-role-bulk-users')).pop();
  expect(last?.body?.users).toEqual([OTHER_UUID]);
  const final = (await toasts(page)).pop() || '';
  expect(final).not.toContain('Grace Hopper');
});

/* ---------------------------------------------------------------- L17 */
test('L17 a group admin is not offered Suspend, Remove or Change role', async ({ page }) => {
  await openPeople(page, { myRole: 'SUB-ADMIN' });
  const menu = await openMenu(page, 'Grace Hopper');
  await expect(menu.getByRole('menuitem', { name: 'Sign out everywhere' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Suspend' })).toHaveCount(0);
  await expect(menu.getByRole('menuitem', { name: /Remove/ })).toHaveCount(0);
  await expect(menu.getByRole('menuitem', { name: 'Change role' })).toHaveCount(0);
});

/* ---------------------------------------------------------------- L20 */
test('L20 bulk Suspend reports once, in the summary, without a toast per failure', async ({ page }) => {
  await openPeople(page, { suspendRefused: [BARBARA_UUID] });
  await page.getByRole('checkbox', { name: 'Select Grace Hopper' }).check();
  await page.getByRole('checkbox', { name: 'Select Barbara Liskov' }).check();
  await page.getByRole('button', { name: 'Suspend', exact: true }).click();
  await page.getByRole('button', { name: 'Yes, suspend' }).click();
  await expect.poll(() => toasts(page)).toContainEqual(expect.stringMatching(/1 done; not done for Barbara Liskov/));
  const all = await toasts(page);
  expect(all.filter((t) => t === 'You cannot suspend this person.')).toHaveLength(0);
});

/* ---------------------------------------------------------------- L21 */
test('L21 Restore is disabled once the window has passed, and hidden from a group admin', async ({ page }) => {
  const removed = [
    { uuid: 'gone-1', first: 'Recent', last: 'Leaver', restoreUntil: new Date(Date.now() + 40 * 3600_000).toISOString() },
    { uuid: 'gone-2', first: 'Old', last: 'Leaver', restoreUntil: new Date(Date.now() - 3600_000).toISOString() },
  ];
  await openPeople(page, { removed });
  await page.getByRole('tab', { name: /^Removed/ }).click();
  await expect(page.getByRole('button', { name: 'Restore Recent Leaver' })).toBeEnabled();
  await expect(rowOf(page, 'Old Leaver').getByRole('button')).toBeDisabled();
  await shot(page, 'L21');

  const second = await page.context().newPage();
  await openPeople(second, { removed, myRole: 'SUB-ADMIN' });
  await second.getByRole('tab', { name: /^Removed/ }).click();
  await expect(second.getByText('Recent Leaver')).toBeVisible();
  await expect(second.getByRole('button', { name: /^Restore/ })).toHaveCount(0);
});

/* ---------------------------------------------------------------- L22 */
test('L22 Reserved numbers lists only truly free numbers and labels released ones honestly', async ({ page }) => {
  const mock = await openPeople(page);
  await page.getByRole('tab', { name: /^Reserved numbers/ }).click();
  await expect(page.getByText('+13235550177')).toBeVisible();
  await expect(page.getByText('+12135103420')).toHaveCount(0);
  await expect(rowOf(page, '+14155550199')).toContainText(/not for sale/i);
  const released = mock.calls.find((c) => c.url.endsWith('/api/did/released-number-listing'));
  expect(released?.query || '').toContain('limit=');
});

/* ---------------------------------------------------------------- L23 */
test('L23 a failed load says so, with Try again, and no error toast', async ({ page }) => {
  await openPeople(page, { listFails: true });
  await expect(page.getByText(/Couldn.t load people/)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(page.getByText('Nobody matches these filters.')).toHaveCount(0);
  expect((await toasts(page)).filter((t) => t.includes('unavailable'))).toHaveLength(0);
});

/* ---------------------------------------------------------------- L24 */
test('L24 a location admin is offered actions only for people at their location', async ({ page }) => {
  await openPeople(page, { myRole: 'MANAGER', mySite: 'site-1' });
  await expect(page.getByRole('button', { name: 'Actions for Grace Hopper' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Actions for Katherine Johnson' })).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: 'Select Katherine Johnson' })).toBeDisabled();
});

/* ---------------------------------------------------------------- L26 */
test('L26 clicking a person opens them, with a link that survives a reload', async ({ page }) => {
  await openPeople(page);
  await rowOf(page, 'Grace Hopper').getByText('Grace Hopper', { exact: true }).click();
  const drawer = page.locator('#drawer-example');
  await expect(drawer.getByRole('tab').first()).toBeVisible({ timeout: 20_000 });
  expect(page.url()).toContain(`person=${OTHER_UUID}`);
  await page.reload();
  await expect(page.locator('#drawer-example').getByRole('tab').first()).toBeVisible({ timeout: 30_000 });
});

/* ---------------------------------------------------------------- L27 */
test('L27 the unused legacy-list.tsx is gone from the source', async () => {
  const root = process.env.SRC_ROOT || process.cwd();
  expect(fs.existsSync(path.join(root, 'src/pages/admin-settings/people/legacy-list.tsx'))).toBe(false);
});

/* ---------------------------------------------------------------- U1 */
async function rowsFullyVisible(page: Page) {
  return page.locator('tbody tr').evaluateAll((trs) =>
    trs.filter((tr) => { const r = tr.getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight; }).length,
  );
}
async function scrollList(page: Page, by: number) {
  await page.locator('tbody tr').nth(3).evaluate((el, dy) => {
    let node: HTMLElement | null = el.parentElement;
    while (node && !(node.scrollHeight > node.clientHeight + 2 && /(auto|scroll)/.test(getComputedStyle(node).overflowY))) node = node.parentElement;
    (node || document.scrollingElement || document.documentElement).scrollBy(0, dy);
  }, by);
  await page.waitForTimeout(300);
}

for (const vp of [{ w: 1366, h: 625, min: 6 }, { w: 1280, h: 600, min: 5 }]) {
  test(`U1 at ${vp.w}x${vp.h} at least ${vp.min} people show and the header row stays in view`, async ({ page }) => {
    await page.setViewportSize({ width: vp.w, height: vp.h });
    await openPeople(page);
    await page.waitForTimeout(800);
    if (vp.w === 1366) await shot(page, 'U1');
    expect(await rowsFullyVisible(page)).toBeGreaterThanOrEqual(vp.min);
    await scrollList(page, 500);
    const th = page.locator('thead th', { hasText: 'Person' }).first();
    expect(await inViewport(th)).toBe(true);
    await expect(page.getByText('Admin hub', { exact: false }).first()).toBeInViewport();
  });
}

/* ---------------------------------------------------------------- U2 */
test('U2 the Add people label is readable on its button', async ({ page }) => {
  await openPeople(page);
  const ratio = await page.getByRole('button', { name: 'Add people' }).evaluate((el) => {
    const parse = (c: string) => (c.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
    const lum = (rgb: number[]) => {
      const [r, g, b] = rgb.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const cs = getComputedStyle(el);
    const a = lum(parse(cs.color)); const b = lum(parse(cs.backgroundColor));
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
  expect(ratio).toBeGreaterThanOrEqual(4.5);
});

/* ---------------------------------------------------------------- U3 */
test('U3 the search box shows its magnifier', async ({ page }) => {
  await openPeople(page);
  const input = page.getByPlaceholder('Search name, e-mail, extension');
  const onTop = await input.evaluate((el) => {
    const svg = el.closest('.relative')?.parentElement?.querySelector('svg') || el.parentElement?.parentElement?.querySelector('svg') || null;
    const candidates = svg ? [svg] : Array.from(document.querySelectorAll('svg')).filter((s) => {
      const r = s.getBoundingClientRect(); const ir = el.getBoundingClientRect();
      return r.left >= ir.left - 2 && r.right <= ir.left + 40 && r.top >= ir.top - 2 && r.bottom <= ir.bottom + 2;
    });
    return candidates.some((s) => {
      const r = s.getBoundingClientRect();
      if (!r.width) return false;
      /* Hit-testing skips pointer-events:none, so let the icon be hit: what
         answers is then whatever is painted on top at that spot. */
      for (let n: Element | null = s; n && n !== el.parentElement?.parentElement?.parentElement; n = n.parentElement) (n as HTMLElement).style.pointerEvents = 'auto';
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!hit && (hit === s || s.contains(hit) || hit.contains(s));
    });
  });
  expect(onTop).toBe(true);
});

/* ---------------------------------------------------------------- U4 */
test('U4 no bare "—" for a missing group or an unknown status', async ({ page }) => {
  await openPeople(page);
  const dennis = rowOf(page, 'Dennis Ritchie');
  await expect(dennis).toContainText('Status unknown');
  const lone = await page.locator('tbody tr td div').evaluateAll((divs) => divs.filter((d) => (d.textContent || '').trim() === '—').length);
  expect(lone).toBe(0);
});

/* ---------------------------------------------------------------- U5 */
/* Changed 10 Oct 2026 at the owner's request: long values used to be cut to
   one line with the rest on hover; now they wrap and show in full. */
test('U5 a long role, name and e-mail show in full, wrapping instead of being cut short', async ({ page }) => {
  await openPeople(page);
  const row = rowOf(page, 'Konstantinopoulou');
  const chip = row.locator('td').nth(2).locator('span').first();
  await expect(chip).toContainText('Sales team lead (EMEA night shift, weekend cover)');
  await expect(chip).toHaveAttribute('title', 'Sales team lead (EMEA night shift, weekend cover)');
  const clipped = (loc: ReturnType<typeof row.locator>) =>
    loc.evaluate((el) => el.scrollWidth > el.clientWidth + 1 || getComputedStyle(el).textOverflow === 'ellipsis');
  expect(await clipped(chip)).toBe(false);
  const email = row.getByText(/maximiliana\.konstantinopoulou/).first();
  await expect(email).toContainText('maximiliana.konstantinopoulou-vanderbilt@international-subsidiary-holdings.example.invalid');
  expect(await clipped(email)).toBe(false);
  const name = row.getByText('Maximiliana-Alexandrovna Konstantinopoulou-Vanderbilt').first();
  expect(await clipped(name)).toBe(false);
});

/* ---------------------------------------------------------------- U6 */
test('U6 on a phone the page does not scroll sideways and the tabs and filters fit', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await openPeople(page);
  await page.waitForTimeout(800);
  await shot(page, 'U6');
  const pageWide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(pageWide).toBe(false);
  /* The Role filter used to run off the right edge. */
  const role = page.locator('select[aria-label="Role"]');
  if (await role.isVisible()) {
    const box = (await role.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(390);
  }
  /* The last tab is reachable: inside the screen, or in a tab bar that scrolls. */
  const tablist = page.getByRole('tablist').first();
  const last = page.getByRole('tab', { name: /Reserved numbers/ });
  const reachable = await last.evaluate((el, list) => {
    const r = el.getBoundingClientRect();
    if (r.right <= window.innerWidth + 1) return true;
    const l = list as HTMLElement;
    return /(auto|scroll)/.test(getComputedStyle(l).overflowX) && l.scrollWidth > l.clientWidth;
  }, await tablist.elementHandle());
  expect(reachable).toBe(true);
  /* Each person's actions sit on one line. */
  const more = page.getByRole('button', { name: 'Actions for Grace Hopper' });
  expect((await more.boundingBox())!.height).toBeLessThanOrEqual(30);
});

/* ---------------------------------------------------------------- U7 */
test('U7 the drawer names the person once, as typed, and leaves the Admin hub menu uncovered', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await openPeople(page);
  await page.getByRole('button', { name: 'Edit Maximiliana-Alexandrovna Konstantinopoulou-Vanderbilt' }).click();
  const drawer = page.locator('#drawer-example');
  await expect(drawer.getByRole('tab').first()).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(800);
  await shot(page, 'U7');
  await expect(drawer.getByText(/Maximiliana-alexandrovna/)).toHaveCount(0);
  const left = (await drawer.boundingBox())!.x;
  expect(left).toBeGreaterThanOrEqual(256);
});

/* ---------------------------------------------------------------- U10 */
for (const vp of [{ w: 1366, h: 625 }, { w: 1280, h: 600 }]) {
  test(`U10 at ${vp.w}x${vp.h} the Change role window keeps Save in view with 12 roles`, async ({ page }) => {
    await page.setViewportSize({ width: vp.w, height: vp.h });
    await openPeople(page, { manyRoles: true });
    const menu = await openMenu(page, 'Grace Hopper');
    await menu.getByRole('menuitem', { name: 'Change role' }).click();
    const dialog = page.getByRole('dialog').filter({ hasText: 'Change role' });
    await dialog.getByText('Read-only auditor').waitFor();
    await page.waitForTimeout(500);
    if (vp.w === 1366) await shot(page, 'U10');
    /* The dialog's primary button reads "Change role" now (the prototype's
       wording); it is the one that must stay in view. */
    const save = dialog.getByRole('button', { name: 'Change role', exact: true });
    expect(await inViewport(save)).toBe(true);
    expect(await inViewport(dialog.getByRole('button', { name: 'Cancel' }))).toBe(true);
  });
}

void ME_UUID;
