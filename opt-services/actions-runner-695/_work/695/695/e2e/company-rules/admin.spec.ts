import { test, expect, type Page } from '@playwright/test';
import { mockApi, signedIn, OTHER_UUID } from '../support/api-mock';

/* Company Rules › Administration: Security, Profile fields, Caller ID name,
   Change log and Desk phones, after the owner's prototype (12 Oct 2026).

   The bodies asserted below were captured from the same edits made with the
   old per-section Save buttons on the base build (2a236139). The header's
   Save settings must send exactly what those buttons sent. Timestamps and
   minted ids differ run to run, so they are matched by shape. */

const SAVE = '/api/tenant/user/company-settings/save';
const CID = '/api/c12/company/caller-id-name';
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;

const EMPTY_SSO = { enabled: false, idp_entity_id: '', idp_sso_url: '', idp_certificate: '', single_logout_uri: '' };
const NO_LISTS = { allow: { enabled: false, entries: [] }, block: { enabled: false, entries: [] }, audit_log: [], break_glass: null };

type Sections = Record<string, unknown>;

const sectionsBody = (extra: Sections = {}) => ({
  status: true,
  message: 'Success',
  data: {
    result: {
      sections: {
        company_security: {
          settings: { allowed_domains: ['example.com'], mfa: { required: false, exempt_user_uuids: [] } },
          version: 4,
          updated_at: '2026-10-01T10:00:00.000Z',
        },
        desk_phones: { settings: { admin_password: '', allow_self_setup: false, version: 1 }, version: 2 },
        company_profile_fields: { settings: { version: 1, fields: [] }, version: 1 },
        recording: { settings: { mode: 'always' }, version: 2, updated_at: '2026-10-02T09:00:00.000Z' },
        ...extra,
      },
    },
  },
});

/* Registered after mockApi(), so these answer first; anything not answered
   falls through to the recorder. */
const seed = async (page: Page, extra: Sections = {}) => {
  await page.route('**/api/tenant/user/company-settings/list', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(sectionsBody(extra)) }),
  );
  await page.route(/api64\.ipify\.org/, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ip: '203.0.113.42' }) }),
  );
};

const open = async (page: Page, path: string, extra: Sections = {}) => {
  const api = await mockApi(page);
  await seed(page, extra);
  await signedIn(page);
  await page.goto(`/admin-settings/company/${path}`);
  return api;
};

const saveButton = (page: Page) => page.getByRole('button', { name: 'Save settings', exact: true });

const saveAndWait = async (page: Page, api: Awaited<ReturnType<typeof mockApi>>, path = SAVE) => {
  await expect(page.getByRole('button', { name: /Unsaved changes/ })).toBeVisible();
  await saveButton(page).click();
  await expect.poll(() => api.count(path), { timeout: 15_000 }).toBeGreaterThan(0);
  return api.lastBody(path) as any;
};

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
});

/* ---------------------------------------------------------------- Security */

test('security: MFA, an exception and the idle timeout save as before', async ({ page }) => {
  const api = await open(page, 'security');
  await expect(saveButton(page)).toBeDisabled();

  await page.getByRole('switch', { name: 'Require MFA for password sign-in' }).click();
  await page.getByRole('checkbox', { name: /Grace Hopper/ }).check();
  await page.getByRole('switch', { name: 'Sign people out when idle' }).click();
  await page.getByLabel('Sign out after (minutes)').fill('45');

  const body = await saveAndWait(page, api);
  expect(body).toMatchObject({
    section: 'company_security',
    version: 4,
    settings: {
      allowed_domains: ['example.com'],
      version: 1,
      updated_at: expect.stringMatching(ISO),
      mfa: { required: true, exempt_user_uuids: [OTHER_UUID] },
      idle_timeout: { enabled: true, seconds: 2700 },
      ip_allowlist: NO_LISTS,
      sso: EMPTY_SSO,
    },
  });
});

