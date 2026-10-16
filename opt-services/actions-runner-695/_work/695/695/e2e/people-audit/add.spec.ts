import { test, expect, type Locator, type Page } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { OTHER_UUID } from '../support/api-mock';
import {
  addFree,
  continueBtn,
  fillPerson,
  inViewport,
  openPeople,
  openWizard,
  payWithSavedCard,
  stepTwoLede,
} from './add-fixtures';

/* People audit, area "add": Admin › People → Add people and its number steps.
   Every test is named after its audit row. Run against the develop build
   (before) and the fixed build (after); mocks prove the browser's side only. */

const SHOTS = process.env.SHOTS_DIR || '';
const PHASE = process.env.PHASE || 'run';
const shot = async (page: Page, row: string) => {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${row}-${PHASE}.png`) });
};

test.use({ viewport: { width: 1366, height: 625 }, deviceScaleFactor: 1 });

const KATHERINE = { first: 'Katherine', last: 'McNulty', email: 'katherine@example.invalid', ext: '1402' };
const ALAN = { first: 'Alan', last: 'Kay', email: 'alan.kay@example.invalid', ext: '1403' };

/* A react-select box found by the text of its label. */
const selectIn = (scope: Locator, label: string) =>
  scope
    .locator(
      `xpath=.//label[starts-with(normalize-space(.), "${label}")]/ancestor::div[.//div[contains(concat(" ", normalize-space(@class), " "), " selectBox ")]][1]//div[contains(concat(" ", normalize-space(@class), " "), " selectBox ")]//input`,
    )
    .first();

async function choose(page: Page, scope: Locator, label: string, typed: string, option: string | RegExp = typed) {
  const input = selectIn(scope, label);
  await input.click({ force: true });
  await input.fill(typed);
  await page.locator('[id*="-option-"]').filter({ hasText: option }).first().click({ timeout: 8_000 });
  await page.waitForTimeout(300);
}

const countValue = (dialog: Locator) => dialog.getByRole('spinbutton', { name: 'Number of people' });

async function goToPerson(dialog: Locator, n: number) {
  /* One pill per person now (the prototype's), each a "Go to <name>" button. */
  await dialog.getByRole('button', { name: /^Go to / }).nth(n - 1).click();
}

async function twoPeople(page: Page, dialog: Locator) {
  await dialog.getByRole('button', { name: 'Add another person' }).click();
  await goToPerson(dialog, 1);
  await fillPerson(dialog, KATHERINE);
  await goToPerson(dialog, 2);
  await fillPerson(dialog, ALAN);
  await page.waitForTimeout(900);
}

/** After a free add, the way to the carrier purchase window in either build. */
async function openBuyDialog(page: Page) {
  await page.getByRole('button', { name: /Assign (a number|numbers) now/ }).click();
  /* The fixed build shows your own numbers first; the carrier window is one click on. */
  const instead = page.getByRole('button', { name: /^Get new numbers$/ }).first();
  const opened = await instead
    .waitFor({ timeout: 6_000 })
    .then(() => true)
    .catch(() => false);
  if (opened) await instead.click();
  const buy = page.getByRole('dialog').filter({ hasText: /Assign (Number|a number|numbers) to/ }).last();
  await buy.waitFor({ timeout: 10_000 });
  await page.waitForTimeout(500);
  return buy;
}

const itemFor = (scope: Locator, name: string) =>
  scope.locator('div[class*="bg-ucass-primary-200"]').filter({ hasText: name }).first();

/** Country → State → (Area code) → first prefix → the first number. */
async function pickCarrierNumber(page: Page, item: Locator, country: 'United States' | 'United Kingdom', nth = 1) {
  await choose(page, item, 'Country', country.split(' ')[1], country);
  if (country === 'United States') {
    await choose(page, item, 'State', 'Calif', 'California');
    await choose(page, item, 'Area Code', '213', '213555');
  } else {
    await choose(page, item, 'State', 'Lond', 'London');
  }
  await item.getByText(country === 'United States' ? 'Los Angeles (213)' : 'London (20)').waitFor({ timeout: 8_000 });
  await item.getByRole('radio').first().click();
  await item.getByRole('radio').nth(nth).waitFor({ timeout: 8_000 });
  await item.getByRole('radio').nth(nth).click();
}

