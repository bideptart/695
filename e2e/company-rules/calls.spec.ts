import { test, expect, type Page } from '@playwright/test';
import { mockApi, signedIn } from '../support/api-mock';
import { SEED_SECTIONS, bodyFor, seedCompany } from './cra-seed';

/* Phone rules, Greetings and Ringing & voicemail on the owner's prototype
   (12 Oct 2026). The regression net is the request body: every expected body
   below was captured from the screens as they were BEFORE the conversion,
   saved with their own Save buttons, and is asserted unchanged now that the
   header's one "Save settings" sends them. */

const S = SEED_SECTIONS;

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
});

const open = async (page: Page, path: string) => {
  await mockApi(page);
  const saves = await seedCompany(page);
  await signedIn(page);
  await page.goto(`/admin-settings/company/${path}`);
  return saves;
};

const headerSave = (page: Page) => page.getByRole('button', { name: 'Save settings', exact: true });
const unsaved = (page: Page) => page.getByRole('button', { name: /Unsaved changes/ });
const section = (page: Page, id: string) => page.locator(`[data-setting="${id}"]`).first();

/* The four sections the Phone rules form saves alongside the one a test edits. */
const untouchedRules = (saves: any[]) => {
  expect(bodyFor(saves, 'operational_hours')).toEqual({
    section: 'operational_hours',
    settings: S.operational_hours.settings,
    version: 2,
  });
  expect(bodyFor(saves, 'display_number')).toEqual({
    section: 'display_number',
    settings: S.display_number.settings,
    version: 1,
  });
  expect(bodyFor(saves, 'transcription')).toEqual({ section: 'transcription', settings: { enabled: false }, version: 1 });
  expect(bodyFor(saves, 'ai_call_monitoring')).toEqual({
    section: 'ai_call_monitoring',
    settings: { enabled: false },
    version: 1,
  });
};

test('phone rules: locking call recording sends the same five sections as before', async ({ page }) => {
  const saves = await open(page, 'phone-rules');
  await expect(headerSave(page)).toBeDisabled();

  const rec = section(page, 'recording');
  await rec.getByRole('button', { name: 'Company control' }).click();
  await rec.getByRole('switch', { name: 'Lock it' }).click();

  await expect(unsaved(page)).toBeVisible();
  /* The prototype's warning, said before saving. */
  await expect(page.getByText('Check before you save').first()).toBeVisible();
  await headerSave(page).click();

  await expect.poll(() => saves.length, { timeout: 15_000 }).toBe(5);
  expect(saves.map((s) => s.section)).toEqual([
    'operational_hours',
    'recording',
    'display_number',
    'transcription',
    'ai_call_monitoring',
  ]);
  expect(bodyFor(saves, 'recording')).toEqual({
    section: 'recording',
    settings: { ...S.recording.settings, apply: false, locked: true, override: false },
    version: 2,
  });
  untouchedRules(saves);
  await expect(headerSave(page)).toBeDisabled();
  await expect(unsaved(page)).toHaveCount(0);
});

test('phone rules: "Give this to everyone" asks who it applies to, inside the header save', async ({ page }) => {
  const saves = await open(page, 'phone-rules');
  const rec = section(page, 'recording');
  await rec.getByRole('button', { name: 'Company control' }).click();
  await rec.getByRole('switch', { name: 'Give this to everyone' }).click();

  /* Cancel: nothing is sent and the edit stays. */
  await headerSave(page).click();
  const ask = page.getByRole('dialog').filter({ hasText: 'Who does this apply to?' });
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'Cancel' }).click();
  await expect(ask).toBeHidden();
  expect(saves.length).toBe(0);
  await expect(unsaved(page)).toBeVisible();

  /* Save: the same body the old screen sent. */
  await headerSave(page).click();
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: /^Save/ }).click();
  await expect.poll(() => saves.length, { timeout: 15_000 }).toBe(5);
  expect(bodyFor(saves, 'recording')).toEqual({
    section: 'recording',
    settings: { ...S.recording.settings, apply: true, locked: false, override: true },
    version: 2,
  });
  untouchedRules(saves);
});

test('phone rules: the recording mode writes what the old recording dialog wrote', async ({ page }) => {
  const saves = await open(page, 'phone-rules');
  await page.getByRole('radio', { name: /Record calls automatically/ }).check();
  await page.getByLabel('Direction recorded').selectOption('incoming');
  await headerSave(page).click();
  await expect.poll(() => saves.length, { timeout: 15_000 }).toBe(5);
  expect(bodyFor(saves, 'recording').settings).toEqual({
    automatic: {
      enabled: true,
      value: 'incoming',
      label: 'Incoming',
      recording_on: 'ad98d65d-fcf8-4d4d-bc77-ee1426c34333.mp3',
    },
    on_demand: S.recording.settings.on_demand,
  });
});

test('phone rules: a caller ID change with no value is stopped, with the reason on screen', async ({ page }) => {
  const saves = await open(page, 'phone-rules');
  await page.getByLabel('How the number is changed').selectOption('P');
  await expect(unsaved(page)).toBeVisible();
  await headerSave(page).click();
  await expect(section(page, 'caller-id').getByRole('alert').first()).toContainText('Enter the value');
  await page.waitForTimeout(500);
  expect(saves.length).toBe(0);

  await page.getByLabel(/Add a prefix/).fill('99');
  await headerSave(page).click();
  await expect.poll(() => saves.length, { timeout: 15_000 }).toBe(5);
  expect(bodyFor(saves, 'display_number').settings).toEqual({
    incoming: { label: 'Yes', value: true },
    masking: { type: 'P', label: 'Prefix', value: '99' },
    show_number_if_blocked: 'NO',
  });
});

