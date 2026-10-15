import { test, expect, type Page } from '@playwright/test';
import { mockApi, signedIn, VOICE_NUMBER_ROW } from '../support/api-mock';

/* Company Rules › Emergency address, Holidays, Calling and Messaging, after the
   owner's prototype (12 Oct 2026). The bodies asserted here were captured from
   each section's own Save button before the conversion; the header's one Save
   settings must send exactly the same. */

const SAVE = '/api/tenant/user/company-settings/save';
const LIST = '**/api/tenant/user/company-settings/list';

const STORED_ADDRESS = {
  schema_version: 1,
  address_line_1: '100 Market Street',
  address_line_2: 'Suite 400',
  city: 'San Francisco',
  state: 'CA',
  postal_code: '94105',
  country: 'US',
  callback_number: '+14155550123',
  routed: false,
  acknowledged_not_routed: true,
  updated_at: '2026-09-20T12:00:00.000Z',
};

const HOLIDAY_A = {
  id: 'hol-a',
  title: 'Founders Day',
  from: '2026-11-02',
  to: '2026-11-02',
  repeats_yearly: true,
  source: 'manual',
  open_from: '',
  open_until: '',
};
const HOLIDAY_B = {
  id: 'hol-b',
  title: 'Winter break',
  from: '2026-12-28',
  to: '2026-12-31',
  repeats_yearly: false,
  source: 'manual',
  open_from: '10:00',
  open_until: '14:00',
};

const section = (settings: unknown, version = 4) => ({
  settings,
  version,
  updated_at: '2026-09-20T12:00:00.000Z',
  updated_by_name: 'Priya Nair',
});

/* The company record with something in each of these four sections. Answered
   here rather than in api-mock.ts; saves fall through to its recorder. */
const seedCompany = async (page: Page, extra: Record<string, unknown> = {}) => {
  await page.route(LIST, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        status: true,
        message: 'Success',
        data: {
          result: {
            sections: {
              emergency_address: section(STORED_ADDRESS),
              company_holidays: section({ version: 1, updated_at: '2026-09-20T12:00:00.000Z', items: [HOLIDAY_A, HOLIDAY_B] }),
              company_calling_permissions: section({
                version: 1,
                caller_id: { allow_office_or_group_number: false, allow_hidden: false },
                transfers: { allow_external: true, allow_international: true, allow_outbound_call_external: true },
                ivr_external_forwarding: { allowed: true, domestic_only: false },
                international_calling: { restricted: false, countries: [] },
              }),
              company_messaging: section({
                version: 1,
                sms_mms: { enabled: true },
                unregistered_us_numbers: { outbound_allowed: false },
                help_message: { text: 'Acme: reply STOP to opt out.' },
              }),
              ...extra,
            },
          },
        },
      }),
    }),
  );
};

/* The header's one Save settings. */
const saveAll = async (page: Page) => {
  await page.locator('.cr-head').getByRole('button', { name: 'Save settings' }).click();
};

const open = async (page: Page, path: string, options: Parameters<typeof mockApi>[1] = {}) => {
  const api = await mockApi(page, options);
  await seedCompany(page);
  await signedIn(page);
  await page.goto(`/admin-settings/company/${path}`);
  return api;
};

const bodyFor = (api: Awaited<ReturnType<typeof mockApi>>, name: string) =>
  api.calls.filter((c) => c.url.includes(SAVE) && (c.body as any)?.section === name).pop()?.body as any;

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
});

/* ------------------------------------------------------------- E911 */

test('E911: a changed callback number saves the whole address, acknowledged', async ({ page }) => {
  const api = await open(page, 'emergency-address');
  const callback = page.getByLabel('Emergency callback number');
  await expect(callback).toHaveValue('+14155550123');
  await callback.fill('+1 415 555 0199');
  await expect(page.getByRole('button', { name: /Unsaved changes/ })).toBeVisible();

  /* Not saved until the box is ticked; the message is shown at the box. */
  await saveAll(page);
  await expect(page.getByText('Tick the box to confirm you understand before saving.').first()).toBeVisible();
  expect(api.count(SAVE)).toBe(0);

  await page.getByRole('checkbox', { name: /I understand this address does not route emergency calls/ }).check();
  await saveAll(page);
  await expect.poll(() => api.count(SAVE), { timeout: 15_000 }).toBeGreaterThan(0);
  const body = bodyFor(api, 'emergency_address');
  expect(body).toMatchObject({
    section: 'emergency_address',
    version: 4,
    settings: { ...STORED_ADDRESS, callback_number: '+14155550199', updated_at: expect.any(String) },
  });
  expect(body.settings.updated_at).not.toBe(STORED_ADDRESS.updated_at);
});