/* ------------------------------------------------------------------ step 1 */

test('W1 a 30th location named "7" can be picked and is sent as site_uuid', async ({ page }) => {
  const { api, dialog } = await openWizard(page, { manySites: true });
  const loc = dialog.locator('.mcm-invite-loc input[role="combobox"]');
  await loc.click();
  await loc.fill('7');
  await page.locator('[id*="-option-"]').filter({ hasText: /^7$/ }).first().click({ timeout: 6_000 });
  await fillPerson(dialog, KATHERINE);
  await page.waitForTimeout(900);
  await addFree(page, dialog);
  await expect.poll(() => api.count('/api/user/add-member')).toBe(1);
  expect(api.bodies('/api/user/add-member')[0].site_uuid).toBe('site-30');
});

test('W2 a plan with no seat cap set lets + add people (no negative seat count)', async ({ page }) => {
  const { dialog } = await openWizard(page, { planCap: null });
  const plus = dialog.getByRole('button', { name: 'Add another person' });
  for (let i = 0; i < 3; i += 1) await plus.click();
  await expect(countValue(dialog)).toHaveValue('4');
  await expect(page.getByText(/up to -\d+/)).toHaveCount(0);
});

test('W2 a trial company cannot submit even the first person', async ({ page }) => {
  const { api, dialog } = await openWizard(page, { trial: true });
  await fillPerson(dialog, KATHERINE);
  await page.waitForTimeout(900);
  await continueBtn(dialog).click({ timeout: 3_000 }).catch(() => undefined);
  await page.waitForTimeout(800);
  await expect(stepTwoLede(dialog)).toHaveCount(0);
  await expect(dialog.getByText(/trial plan/i).first()).toBeVisible();
  expect(api.count('/api/user/add-member')).toBe(0);
});

