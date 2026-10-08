import { test, expect, type Page, type Locator } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { OTHER_UUID } from '../support/api-mock';
import { openDrawer, updateRequest, tab, SAM_UUID, SUPERVISOR_ROLE_UUID, SAM_DID } from './edit-fixtures';

/* Admin › People › edit-person drawer (pencil on a row). Each test is one audit
   row; run against the build before the fixes and after them. Mocked API:
   these prove what the screen sends and shows, not what the server does. */

const SHOTS = process.env.SHOTS_DIR || '';
const WHEN = process.env.WHEN || 'run';
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}-${WHEN}.png`) });
};

const TABS = ['Basic Information', 'Settings & Permissions', 'Media', 'Skills', 'Profile fields', 'Call Rules'];

const activeTab = (drawer: Locator) => drawer.locator('[role="tab"][aria-selected="true"]');
const saveBtn = (drawer: Locator) => drawer.getByRole('button', { name: /Save changes|Saving/ });

async function editFirstName(drawer: Locator, value: string) {
  const input = drawer.locator('input[name="basic.first_name"]');
  await input.fill(value);
}

/* Opens the Call Rules step by walking Next; the rail is the thing under test
   in E2, so other tests reach the step the same way a person would. */
async function gotoCallRules(page: Page, drawer: Locator) {
  await tab(drawer, 'Call Rules').click();
  await expect(activeTab(drawer)).toContainText('Call Rules', { timeout: 5_000 });
}

/* Opens the first react-select inside `container` from the keyboard. */
async function openFirstSelect(page: Page, container: Locator) {
  const input = container.locator('input[role="combobox"]').first();
  await input.focus();
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(300);
  if (await page.getByText('Send to Voicemail').count() < 2) {
    const box = await input.evaluate((el) => {
      let node: HTMLElement | null = el as HTMLElement;
      for (let i = 0; i < 6 && node; i += 1) {
        const r = node.getBoundingClientRect();
        if (r.width > 120 && r.height > 24) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        node = node.parentElement;
      }
      return null;
    });
    if (box) await page.mouse.click(box.x, box.y);
    await page.waitForTimeout(300);
  }
}

const nextBtn = (drawer: Locator) => drawer.locator('.mcm-formfoot').getByRole('button', { name: 'Next', exact: true });

test.use({ viewport: { width: 1366, height: 625 } });

test.describe('People edit drawer', () => {
  test('E1 Save changes sends POST /api/user/update/<uuid> with the edited first name', async ({ page }) => {
    const { drawer } = await openDrawer(page, 'Grace Hopper');
    await editFirstName(drawer, 'Gracie');
    const req = updateRequest(page, OTHER_UUID);
    await saveBtn(drawer).click();
    const body = (await req).postDataJSON();
    expect(body.first_name).toBe('Gracie');
    expect(body.last_name).toBe('Hopper');
  });

  test('E1 Save changes stays off until something has changed', async ({ page }) => {
    const { drawer } = await openDrawer(page, 'Grace Hopper');
    await expect(saveBtn(drawer)).toBeDisabled();
    await editFirstName(drawer, 'Gracie');
    await expect(saveBtn(drawer)).toBeEnabled();
  });

  test('E2 the Call Rules tab opens from Basic Information', async ({ page }) => {
    const { drawer } = await openDrawer(page, 'Grace Hopper');
    await tab(drawer, 'Call Rules').click();
    await expect(activeTab(drawer)).toContainText('Call Rules', { timeout: 5_000 });
    await expect(drawer.getByText('Forward All Calls').first()).toBeVisible();
  });

  test('E2 Next walks through all six steps', async ({ page }) => {
    const { drawer } = await openDrawer(page, 'Grace Hopper');
    const seen: string[] = [(await activeTab(drawer).innerText()).replace(/\s+/g, ' ')];
    for (let i = 0; i < 5; i += 1) {
      await nextBtn(drawer).click();
      await page.waitForTimeout(500);
      seen.push((await activeTab(drawer).innerText()).replace(/\s+/g, ' '));
    }
    TABS.forEach((name, i) => expect(seen[i]).toContain(name));
  });

  test('E3 Cancel with unsaved edits asks before discarding', async ({ page }) => {
    const { drawer } = await openDrawer(page, 'Grace Hopper');
    await editFirstName(drawer, 'Gracie');
    await drawer.getByRole('button', { name: 'Cancel' }).last().click();
    const ask = page.getByRole('alertdialog').or(page.getByRole('dialog')).filter({ hasText: 'Discard your changes?' });
    await expect(ask).toBeVisible({ timeout: 4_000 });
    await ask.getByRole('button', { name: 'Keep editing' }).click();
    await expect(drawer.locator('input[name="basic.first_name"]')).toHaveValue('Gracie');
  });

  test('E3 the drawer X with unsaved edits asks, and Discard puts the record back', async ({ page }) => {
    const { drawer } = await openDrawer(page, 'Grace Hopper');
    await editFirstName(drawer, 'Gracie');
    await drawer.locator(':scope > button[aria-label="Close"]').click();
    const ask = page.getByRole('alertdialog').or(page.getByRole('dialog')).filter({ hasText: 'Discard your changes?' });
    await expect(ask).toBeVisible({ timeout: 4_000 });
    await ask.getByRole('button', { name: 'Discard' }).click();
    await page.getByRole('button', { name: 'Edit Grace Hopper' }).click();
    await expect(drawer.locator('input[name="basic.first_name"]')).toHaveValue('Grace');
  });

  test('E4 parts that save on their own button say so', async ({ page }) => {
    const { drawer } = await openDrawer(page, 'Grace Hopper');
    await shot(page, 'E4');
    await expect(drawer.getByText('Saves on its own').first()).toBeVisible();
    await tab(drawer, 'Skills').click();
    await expect(drawer.getByText('Saves on its own').first()).toBeVisible();
  });

  test('E5 job title is sent with the save', async ({ page }) => {
    const { drawer } = await openDrawer(page, 'Grace Hopper');
    await drawer.getByPlaceholder('e.g. Support Team Lead').fill('Night lead');
    const req = updateRequest(page, OTHER_UUID);
    await saveBtn(drawer).click();
    expect((await req).postDataJSON().job_title).toBe('Night lead');
  });

  test('E7 saving a new extension refreshes the list and the drawer header', async ({ page }) => {
    const { drawer, calls } = await openDrawer(page, 'Grace Hopper');
    const before = calls.filter((c) => c.path.endsWith('/api/user/list')).length;
    await drawer.locator('#person-extension').fill('1250');
    await drawer.getByRole('button', { name: 'Save extension' }).click();
    await expect(page.getByText('Extension saved as 1250.').first()).toBeVisible();
    await expect(drawer.locator('.mcm-personhead-meta')).toContainText('Ext 1250');
    await expect.poll(() => calls.filter((c) => c.path.endsWith('/api/user/list')).length).toBeGreaterThan(before);
    /* The extension saved itself; it is not an unsaved change. */
    await expect(saveBtn(drawer)).toBeDisabled();
  });

  test('E9 Change location is off with a plain note, and the save sends no site_uuid', async ({ page }) => {
    const { drawer } = await openDrawer(page, 'Grace Hopper');
    await shot(page, 'E9');
    await expect(drawer.getByRole('button', { name: 'Change', exact: true })).toBeDisabled();
    await expect(drawer.getByText('Moving people between locations is coming soon.')).toBeVisible();
    await editFirstName(drawer, 'Gracie');
    const req = updateRequest(page, OTHER_UUID);
    await saveBtn(drawer).click();
    expect('site_uuid' in (await req).postDataJSON()).toBe(false);
  });

  test('E10 a built-in role the label list did not know is sent as role_uuid', async ({ page }) => {
    const { drawer } = await openDrawer(page, 'Sam Super');
    await editFirstName(drawer, 'Samuel');
    const req = updateRequest(page, SAM_UUID);
    await saveBtn(drawer).click();
    const body = (await req).postDataJSON();
    expect(body.role_uuid).toBe(SUPERVISOR_ROLE_UUID);
    expect(body.custom_role_uuid).toBeUndefined();
  });

  test('E11 after-hours action offers Announcement and Group as not yet', async ({ page }) => {
    const { drawer } = await openDrawer(page, 'Grace Hopper');
    await tab(drawer, 'Settings & Permissions').click();
    await expect(activeTab(drawer)).toContainText('Settings', { timeout: 5_000 });
    const hoursRow = drawer
      .locator('div', { has: page.getByText('Business Hours', { exact: true }) })
      .filter({ has: page.getByRole('button', { name: 'Select', exact: true }) })
      .last();
    await hoursRow.scrollIntoViewIfNeeded();
    await hoursRow.getByRole('button', { name: 'Select', exact: true }).click();
    const modal = page.getByRole('dialog').last();
    await expect(modal).toBeVisible();
    await modal.locator('#weekly').click();
    await page.waitForTimeout(500);
    const picker = modal.getByTestId('legacy-closed-hours-picker');
    await picker.scrollIntoViewIfNeeded();
    await openFirstSelect(page, picker);
    await shot(page, 'E11');
    await expect(page.getByText('Play an Announcement — not yet')).toBeVisible();
    await expect(page.getByText('Forward to Group — not yet')).toBeVisible();
    await expect(page.getByText('Forward to Call Queue — not yet')).toHaveCount(0);
  });

  test('E12 greetings are part of the save', async ({ page }) => {
    const { drawer } = await openDrawer(page, 'Grace Hopper');
    await editFirstName(drawer, 'Gracie');
    const req = updateRequest(page, OTHER_UUID);
    await saveBtn(drawer).click();
    const body = (await req).postDataJSON();
    expect(body.greetings?.voicemail?.value).toBe('mine.wav');
    expect(body.greetings?.voicemail?.enabled).toBe(true);
  });

  test('E13 Save skills refreshes that person\'s skills only', async ({ page }) => {
    const { drawer, calls } = await openDrawer(page, 'Grace Hopper');
    await tab(drawer, 'Skills').click();
    await expect(drawer.getByText('Spanish')).toBeVisible();
    /* Queries the drawer has open that have nothing to do with skills. */
    const unrelated = () =>
      calls.filter((c) => /\/api\/(user\/role\/list|user\/roles|site\/list|tenant\/user\/company-settings\/list)$/.test(c.path)).length;
    const unrelatedBefore = unrelated();
    const getBefore = calls.filter((c) => c.path.endsWith('/api/campaign/skills/user/get')).length;
    await drawer.getByRole('slider', { name: 'Billing rating' }).locator('span[aria-hidden="true"]').nth(1).click();
    const set = page.waitForRequest((r) => r.url().includes('/api/campaign/skills/user/set'));
    await drawer.getByRole('button', { name: 'Save skills' }).click();
    await set;
    await expect.poll(() => calls.filter((c) => c.path.endsWith('/api/campaign/skills/user/get')).length).toBeGreaterThan(getBefore);
    await page.waitForTimeout(1500);
    expect(unrelated()).toBe(unrelatedBefore);
  });

  test('E14 Save profile fields sends POST /api/user/update/<uuid>, not /undefined', async ({ page }) => {
    const { drawer } = await openDrawer(page, 'Grace Hopper');
    await tab(drawer, 'Profile fields').click();
    await drawer.locator('#pf-f-cost').fill('CC-9000');
    const req = page.waitForRequest((r) => r.method() === 'POST' && r.url().includes('/api/user/update/'), { timeout: 6_000 });
    await drawer.getByRole('button', { name: 'Save profile fields' }).click();
    const sent = await req;
    expect(sent.url()).toContain(`/api/user/update/${OTHER_UUID}`);
    expect(sent.postDataJSON().settings.company_profile_fields.values['f-cost']).toBe('CC-9000');
  });

  test('E15 Forward All Calls offers Announcement and Group as not yet', async ({ page }) => {
    const { drawer } = await openDrawer(page, 'Grace Hopper');
    await gotoCallRules(page, drawer);
    await drawer.locator('#forwardCall').click();
    await openFirstSelect(page, drawer.locator('.mcm-rule-b').first());
    await shot(page, 'E15');
    await expect(page.getByText('Play an Announcement — not yet')).toBeVisible();
    await expect(page.getByText('Forward to Group — not yet')).toBeVisible();
    await expect(page.getByText('Forward to Call Queue — not yet')).toHaveCount(0);
    await shot(page, 'E15');
  });

  test('E16 When already on a call is sent with the save', async ({ page }) => {
    const { drawer } = await openDrawer(page, 'Sam Super');
    await gotoCallRules(page, drawer);
    await expect(drawer.getByText('When Already On A Call').first()).toBeVisible();
    await tab(drawer, 'Basic Information').click();
    await editFirstName(drawer, 'Samuel');
    const req = updateRequest(page, SAM_UUID);
    await saveBtn(drawer).click();
    const body = (await req).postDataJSON();
    expect(body.call_forwarding.busy_action.enabled).toBe(true);
    expect(body.call_forwarding.busy_action.type).toBe('VOICEMAIL');
  });

  test('E17 device ring times are sent as whole seconds, never an object', async ({ page }) => {
    const { drawer } = await openDrawer(page, 'Sam Super');
    await editFirstName(drawer, 'Samuel');
    const req = updateRequest(page, SAM_UUID);
    await saveBtn(drawer).click();
    const rows = (await req).postDataJSON().call_forwarding.incoming_calls.device_options as any[];
    expect(rows.length).toBeGreaterThan(0);
    rows.forEach((row) => expect(typeof row.timeout === 'object').toBe(false));
    const web = rows.find((row) => row.type === 'web');
    expect(String(web.timeout)).toBe('15');
    rows.forEach((row) => expect(String(row.timeout)).toMatch(/^\d+$/));
  });

  test('E18 the after-ring action offers outside number, queue and menu', async ({ page }) => {
    const { drawer } = await openDrawer(page, 'Grace Hopper');
    await gotoCallRules(page, drawer);
    await drawer.getByText('Incoming Calls').first().click();
    const failure = drawer
      .locator('div', { has: page.getByText('If Busy / Unanswered / Unreachable') })
      .filter({ has: page.locator('input[role="combobox"]') })
      .last();
    await failure.scrollIntoViewIfNeeded();
    await openFirstSelect(page, failure);
    await shot(page, 'E18');
    await expect(page.getByText('Forward to External Number', { exact: true })).toBeVisible();
    await expect(page.getByText('Forward to Call Queue', { exact: true })).toBeVisible();
    await expect(page.getByText('Forward to IVR', { exact: true })).toBeVisible();
    await expect(page.getByText('Play an Announcement — not yet')).toBeVisible();
  });

  test('E19 Do Not Disturb has a switch that shows the stored value and saves', async ({ page }) => {
    const { drawer } = await openDrawer(page, 'Sam Super');
    await gotoCallRules(page, drawer);
    const dnd = drawer.locator('#doNotDisturb');
    await dnd.scrollIntoViewIfNeeded();
    await shot(page, 'E19');
    await expect(dnd).toHaveAttribute('aria-checked', 'true');
    await dnd.click();
    const req = updateRequest(page, SAM_UUID);
    await saveBtn(drawer).click();
    expect((await req).postDataJSON().call_forwarding.dnd).toBe(false);
  });

  test('E20 the chosen Default Caller ID is sent as the outgoing caller_id', async ({ page }) => {
    const { drawer } = await openDrawer(page, 'Sam Super');
    await editFirstName(drawer, 'Samuel');
    const req = updateRequest(page, SAM_UUID);
    await saveBtn(drawer).click();
    const body = (await req).postDataJSON();
    expect(body.call_forwarding.outgoing_calls.default_caller_id).toBe(SAM_DID);
    expect(body.caller_id).toBe(`+${SAM_DID}`);
  });

  test('E21 no dead "Add Coworker" control', async ({ page }) => {
    const { drawer } = await openDrawer(page, 'Grace Hopper');
    await gotoCallRules(page, drawer);
    await drawer.getByText('Incoming Calls').first().click();
    await expect(drawer.getByText('Add Coworker')).toHaveCount(0);
  });

  test('E23 the outside number row is sent with its number', async ({ page }) => {
    const { drawer } = await openDrawer(page, 'Sam Super');
    await editFirstName(drawer, 'Samuel');
    const req = updateRequest(page, SAM_UUID);
    await saveBtn(drawer).click();
    const rows = (await req).postDataJSON().call_forwarding.incoming_calls.device_options as any[];
    const pstn = rows.find((row) => row.type === 'pstn');
    expect(pstn.number).toBe('447700900555');
    expect(pstn.status).toBe(true);
  });

  test('E24 a person with no rules defaults to their own extension, not the admin\'s', async ({ page }) => {
    const { drawer } = await openDrawer(page, 'Grace Hopper');
    await editFirstName(drawer, 'Gracie');
    const req = updateRequest(page, OTHER_UUID);
    await saveBtn(drawer).click();
    const cf = (await req).postDataJSON().call_forwarding;
    expect(cf.forward_calls.value).toBe('1002');
    expect(cf.incoming_calls.failure_action.value).toBe('1002');
  });

  test('U9 a step with a problem says what is wrong when you press Next', async ({ page }) => {
    const { drawer } = await openDrawer(page, 'Grace Hopper');
    await editFirstName(drawer, '');
    await nextBtn(drawer).click();
    await page.waitForTimeout(600);
    await shot(page, 'U9');
    await expect(drawer.getByRole('alert').filter({ hasText: 'First name is required' })).toBeVisible({ timeout: 4_000 });
    await expect(activeTab(drawer)).toContainText('Basic Information');
  });
});

for (const vp of [
  { key: '1366x625', width: 1366, height: 625, mobile: false },
  { key: '1280x600', width: 1280, height: 600, mobile: false },
  { key: '390x664', width: 390, height: 664, mobile: true },
]) {
  test.describe(`viewport ${vp.key}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.mobile, hasTouch: vp.mobile });

    test(`U8 ${vp.key} Save changes and Cancel sit inside the viewport; tabs are labelled`, async ({ page }) => {
      const { drawer } = await openDrawer(page, 'Grace Hopper');
      await editFirstName(drawer, 'Gracie');
      await page.waitForTimeout(400);
      await shot(page, `U8-${vp.key}`);
      for (const btn of [saveBtn(drawer), drawer.getByRole('button', { name: 'Cancel' }).last()]) {
        const box = await btn.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.y).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(vp.width + 1);
        expect(box!.y + box!.height).toBeLessThanOrEqual(vp.height + 1);
      }
      for (const name of TABS) {
        const label = await tab(drawer, name).first().evaluate((el) => el.getAttribute('aria-label') || (el as HTMLElement).innerText);
        expect(label).toContain(name);
      }
    });
  });
}