test('security: the allow list needs an entry and the lockout tick, then saves as before', async ({ page }) => {
  const api = await open(page, 'security');

  await page.getByRole('switch', { name: 'Only allow sign-in from these networks' }).click();
  await expect(page.getByText(/An empty allow list that is switched on would mean nobody/)).toBeVisible();

  await page.getByRole('textbox', { name: 'IP address or CIDR range' }).fill('203.0.113.0/24');
  await page.getByRole('textbox', { name: 'Note' }).fill('Head office');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('Includes your network')).toBeVisible();

  /* Not ticked yet: Save stops and says why, nothing is sent. */
  await saveButton(page).click();
  await expect(page.getByText('Confirm you have checked that your own public IP falls inside one of these blocks.').first()).toBeVisible();
  expect(api.count(SAVE)).toBe(0);

  await page.getByText('I have checked that my own public IP address is inside one of these blocks.').click();
  const body = await saveAndWait(page, api);
  expect(body.settings.ip_allowlist).toMatchObject({
    allow: {
      enabled: true,
      entries: [{ cidr: '203.0.113.0/24', label: 'Head office', added_by_name: 'Ada Lovelace', added_at: expect.stringMatching(ISO), id: expect.stringMatching(/^ip-/) }],
    },
    block: { enabled: false, entries: [] },
    audit_log: [
      { action: 'add', detail: 'Allow list: 203.0.113.0/24 (Head office)', actor_name: 'Ada Lovelace' },
      { action: 'enable', detail: 'Allow list', actor_name: 'Ada Lovelace' },
    ],
    break_glass: null,
  });
  expect(body).toMatchObject({ section: 'company_security', settings: { mfa: { required: false, exempt_user_uuids: [] }, idle_timeout: { enabled: false, seconds: null }, sso: EMPTY_SSO } });
});

test('security: arming the emergency bypass is saved with the page, as before', async ({ page }) => {
  const api = await open(page, 'security');

  await page.getByRole('button', { name: 'Arm 2h window' }).click();
  const dialog = page.getByRole('dialog', { name: 'Arm emergency bypass' });
  await dialog.getByRole('button', { name: 'Arm 2h window' }).click();
  await expect(dialog.getByText('Enter a reason of at least 5 characters.')).toBeVisible();
  await dialog.getByLabel('Reason').fill('Travelling next week');
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Arm 2h window' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Emergency bypass is armed')).toBeVisible();
  await expect(page.getByText(/reaches the sign-in server when you save settings/)).toBeVisible();

  const body = await saveAndWait(page, api);
  expect(body.settings.ip_allowlist).toMatchObject({
    allow: { enabled: false, entries: [] },
    block: { enabled: false, entries: [] },
    audit_log: [{ action: 'break_glass_armed', detail: '2h window - Travelling next week', actor_name: 'Ada Lovelace' }],
    break_glass: { active: true, expires_at: expect.stringMatching(ISO), created_by_name: 'Ada Lovelace', reason: 'Travelling next week' },
  });
});

test('security: switching SAML on asks first, then saves as before', async ({ page }) => {
  const api = await open(page, 'security');

  await page.getByRole('switch', { name: 'Use SAML single sign-on' }).click();
  await expect(page.getByText('Configuration incomplete')).toBeVisible();
  await page.getByLabel('Entity ID (issuer)').fill('https://idp.example.com/entity');
  await page.getByLabel('Single sign-on URL').fill('https://idp.example.com/sso');
  await page.getByLabel('Signing certificate (PEM)').fill('-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----');
  await expect(page.getByText('Configuration complete')).toBeVisible();

  await saveButton(page).click();
  const ask = page.getByRole('dialog', { name: 'Check before saving' });
  await expect(ask.getByText('Sign-in through your identity provider')).toBeVisible();
  await ask.getByRole('button', { name: 'Save anyway' }).click();
  await expect.poll(() => api.count(SAVE), { timeout: 15_000 }).toBeGreaterThan(0);
  expect(api.lastBody(SAVE)).toMatchObject({
    section: 'company_security',
    settings: {
      sso: {
        enabled: true,
        idp_entity_id: 'https://idp.example.com/entity',
        idp_sso_url: 'https://idp.example.com/sso',
        idp_certificate: '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----',
        single_logout_uri: '',
      },
      ip_allowlist: NO_LISTS,
    },
  });
});