test('W3 CSV import obeys the trial rule like the + button', async ({ page }) => {
  const { dialog } = await openWizard(page, { trial: true });
  const csv = ['first_name,last_name,email,phone,role', ...Array.from({ length: 5 }, (_, i) => `P${i},Person,p${i}@example.invalid,,`)].join('\n');
  await dialog.locator('input[type="file"]').setInputFiles({ name: 'people.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.waitForTimeout(800);
  await expect(countValue(dialog)).toHaveValue('1');
});

test('W4 first name stops at 20 characters, the server limit', async ({ page }) => {
  const { api, dialog } = await openWizard(page);
  const long = 'Bartholomewssssssssssss'.slice(0, 25).padEnd(25, 'x');
  await fillPerson(dialog, { ...KATHERINE, first: long });
  await expect(dialog.locator('input[placeholder="First name"]').first()).toHaveValue(long.slice(0, 20));
  await page.waitForTimeout(900);
  await addFree(page, dialog);
  await expect.poll(() => api.count('/api/user/add-member')).toBe(1);
  expect(String(api.bodies('/api/user/add-member')[0].users[0].first_name).length).toBeLessThanOrEqual(20);
});

test('W5 an email of 55 characters (server allows 60) is accepted', async ({ page }) => {
  const { dialog } = await openWizard(page);
  const email = `${'a'.repeat(55 - '@example.invalid'.length)}@example.invalid`;
  expect(email.length).toBe(55);
  await fillPerson(dialog, { ...KATHERINE, email });
  await page.waitForTimeout(900);
  await continueBtn(dialog).click();
  await expect(stepTwoLede(dialog)).toBeVisible();
});

test('W5 each row gets its own email check (a second row does not cancel the first)', async ({ page }) => {
  const { api, dialog } = await openWizard(page);
  await dialog.getByRole('button', { name: 'Add another person' }).click();
  await goToPerson(dialog, 1);
  await dialog.locator('input[placeholder="name@company.com"]:visible').fill('row.one@example.invalid');
  await goToPerson(dialog, 2);
  await dialog.locator('input[placeholder="name@company.com"]:visible').fill('row.two@example.invalid');
  await page.waitForTimeout(1500);
  const checked = api.bodies('/api/user/validate').filter((b) => b?.type === 'email').map((b) => b.value);
  expect(checked).toContain('row.one@example.invalid');
  expect(checked).toContain('row.two@example.invalid');
});

test('W6 extension 0123 is refused in the form and the box holds 4 digits', async ({ page }) => {
  const { dialog } = await openWizard(page);
  const ext = dialog.locator('input[placeholder="Extension"]').first();
  await ext.fill('12345');
  await expect(ext).toHaveValue('1234');
  await fillPerson(dialog, { ...KATHERINE, ext: '0123' });
  await page.waitForTimeout(900);
  await continueBtn(dialog).click({ timeout: 3_000 }).catch(() => undefined);
  await page.waitForTimeout(600);
  await expect(stepTwoLede(dialog)).toHaveCount(0);
  await expect(dialog.getByText(/1000 to 9999/)).toBeVisible();
});

test('W7 an address held by somebody removed recently is caught with a Restore hint', async ({ page }) => {
  const { dialog } = await openWizard(page);
  await fillPerson(dialog, { ...KATHERINE, email: 'rita.removed@example.invalid' });
  await page.waitForTimeout(900);
  await expect(dialog.getByText(/Restore them from the Removed tab/).first()).toBeVisible();
  await expect(continueBtn(dialog)).toBeDisabled();
});

test('W7 a server refusal on a field survives trying to move on and coming Back', async ({ page }) => {
  const { dialog } = await openWizard(page, { takenEmails: ['taken@example.invalid'] });
  await fillPerson(dialog, { ...KATHERINE, email: 'taken@example.invalid' });
  const refusal = dialog.getByText(/cannot be used for a new person here/).first();
  await expect(refusal).toBeVisible({ timeout: 6_000 });
  await dialog.getByRole('button', { name: /Setup options/ }).click();
  await page.waitForTimeout(600);
  if (await stepTwoLede(dialog).isVisible().catch(() => false)) {
    await dialog.getByRole('button', { name: 'Back' }).click();
    await page.waitForTimeout(600);
  }
  await expect(refusal).toBeVisible();
  await expect(continueBtn(dialog)).toBeDisabled();
});

test('W10 seat line shows free and adding from the plan detail (unchanged)', async ({ page }) => {
  const { dialog } = await openWizard(page);
  await expect(dialog.getByText('8 free')).toBeVisible();
  await expect(dialog.getByText('1 adding')).toBeVisible();
});

test('W27 phone box starts on the location\'s country (Head office, GB)', async ({ page }) => {
  const { dialog } = await openWizard(page);
  await expect(dialog.locator('.react-tel-input input').first()).toHaveValue(/^\+44/);
});

/* ------------------------------------------------------------- money step */

test('W11 a failed price quote shows an error, never $0 due today', async ({ page }) => {
  const { dialog } = await openWizard(page, { paid: true, tax: 'fail' });
  await fillPerson(dialog, KATHERINE);
  await page.waitForTimeout(900);
  await continueBtn(dialog).click();
  await expect(dialog.getByText(/could not work out the price/i).first()).toBeVisible({ timeout: 8_000 });
  await expect(dialog.getByText(/\$0(\.00)?\s*USD/)).toHaveCount(0);
});

test('W11 the next period starts on the plan expiry date (no day left out)', async ({ page }) => {
  const { dialog } = await openWizard(page, { paid: true, expiryDays: 15 });
  await fillPerson(dialog, KATHERINE);
  await page.waitForTimeout(900);
  const iso = new Date(Date.now() + 15 * 86_400_000).toISOString().slice(0, 10);
  const [y, m, d] = iso.split('-').map(Number);
  const label = new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  await expect(dialog.getByText(new RegExp(`starting ${label}\\b`)).first()).toBeVisible({ timeout: 8_000 });
});

test('W11 the currency is the one the quote came back in', async ({ page }) => {
  const { dialog } = await openWizard(page, { paid: true, taxCurrency: 'eur' });
  await fillPerson(dialog, KATHERINE);
  await expect(dialog.getByText('All amounts in EUR').first()).toBeVisible({ timeout: 8_000 });
});

test('W11 an old amount does not stay on the button while a new quote loads', async ({ page }) => {
  const { dialog } = await openWizard(page, { paid: true, taxDelay: { 1: 5_000 } });
  await dialog.getByRole('button', { name: 'Add another person' }).click();
  await expect(continueBtn(dialog)).toContainText('$27.50', { timeout: 10_000 });
  await dialog.getByRole('button', { name: 'Remove the last person' }).click();
  await page.waitForTimeout(800);
  await expect(continueBtn(dialog)).not.toContainText('$27.50');
});

test('W12 step 2 says people sign in once they accept the invite, and the rule matches the schema', async ({ page }) => {
  const { dialog } = await openWizard(page);
  await fillPerson(dialog, KATHERINE);
  await page.waitForTimeout(900);
  await continueBtn(dialog).click();
  await expect(stepTwoLede(dialog)).toBeVisible();
  await expect(dialog.getByText(/once they accept the invite/).first()).toBeVisible();
  await expect(dialog.getByText(/sign in straight away/)).toHaveCount(0);
  await dialog.getByText('Set one password for everyone').click();
  await expect(dialog.getByText(/12 to 30 characters/).first()).toBeVisible();
  await expect(dialog.getByText(/8 to 30 characters/)).toHaveCount(0);
});

test('W14 3-D Secure retry sends payment_intent_id with status confirmed', async ({ page }) => {
  const { api, dialog } = await openWizard(page, { paid: true, addMember: '3ds' });
  await fillPerson(dialog, KATHERINE);
  await page.waitForTimeout(900);
  await payWithSavedCard(page, dialog);
  await expect.poll(() => api.count('/api/user/add-member'), { timeout: 15_000 }).toBe(2);
  const [first, second] = api.bodies('/api/user/add-member');
  expect(first.payment.payment_method_id).toBe('pm_saved_4242');
  expect(first.payment.status).toBeUndefined();
  expect(second.payment.status).toBe('confirmed');
  expect(second.payment.payment_intent_id).toBe('pi_e2e_3ds');
});

test('W15 a 422 "Payment is required" opens the payment step', async ({ page }) => {
  const { api, dialog } = await openWizard(page, { addMember: 'payment-required' });
  await fillPerson(dialog, KATHERINE);
  await page.waitForTimeout(900);
  await addFree(page, dialog);
  await expect.poll(() => api.count('/api/user/add-member')).toBe(1);
  await expect(dialog.getByRole('button', { name: /^Pay/ }).last()).toBeVisible({ timeout: 10_000 });
});

/* -------------------------------------------------------- after the add */

test('W18 "Assign a number now" after a free add opens your own numbers first', async ({ page }) => {
  const { dialog } = await openWizard(page);
  await fillPerson(dialog, KATHERINE);
  await page.waitForTimeout(900);
  await addFree(page, dialog);
  await page.getByRole('button', { name: /Assign (a number|numbers) now/ }).click();
  await expect(page.getByText('Give them a number')).toBeVisible({ timeout: 8_000 });
  await expect(page.getByRole('button', { name: 'Get a new number instead' })).toBeVisible();
});

test('W19 outside North America no area code is needed; type id, paging and a city are sent', async ({ page }) => {
  const { api, dialog } = await openWizard(page);
  await fillPerson(dialog, KATHERINE);
  await page.waitForTimeout(900);
  await addFree(page, dialog);
  const buy = await openBuyDialog(page);
  const item = itemFor(buy, 'Katherine');
  await choose(page, item, 'Country', 'Kingdom', 'United Kingdom');
  await choose(page, item, 'State', 'Lond', 'London');
  await expect(item.getByText('London (20)')).toBeVisible({ timeout: 8_000 });
  await item.getByRole('radio').first().click();
  await expect(buy.getByRole('button', { name: 'Show more numbers' })).toBeVisible({ timeout: 8_000 });
  await item.getByRole('radio').nth(1).click();
  await buy.getByRole('button', { name: /^Assign/ }).last().click();
  await expect.poll(() => api.count('/api/did/assign-number'), { timeout: 10_000 }).toBe(1);
  const sent = api.bodies('/api/did/assign-number')[0].users[0];
  expect(sent.country).toBe('United Kingdom');
  expect(String(sent.city || '').length).toBeGreaterThan(0);
  const group = api.bodies('/api/didw/group').pop();
  expect(group.group_type_id).toEqual(['gt-local']);
});

test('W19 W20 a partial failure keeps the window open, names who failed and how long the number is held', async ({ page }) => {
  const { dialog } = await openWizard(page, { assignFailFor: ['Alan'] });
  await twoPeople(page, dialog);
  await addFree(page, dialog);
  const buy = await openBuyDialog(page);
  await pickCarrierNumber(page, itemFor(buy, 'Katherine'), 'United States');
  await pickCarrierNumber(page, itemFor(buy, 'Alan'), 'United States', 2);
  await buy.getByRole('button', { name: /^Assign/ }).last().click();
  await page.waitForTimeout(1500);
  await expect(buy).toBeVisible();
  /* Each person's own line, in the words lib/included-number.ts uses: nobody
     refused is said to have a number. */
  await expect(buy.getByText(/Alan Kay was not given a number\. Unable to process DID order/)).toBeVisible();
  await expect(buy.getByText(/held for you until/)).toBeVisible();
});

test('W21 the wizard shows each new seat\'s included number', async ({ page }) => {
  const { api, dialog } = await openWizard(page);
  await fillPerson(dialog, KATHERINE);
  await page.waitForTimeout(900);
  await addFree(page, dialog);
  await page.getByRole('button', { name: /Assign (a number|numbers) now/ }).click();
  await expect(page.getByText(/1 included number left|included number \(1 left\)/).first()).toBeVisible({ timeout: 8_000 });
  expect(api.bodies('/api/didw/entitlement')[0]).toEqual({ user_uuid: 'new-0' });
});

test('W22 after paying, own numbers of any country, the did_type filter key, and Do it later', async ({ page }) => {
  const { api, dialog } = await openWizard(page, { paid: true });
  await fillPerson(dialog, KATHERINE);
  await page.waitForTimeout(900);
  await payWithSavedCard(page, dialog);
  await expect(page.getByText(/Give them a number/)).toBeVisible({ timeout: 15_000 });
  const inventoryBodies = api.bodies('/api/numbers/list').filter((b) => b?.type === 'inventory');
  expect(inventoryBodies.some((b) => JSON.stringify(b?.filter) === JSON.stringify([{ key: 'did_type', value: 'L' }]))).toBe(true);
  await expect(page.getByRole('button', { name: 'Do it later' })).toBeVisible();
  const row = page.locator('.mcm-assign-row').first();
  await choose(page, row, 'Country', 'Kingdom', 'United Kingdom');
  await choose(page, row, 'State', 'Lond', 'London');
  await choose(page, row, 'Number', '7946', '+44 20 7946 0000');
  await page.getByRole('button', { name: /^Assign number$/ }).click();
  await expect.poll(() => api.count('/api/did/assign-did')).toBe(1);
  expect(api.bodies('/api/did/assign-did')[0].did_number).toBe('+442079460000');
});

test('W24 closing after the people exist asks nothing (no false "Discard this invite?")', async ({ page }) => {
  const { dialog } = await openWizard(page, { paid: true });
  await fillPerson(dialog, KATHERINE);
  await page.waitForTimeout(900);
  await payWithSavedCard(page, dialog);
  await expect(page.getByText(/Give them a number/)).toBeVisible({ timeout: 15_000 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);
  await expect(page.getByText('Discard this invite?')).toHaveCount(0);
  await expect(page.getByRole('dialog').filter({ hasText: 'Add people' })).toHaveCount(0);
});

test('W25 the Pending invites list is refreshed straight after an add', async ({ page }) => {
  const { api, dialog } = await openWizard(page);
  await fillPerson(dialog, KATHERINE);
  await page.waitForTimeout(900);
  const before = api.count('/api/invite/pending');
  await addFree(page, dialog);
  await expect.poll(() => api.count('/api/user/add-member')).toBe(1);
  await expect.poll(() => api.count('/api/invite/pending'), { timeout: 3_000 }).toBeGreaterThan(before);
});

test('U13 the success message says how many people were added', async ({ page }) => {
  const { dialog } = await openWizard(page);
  await twoPeople(page, dialog);
  await addFree(page, dialog);
  await expect(page.getByText(/^2 people added\./).first()).toBeVisible({ timeout: 8_000 });
});

/* --------------------------------------------------------- other windows */

test('W23 "Give a number": text search, confirmed Remove forwarding, paged list', async ({ page }) => {
  const api = await openPeople(page);
  await page.getByRole('button', { name: /^Actions for Grace Hopper/ }).click();
  await page.getByRole('menuitem', { name: /Assign a number/ }).click();
  const modal = page.getByRole('dialog').last();
  await modal.waitFor();
  await page.waitForTimeout(1200);
  await shot(page, 'W23');
  await expect(modal.getByText('Give a number')).toBeVisible({ timeout: 8_000 });
  await expect(modal.getByRole('button', { name: /Show more/ })).toBeVisible({ timeout: 8_000 });
  const search = modal.locator('input').first();
  await search.fill('Grace');
  await expect(search).toHaveValue('Grace');
  await expect(modal.getByText('Grace Hopper').last()).toBeVisible();
  await expect(modal.getByRole('button', { name: /Re-assign/ })).toHaveCount(1);
  await expect(modal.getByRole('button', { name: /Remove Forwarding/ })).toHaveCount(0);
  await search.fill('');
  await modal.getByRole('button', { name: /Remove Forwarding/ }).first().click();
  await page.waitForTimeout(500);
  expect(api.count('/api/did/remove-forward-call-actions')).toBe(0);
  await expect(page.getByText('Remove forwarding?')).toBeVisible();
  await page.getByRole('button', { name: 'Remove forwarding' }).last().click();
  await expect.poll(() => api.count('/api/did/remove-forward-call-actions')).toBe(1);
});

test('W26 Groups › person › Assign Number always offers stock or buy', async ({ page }) => {
  await openPeople(page);
  await page.goto(`/department/extension/${OTHER_UUID}`);
  const assign = page.getByRole('button', { name: /Assign Number/ }).first();
  await assign.waitFor({ timeout: 20_000 });
  await assign.click();
  await expect(page.getByText('Choose From Inventory')).toBeVisible({ timeout: 8_000 });
});

/* ---------------------------------------------------------------- layout */

for (const vp of [
  { w: 1366, h: 625 },
  { w: 1280, h: 600 },
  { w: 390, h: 664 },
]) {
  test.describe(`${vp.w}x${vp.h}`, () => {
    test.use({ viewport: { width: vp.w, height: vp.h }, isMobile: vp.w < 500, hasTouch: vp.w < 500 });

    test(`U11 Add people with seats to buy keeps Continue and the form on screen at ${vp.w}x${vp.h}`, async ({ page }) => {
      const { dialog } = await openWizard(page, { paid: true });
      await fillPerson(dialog, KATHERINE);
      await expect(continueBtn(dialog)).toContainText('Save & Continue');
      await page.waitForTimeout(1500);
      if (vp.w === 1366) await shot(page, 'U11');
      expect(await inViewport(page, continueBtn(dialog))).toBe(true);
      expect(await inViewport(page, dialog.locator('input[placeholder="First name"]').first())).toBe(true);
      if (vp.w < 500) await expect(dialog.getByText(/^Step 1 of \d/)).toBeVisible();
    });

    test(`U12 Assign numbers window: title, names as typed, formatted numbers, buttons on screen at ${vp.w}x${vp.h}`, async ({ page }) => {
      const { dialog } = await openWizard(page);
      await twoPeople(page, dialog);
      await addFree(page, dialog);
      const buy = await openBuyDialog(page);
      if (vp.w === 1366) await shot(page, 'U12');
      await expect(buy.getByText('Assign numbers to 2 people')).toBeVisible();
      await expect(buy.getByText(/Katherine McNulty/).first()).toBeVisible();
      const item = itemFor(buy, 'Katherine');
      await choose(page, item, 'Country', 'States', 'United States');
      await choose(page, item, 'State', 'Calif', 'California');
      await choose(page, item, 'Area Code', '213', '213555');
      await item.getByText('Los Angeles (213)').waitFor({ timeout: 8_000 });
      await item.getByRole('radio').first().click();
      await expect(item.getByText('+1 (213) 555-1000')).toBeVisible({ timeout: 8_000 });
      if (vp.w === 1366) await shot(page, 'U12-numbers');
      const assignBtn = buy.getByRole('button', { name: /^Assign/ }).last();
      expect(await inViewport(page, assignBtn)).toBe(true);
    });
  });
}