test('E911: a bad postal code blocks the save with a message at the field', async ({ page }) => {
  const api = await open(page, 'emergency-address');
  const postal = page.getByLabel('Postal code');
  await expect(postal).toHaveValue('94105');
  await postal.fill('9');
  await page.getByRole('checkbox', { name: /I understand this address/ }).check();
  await saveAll(page);
  await expect(page.getByText('Enter a valid postal code for the selected country').first()).toBeVisible();
  expect(api.count(SAVE)).toBe(0);

  /* Discard puts the stored value back. */
  await page.getByRole('button', { name: 'Discard', exact: true }).click();
  await expect(postal).toHaveValue('94105');
  await expect(page.getByRole('button', { name: 'Save settings' })).toBeDisabled();
});

/* --------------------------------------------------------- Holidays */

test('Holidays: removing one saves the list without it', async ({ page }) => {
  const api = await open(page, 'holidays');
  await expect(page.getByText('Winter break')).toBeVisible();
  await page.getByRole('button', { name: 'Remove Founders Day' }).click();
  await expect(page.getByRole('button', { name: /Unsaved changes/ })).toBeVisible();
  await saveAll(page);
  await expect.poll(() => api.count(SAVE), { timeout: 15_000 }).toBeGreaterThan(0);
  expect(bodyFor(api, 'company_holidays')).toMatchObject({
    section: 'company_holidays',
    version: 4,
    settings: { version: 1, updated_at: expect.any(String), items: [HOLIDAY_B] },
  });
  expect(bodyFor(api, 'company_holidays').settings.items).toHaveLength(1);
});

test('Holidays: a country import adds that year and Discard takes it away', async ({ page }) => {
  const api = await open(page, 'holidays');
  await expect(page.getByText('Founders Day')).toBeVisible();
  await page.getByLabel('Holiday country').selectOption('US');
  await page.getByLabel('Holiday year').selectOption('2027');
  await page.getByRole('button', { name: 'Add 11 holidays' }).click();
  await expect(page.getByText('Thanksgiving Day')).toBeVisible();
  await expect(page.getByText('25 Nov 2027').first()).toBeVisible();
  await page.getByRole('button', { name: 'Discard', exact: true }).click();
  await expect(page.getByText('Thanksgiving Day')).toHaveCount(0);

  await page.getByRole('button', { name: 'Add 11 holidays' }).click();
  await saveAll(page);
  await expect.poll(() => api.count(SAVE), { timeout: 15_000 }).toBeGreaterThan(0);
  const items = bodyFor(api, 'company_holidays').settings.items;
  expect(items).toHaveLength(13);
  expect(items).toContainEqual(
    expect.objectContaining({ title: 'Thanksgiving Day', from: '2027-11-25', to: '2027-11-25', repeats_yearly: false, source: 'preset', country: 'US' }),
  );
});

test('Holidays: one added by hand, with reduced hours, checked in the form first', async ({ page }) => {
  const api = await open(page, 'holidays');
  await expect(page.getByText('Founders Day')).toBeVisible();
  await page.getByRole('button', { name: 'Add holiday', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'New holiday' });
  await form.getByRole('button', { name: 'Add holiday', exact: true }).click();
  await expect(form.getByText('Enter a name for the holiday.')).toBeVisible();
  await expect(form.getByText('Pick the first day.')).toBeVisible();

  await form.getByLabel('Name').fill('Staff day');
  await form.getByLabel('First day').fill('2026-10-30');
  await form.getByRole('switch', { name: 'Open with reduced hours' }).click();
  await form.getByLabel('Closes at').fill('08:00');
  await form.getByRole('button', { name: 'Add holiday', exact: true }).click();
  await expect(form.getByText('Closing time must be later than opening time.')).toBeVisible();
  await form.getByLabel('Closes at').fill('12:30');
  await form.getByRole('radio', { name: 'Once' }).click();
  await form.getByRole('button', { name: 'Add holiday', exact: true }).click();
  await expect(form).toHaveCount(0);

  const row = page.locator('.crb-hol', { hasText: 'Staff day' });
  await expect(row.getByText('New')).toBeVisible();
  await expect(row.getByText('Open 9:00 AM – 12:30 PM')).toBeVisible();

  /* The repeat pill on a row edits that holiday. */
  await page.getByRole('radiogroup', { name: 'How often Winter break applies' }).getByRole('radio', { name: 'Every year' }).click();
  await expect(page.locator('.crb-hol', { hasText: 'Winter break' }).getByText('Edited')).toBeVisible();

  await saveAll(page);
  await expect.poll(() => api.count(SAVE), { timeout: 15_000 }).toBeGreaterThan(0);
  const items = bodyFor(api, 'company_holidays').settings.items;
  expect(items).toHaveLength(3);
  expect(items[1]).toEqual({ ...HOLIDAY_B, repeats_yearly: true });
  expect(items[2]).toMatchObject({
    title: 'Staff day',
    from: '2026-10-30',
    to: '2026-10-30',
    repeats_yearly: false,
    source: 'manual',
    open_from: '09:00',
    open_until: '12:30',
  });
});