test('security: turning MFA off asks first; Cancel sends nothing', async ({ page }) => {
  const api = await open(page, 'security', {
    company_security: { settings: { mfa: { required: true, exempt_user_uuids: [] } }, version: 5 },
  });
  const mfa = page.getByRole('switch', { name: 'Require MFA for password sign-in' });
  await expect(mfa).toHaveAttribute('aria-checked', 'true');
  await mfa.click();
  await saveButton(page).click();
  const ask = page.getByRole('dialog', { name: 'Check before saving' });
  await expect(ask.getByText('MFA turned off')).toBeVisible();
  await ask.getByRole('button', { name: 'Cancel' }).click();
  await expect(ask).toBeHidden();
  expect(api.count(SAVE)).toBe(0);
  await expect(page.getByRole('button', { name: /Unsaved changes/ })).toBeVisible();
});

test('security: an idle timeout out of range blocks the save; Discard restores', async ({ page }) => {
  const api = await open(page, 'security');
  const idle = page.getByRole('switch', { name: 'Sign people out when idle' });
  await idle.click();
  await page.getByLabel('Sign out after (minutes)').fill('3');
  await expect(page.getByText(/Enter a whole number of minutes between 5 and 480/).first()).toBeVisible();
  await saveButton(page).click();
  expect(api.count(SAVE)).toBe(0);

  await page.getByRole('button', { name: 'Discard', exact: true }).click();
  await expect(idle).toHaveAttribute('aria-checked', 'false');
  await expect(saveButton(page)).toBeDisabled();
  expect(api.count(SAVE)).toBe(0);
});

/* ---------------------------------------------------------- Profile fields */

test('profile fields: a new field saves as before; a nameless one is refused', async ({ page }) => {
  const api = await open(page, 'profile-fields');
  await expect(page.getByText('No extra fields yet')).toBeVisible();

  await page.getByRole('button', { name: 'Add a field' }).first().click();
  await expect(page.getByText('Give this field a name').first()).toBeVisible();
  await saveButton(page).click();
  expect(api.count(SAVE)).toBe(0);

  await page.getByLabel(/What to call it/).fill('Employee ID');
  const body = await saveAndWait(page, api);
  expect(body).toMatchObject({
    section: 'company_profile_fields',
    version: 1,
    settings: {
      version: 1,
      updated_at: expect.stringMatching(ISO),
      fields: [{ id: expect.stringMatching(/^pf_/), label: 'Employee ID', type: 'text', required: false, order: 1, created_at: expect.stringMatching(ISO) }],
    },
  });
});

/* ---------------------------------------------------------- Caller ID name */

test('caller ID name: saved to the C12 endpoint as before, with a counter and preview', async ({ page }) => {
  const api = await open(page, 'caller-id-name');
  const input = page.getByLabel('Name to send', { exact: true });
  await input.fill('Acme Ltd');
  await expect(page.getByText('8/15')).toBeVisible();
  await expect(page.getByLabel('Preview: Acme Ltd')).toBeVisible();

  await saveButton(page).click();
  const posts = () => api.calls.filter((c) => c.method === 'POST' && c.url.includes(CID));
  await expect.poll(() => posts().length, { timeout: 15_000 }).toBe(1);
  expect(posts()[0].body).toEqual({ name: 'Acme Ltd' });
});

test('caller ID name: without the endpoint the section store is written, as before', async ({ page }) => {
  const api = await mockApi(page);
  await seed(page);
  await page.route('**/api/c12/company/caller-id-name', (route) =>
    route.request().method() === 'GET' ? route.fulfill({ status: 404, body: '{}' }) : route.fallback(),
  );
  await signedIn(page);
  await page.goto('/admin-settings/company/caller-id-name');
  await expect(page.getByText('Saved here, not on calls yet.')).toBeVisible();
  await page.getByLabel('Name to send', { exact: true }).fill('Acme Ltd');
  const body = await saveAndWait(page, api);
  expect(body).toEqual({ section: 'company_caller_id_name', settings: { schema_version: 1, name: 'Acme Ltd' } });
});

test('caller ID name: a character the switch strips is refused before saving', async ({ page }) => {
  const api = await open(page, 'caller-id-name');
  await page.getByLabel('Name to send', { exact: true }).fill('Acme & Sons');
  await expect(page.getByText(/An & cannot be sent/).first()).toBeVisible();
  await saveButton(page).click();
  await page.waitForTimeout(500);
  expect(api.calls.filter((c) => c.method === 'POST' && c.url.includes(CID))).toHaveLength(0);
});