test('phone rules: opening hours that close before they open block the save', async ({ page }) => {
  const saves = await open(page, 'phone-rules');
  const hours = section(page, 'hours');
  await expect(hours.getByRole('radio', { name: 'Weekdays' })).toHaveAttribute('aria-checked', 'true');
  await hours.getByLabel('Closes at (weekdays)').fill('08:00');
  await headerSave(page).click();
  await expect(hours.getByRole('alert').first()).toBeVisible();
  await page.waitForTimeout(500);
  expect(saves.length).toBe(0);
});

test('phone rules: Discard puts the form back', async ({ page }) => {
  const saves = await open(page, 'phone-rules');
  const auto = page.getByRole('radio', { name: /Record calls automatically/ });
  await auto.check();
  await expect(unsaved(page)).toBeVisible();
  await page.getByRole('button', { name: 'Discard', exact: true }).click();
  await expect(page.getByRole('radio', { name: /Nothing is recorded/ })).toBeChecked();
  await expect(headerSave(page)).toBeDisabled();
  expect(saves.length).toBe(0);
});

test('greetings: switching a greeting off sends the same body as before', async ({ page }) => {
  const saves = await open(page, 'greetings');
  const card = section(page, 'greeting-voicemail');
  const sw = card.getByRole('switch', { name: 'Voicemail message on or off' });
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await sw.click();
  await expect(unsaved(page)).toBeVisible();
  await headerSave(page).click();
  await expect.poll(() => saves.length, { timeout: 15_000 }).toBe(1);
  expect(saves[0]).toEqual({
    section: 'greetings',
    settings: {
      welcome_greeting: { enabled: false, label: 'Select', value: '' },
      voicemail: { enabled: false, override: false },
      ring_tone: { enabled: false, label: 'Select', value: '' },
      on_hold_music: { enabled: false, label: 'Select', value: '' },
    },
    version: 3,
  });
});

test('greetings: a greeting switched on with no recording cannot be saved', async ({ page }) => {
  const saves = await open(page, 'greetings');
  await section(page, 'greeting-welcome').getByRole('switch', { name: 'Welcome message on or off' }).click();
  /* Switching on opens the recording chooser, as in the prototype. */
  const chooser = page.getByRole('dialog', { name: /Choose recording — Welcome message/ });
  await expect(chooser).toBeVisible();
  await chooser.getByRole('button', { name: 'Cancel' }).click();
  await expect(section(page, 'greeting-welcome').getByRole('alert')).toContainText('Choose a recording');
  await headerSave(page).click();
  await page.waitForTimeout(500);
  expect(saves.length).toBe(0);
});

test('ringing: voicemail to text sends the same two sections as before', async ({ page }) => {
  const saves = await open(page, 'voicemail');
  await page.getByRole('switch', { name: /^Voicemail to text/ }).click();
  await headerSave(page).click();
  await expect.poll(() => saves.length, { timeout: 15_000 }).toBe(2);
  expect(bodyFor(saves, 'voicemail_pin')).toEqual({
    section: 'voicemail_pin',
    settings: { value: '', users: [], voicemail_to_text: 'YES', override: false },
    version: 4,
  });
  expect(bodyFor(saves, 'voicemail_notify')).toEqual({
    section: 'voicemail_notify',
    settings: { enabled: false, send_to: 'person', address: '', attach_audio: false, override: false },
  });
});

test('ringing: the ring time save sends the same body as before', async ({ page }) => {
  const saves = await open(page, 'voicemail');
  await page.getByRole('switch', { name: 'Use this for people added from now on' }).click();
  await page.getByLabel('Default ring time').selectOption('45');
  await expect(page.getByText('45 seconds', { exact: true })).toBeVisible();
  await headerSave(page).click();
  await expect.poll(() => saves.length, { timeout: 15_000 }).toBe(1);
  const body = bodyFor(saves, 'company_ring_time');
  expect(body).toMatchObject({
    section: 'company_ring_time',
    settings: { version: 1, seconds: 45, apply_to_new_people: false },
    version: 5,
  });
  expect(Object.keys(body.settings).sort()).toEqual(['apply_to_new_people', 'seconds', 'updated_at', 'version']);
});

test('ringing: two edited parts are both saved by one Save settings', async ({ page }) => {
  const saves = await open(page, 'voicemail');
  await page.getByLabel('Default ring time').selectOption('20');
  await page.getByRole('switch', { name: /^Voicemail to text/ }).click();
  await unsaved(page).click();
  const drawer = page.getByRole('dialog', { name: 'Review changes' });
  await expect(drawer.getByText('Default ring time')).toBeVisible();
  await expect(drawer.getByText('Voicemail to text')).toBeVisible();
  await drawer.getByRole('button', { name: 'Save settings' }).click();
  await expect.poll(() => saves.length, { timeout: 15_000 }).toBe(3);
  expect(bodyFor(saves, 'company_ring_time').settings.seconds).toBe(20);
  expect(bodyFor(saves, 'voicemail_pin').settings.voicemail_to_text).toBe('YES');
});