test('Holidays: copying onto a line writes that line, straight away', async ({ page }) => {
  const line = {
    ...VOICE_NUMBER_ROW,
    forward_call_actions: JSON.stringify({
      condition: {
        operational_hours: {
          closed_hour_action: { type: 'VOICEMAIL', type_label: 'Voicemail', value: '1001', value_label: 'Front desk voicemail' },
          holidays: [],
        },
      },
    }),
  };
  const api = await open(page, 'holidays', { numbers: [line] });
  await expect(page.getByText('Founders Day')).toBeVisible();
  await page.getByRole('button', { name: 'Choose lines' }).click();
  await page.getByRole('checkbox', { name: `Select ${VOICE_NUMBER_ROW.did_number}` }).click();
  await page.getByRole('button', { name: 'Apply to 1 line' }).click();
  await expect.poll(() => api.count('/api/did/call-forwarding'), { timeout: 15_000 }).toBe(1);
  const body = api.lastBody('/api/did/call-forwarding') as any;
  expect(body.uuid).toBe(VOICE_NUMBER_ROW.uuid);
  const holidays = body.forward_call_actions.condition.operational_hours.holidays;
  expect(holidays).toHaveLength(2);
  expect(holidays[0]).toMatchObject({ from: '2026-11-02', to: '2026-11-02' });
  /* An apply is its own action; it never leaves the header thinking something is unsaved. */
  expect(api.count(SAVE)).toBe(0);
});

/* ---------------------------------------------------------- Calling */

test('Calling: transfer and menu switches save the same permissions block', async ({ page }) => {
  const api = await open(page, 'calling');
  const outbound = page.getByRole('switch', { name: 'Allow transferring an outbound call to an external number' });
  await expect(outbound).toHaveAttribute('aria-checked', 'true');
  await outbound.click();
  await page.getByRole('switch', { name: 'Only to numbers in your own country' }).click();
  await expect(page.getByRole('button', { name: /Unsaved changes/ })).toBeVisible();
  await saveAll(page);
  await expect.poll(() => api.count(SAVE), { timeout: 15_000 }).toBeGreaterThan(0);
  expect(bodyFor(api, 'company_calling_permissions')).toMatchObject({
    section: 'company_calling_permissions',
    version: 4,
    settings: {
      version: 1,
      updated_at: expect.any(String),
      caller_id: { allow_office_or_group_number: false, allow_hidden: false },
      transfers: { allow_external: true, allow_international: true, allow_outbound_call_external: false },
      ivr_external_forwarding: { allowed: true, domestic_only: true },
      international_calling: { restricted: false, countries: [] },
    },
  });
});

test('Calling: restricting to chosen countries saves the list', async ({ page }) => {
  const api = await open(page, 'calling');
  await page.getByRole('switch', { name: 'Only allow calls to the countries chosen below' }).click();
  await page.getByRole('searchbox', { name: 'Search countries' }).fill('Germany');
  await page.getByRole('checkbox', { name: 'Germany' }).check();
  await saveAll(page);
  await expect.poll(() => api.count(SAVE), { timeout: 15_000 }).toBeGreaterThan(0);
  const body = bodyFor(api, 'company_calling_permissions');
  expect(body.settings.international_calling).toMatchObject({ restricted: true, countries: expect.arrayContaining(['DE']) });
});