/* ------------------------------------------------------------- Desk phones */

test('desk phones: a generated password and self setup save as before', async ({ page }) => {
  const api = await open(page, 'desk-phone-settings');
  await expect(page.getByText('None generated')).toBeVisible();
  await page.getByRole('button', { name: 'Generate a password' }).click();
  await page.getByRole('switch', { name: 'People may set up their own desk phone' }).click();

  await saveButton(page).click();
  const ask = page.getByRole('dialog', { name: 'Check before saving' });
  await expect(ask.getByText('Handset password changes on every phone')).toBeVisible();
  await ask.getByRole('button', { name: 'Save anyway' }).click();
  await expect.poll(() => api.count(SAVE), { timeout: 15_000 }).toBeGreaterThan(0);
  expect(api.lastBody(SAVE)).toMatchObject({
    section: 'desk_phones',
    version: 2,
    settings: { admin_password: expect.stringMatching(/^\d{8}$/), allow_self_setup: true, version: 1 },
  });
});

test('desk phones: removing the password asks twice and saves as before', async ({ page }) => {
  const api = await open(page, 'desk-phone-settings', {
    desk_phones: { settings: { admin_password: '12345678', allow_self_setup: true, version: 1 }, version: 2 },
  });
  await page.getByRole('button', { name: 'Show password' }).click();
  await expect(page.getByText('12345678')).toBeVisible();
  await page.getByRole('button', { name: 'Remove password' }).click();
  await page.getByRole('dialog', { name: 'Remove the handset password?' }).getByRole('button', { name: 'Remove password' }).click();

  await saveButton(page).click();
  const ask = page.getByRole('dialog', { name: 'Check before saving' });
  await expect(ask.getByText('Handset password removed')).toBeVisible();
  await ask.getByRole('button', { name: 'Save anyway' }).click();
  await expect.poll(() => api.count(SAVE), { timeout: 15_000 }).toBeGreaterThan(0);
  expect(api.lastBody(SAVE)).toEqual({ section: 'desk_phones', settings: { admin_password: '', allow_self_setup: true, version: 1 }, version: 2 });
});

test('desk phones: device status is counted from the phone list API', async ({ page }) => {
  await mockApi(page);
  await seed(page);
  const phone = (uuid: string, state: string) => ({ uuid, kind: 'user', mac_address: uuid, mac_display: uuid, vendor: 'yealink', model: 'T54W', state, away_for: '', status: '', created_at: '2026-10-01T00:00:00Z' });
  await page.route('**/api/desk-phones/list', async (route) => {
    const kind = (route.request().postDataJSON() as any)?.kind;
    const result = kind === 'room' ? [phone('r1', 'offline')] : [phone('u1', 'registered'), phone('u2', 'registered'), phone('u3', 'ready')];
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: { result: { result, total: result.length, page: 1, limit: 100 } } }) });
  });
  await signedIn(page);
  await page.goto('/admin-settings/company/desk-phone-settings');
  const list = page.locator('[data-setting="desk-list"]');
  await expect(list.locator('.crd-dev', { hasText: 'Registered' })).toContainText('2');
  await expect(list.locator('.crd-dev', { hasText: 'Offline' })).toContainText('1');
  await expect(list.locator('.crd-dev', { hasText: 'Never connected' })).toContainText('1');
  await expect(list.locator('.crd-dev', { hasText: 'Total handsets' })).toContainText('4');
  await expect(list.getByRole('link', { name: 'Open the phone list' })).toHaveAttribute('href', '/admin-settings/desk-phones');
});

/* -------------------------------------------------------------- Change log */

const PROPAGATION = {
  generated_at: '2026-10-12T10:00:00.000Z',
  summary: { total: 1, delivered: 0, pending: 0, failed: 1, coverage_gaps: 0 },
  systems: [
    { key: 'pbx', label: 'PBX', connected_event_types: ['user.updated'], delivered: 4, pending: 0, failed: 1, coverage_gaps: 0 },
    { key: 'video', label: 'Video', connected_event_types: ['user.updated'], delivered: 5, pending: 0, failed: 0, coverage_gaps: 0 },
  ],
  coverage: [{ event_type: 'user.updated', label: 'Person renamed', expected: ['pbx', 'video'], connected: ['pbx', 'video'], missing: [] }],
  projection_verification: { systems: [] },
  events: [
    {
      event_id: 'evt-1', event_type: 'user.updated', label: 'Person renamed', subject: 'Grace Hopper', aggregate_version: 3,
      correlation_id: 'corr-12345678', changed_fields: ['first_name'], occurred_at: '2026-10-12T09:58:00.000Z', status: 'failed',
      targets: [
        { system: 'pbx', label: 'PBX', required: true, state: 'failed', attempts: 3, last_error: 'switch timed out' },
        { system: 'video', label: 'Video', required: true, state: 'delivered', attempts: 1, delivered_at: '2026-10-12T09:58:05.000Z' },
      ],
    },
  ],
};

test('change log: Delivery reads the propagation dashboard, with a detail drawer', async ({ page }) => {
  await mockApi(page);
  await seed(page);
  await page.route('**/api/site/policy/propagation', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: { result: PROPAGATION } }) }),
  );
  await signedIn(page);
  await page.goto('/admin-settings/company/change-log');

  await expect(page.getByRole('radio', { name: 'Delivery' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByText('1 change did not reach every product')).toBeVisible();
  const products = page.getByRole('table', { name: 'Delivery status by product' });
  await expect(products.getByRole('row', { name: /PBX/ })).toContainText('Attention');
  await products.getByRole('row', { name: /PBX/ }).getByRole('button', { name: 'Details' }).click();
  const drawer = page.getByRole('dialog', { name: 'PBX' });
  await expect(drawer.getByText('switch timed out')).toBeVisible();
  await page.keyboard.press('Escape');

  const events = page.getByRole('table', { name: /Recent central changes/ });
  await events.getByRole('button', { name: 'Details' }).click();
  await expect(page.getByRole('dialog', { name: 'Person renamed' }).getByText('PBX: Failed')).toBeVisible();
});

test('change log: when the dashboard cannot be read it says so, never invents rows', async ({ page }) => {
  await mockApi(page);
  await seed(page);
  await page.route('**/api/site/policy/propagation', (route) => route.fulfill({ status: 404, body: '{}' }));
  await signedIn(page);
  await page.goto('/admin-settings/company/change-log');
  await expect(page.getByText('The propagation dashboard could not be read')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Delivery status by product' })).toHaveCount(0);
});

test('change log: configuration history filters, and opens before/after', async ({ page }) => {
  await mockApi(page);
  await seed(page);
  await page.route('**/api/tenant/user/company-settings/history', async (route) => {
    const section = (route.request().postDataJSON() as any)?.section;
    const rows = section === 'recording'
      ? [
          { version: 1, settings: { mode: 'off' }, updated_at: '2026-10-01T09:00:00.000Z', updated_by_name: 'Priya Nair' },
          { version: 2, settings: { mode: 'always' }, updated_at: '2026-10-02T09:00:00.000Z', updated_by_name: 'Priya Nair' },
        ]
      : [];
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: { result: { rows } } }) });
  });
  await signedIn(page);
  await page.goto('/admin-settings/company/change-log');
  await page.getByRole('radio', { name: 'Configuration history' }).click();

  const table = page.getByRole('table', { name: 'Configuration history' });
  const row = table.getByRole('row', { name: /mode/ });
  await expect(row).toContainText('Priya Nair');
  await expect(row).toContainText('always');

  await page.getByRole('textbox', { name: 'Search configuration history' }).fill('zzzz');
  await expect(page.getByText('No changes match your filters')).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();

  await page.getByLabel('From date').fill('2026-10-02');
  await expect(table.getByRole('row', { name: /earliest version kept/ })).toHaveCount(0);
  await expect(table.getByRole('row', { name: /mode/ })).toBeVisible();

  await table.getByRole('row', { name: /mode/ }).getByRole('button', { name: 'Details' }).click();
  const drawer = page.getByRole('dialog', { name: 'mode' });
  await expect(drawer.getByText('Previous value')).toBeVisible();
  await expect(drawer.locator('.crd-diff-v.old')).toHaveText('off');
  await expect(drawer.locator('.crd-diff-v.new')).toHaveText('always');
});