test('Calling: turning outside transfers off asks first, and Cancel sends nothing', async ({ page }) => {
  const api = await open(page, 'calling');
  const external = page.getByRole('switch', { name: 'Allow team members to transfer calls outside of the company' });
  await expect(external).toHaveAttribute('aria-checked', 'true');
  await external.click();
  /* The international child goes with its parent. */
  await expect(page.getByRole('switch', { name: 'Allow transfers to international numbers' })).toHaveCount(0);
  await saveAll(page);
  const ask = page.getByRole('dialog', { name: 'Before you save' });
  await expect(ask.getByText('Outside transfers turned off')).toBeVisible();
  await ask.getByRole('button', { name: 'Cancel' }).click();
  expect(api.count(SAVE)).toBe(0);

  await saveAll(page);
  await ask.getByRole('button', { name: 'Save anyway' }).click();
  await expect.poll(() => api.count(SAVE), { timeout: 15_000 }).toBeGreaterThan(0);
  expect(bodyFor(api, 'company_calling_permissions').settings.transfers).toEqual({
    allow_external: false,
    allow_international: false,
    allow_outbound_call_external: true,
  });
});

/* -------------------------------------------------------- Messaging */

test('Messaging: unregistered texting and the template save the same block', async ({ page }) => {
  const api = await open(page, 'messaging');
  const help = page.getByLabel('HELP reply');
  await expect(help).toHaveValue('Acme: reply STOP to opt out.');
  await page.getByRole('switch', { name: 'Allow texting from unregistered US numbers' }).click();
  await page.getByRole('button', { name: 'Use the template' }).click();
  await expect(page.getByText(/2 segments/)).toBeVisible();
  await saveAll(page);
  await expect.poll(() => api.count(SAVE), { timeout: 15_000 }).toBeGreaterThan(0);
  expect(bodyFor(api, 'company_messaging')).toMatchObject({
    section: 'company_messaging',
    version: 4,
    settings: {
      version: 1,
      updated_at: expect.any(String),
      sms_mms: { enabled: true },
      unregistered_us_numbers: { outbound_allowed: true },
      help_message: {
        text:
          '{Business name}: this is our customer support line. For help, reply to this message, ' +
          'email {support email} or call {support phone}. Message frequency varies. ' +
          'Msg & data rates may apply. Reply STOP to opt out.',
      },
    },
  });
});

test('Messaging: an empty HELP reply blocks the save; Discard restores it', async ({ page }) => {
  const api = await open(page, 'messaging');
  const help = page.getByLabel('HELP reply');
  await expect(help).toHaveValue('Acme: reply STOP to opt out.');
  await help.fill('');
  await saveAll(page);
  await expect(page.getByText(/Write a HELP reply/).first()).toBeVisible();
  expect(api.count(SAVE)).toBe(0);
  await page.getByRole('button', { name: 'Discard', exact: true }).click();
  await expect(help).toHaveValue('Acme: reply STOP to opt out.');
});

test('Messaging: turning texting off asks first', async ({ page }) => {
  const api = await open(page, 'messaging');
  await page.getByRole('switch', { name: 'Allow SMS and MMS' }).click();
  await expect(page.getByRole('switch', { name: 'Allow texting from unregistered US numbers' })).toBeDisabled();
  await saveAll(page);
  const ask = page.getByRole('dialog', { name: 'Before you save' });
  await expect(ask.getByText('All customer texting stops')).toBeVisible();
  await ask.getByRole('button', { name: 'Save anyway' }).click();
  await expect.poll(() => api.count(SAVE), { timeout: 15_000 }).toBeGreaterThan(0);
  expect(bodyFor(api, 'company_messaging').settings).toMatchObject({
    sms_mms: { enabled: false },
    unregistered_us_numbers: { outbound_allowed: false },
    help_message: { text: 'Acme: reply STOP to opt out.' },
  });
});

test('Messaging: the 10DLC status is read from the registration check', async ({ page }) => {
  await mockApi(page);
  await seedCompany(page);
  await page.route('**/api/v1/ten-dlc/brand-verified', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: true, data: { result: { verified: false } } }) }),
  );
  await signedIn(page);
  await page.goto('/admin-settings/company/messaging');
  await expect(page.getByText('Brand not verified')).toBeVisible();
  await page.getByRole('switch', { name: 'Allow texting from unregistered US numbers' }).click();
  await expect(page.getByText('Allowed, but your brand is not verified')).toBeVisible();
  /* The review drawer names the change in admin words. */
  await page.getByRole('button', { name: /Unsaved changes/ }).click();
  const drawer = page.getByRole('dialog', { name: 'Review changes' });
  await expect(drawer.getByText('Allow texting from unregistered US numbers')).toBeVisible();
});

test('Messaging: an unknown brand status is said, not guessed', async ({ page }) => {
  await open(page, 'messaging');
  await expect(page.getByText('Not known')).toBeVisible();
  await expect(page.getByText('Brand not verified')).toHaveCount(0);
});
