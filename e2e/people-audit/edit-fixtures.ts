import { expect, type Page, type Request, type Route } from '@playwright/test';
import { mockApi, signedIn, ME_UUID, OTHER_UUID, COMPANY_UUID, AGENT_ROLE_UUID, OWNER_ROLE_UUID } from '../support/api-mock';

/* Fixture for the People edit-drawer audit (rows E*, U8, U9). Mocked API only:
   nothing here can reach a real host. */

type Json = Record<string, any>;
const ok = (result: unknown, message = 'Success') => ({ status: true, message, data: { result } });
const rows = (list: unknown[]) => ok({ rows: list, total: list.length, totalPages: 1, count: list.length });

export const SUPERVISOR_ROLE_UUID = 'ffffffff-0000-0000-0000-000000000006';
export const CUSTOM_ROLE_UUID = 'ffffffff-0000-0000-0000-000000000007';
export const SAM_UUID = 'p-sup-0000-0000-0000-000000000003';
export const MAX_UUID = 'long-0000-0000-0000-000000000099';
export const SAM_DID = '14155550100';

const ROLES = [
  { uuid: OWNER_ROLE_UUID, role_uuid: OWNER_ROLE_UUID, name: 'ADMIN', label: 'ADMIN', type: 'system', value: OWNER_ROLE_UUID },
  { uuid: 'ffffffff-0000-0000-0000-000000000008', role_uuid: 'ffffffff-0000-0000-0000-000000000008', name: 'MANAGER', label: 'MANAGER', type: 'system', value: 'ffffffff-0000-0000-0000-000000000008' },
  { uuid: SUPERVISOR_ROLE_UUID, role_uuid: SUPERVISOR_ROLE_UUID, name: 'SUPERVISOR', label: 'SUPERVISOR', type: 'system', value: SUPERVISOR_ROLE_UUID },
  { uuid: AGENT_ROLE_UUID, role_uuid: AGENT_ROLE_UUID, name: 'AGENT', label: 'AGENT', type: 'system', value: AGENT_ROLE_UUID },
  { uuid: CUSTOM_ROLE_UUID, role_uuid: CUSTOM_ROLE_UUID, name: 'Sales team lead', label: 'Sales team lead', type: 'custom', value: CUSTOM_ROLE_UUID },
];

const SITES = [
  { uuid: 'site-1', name: 'Head office', city: 'London', country: 'GB', is_main: true, label: 'Head office', value: 'site-1' },
  { uuid: 'site-2', name: 'Manchester', city: 'Manchester', country: 'GB', label: 'Manchester', value: 'site-2' },
];

const REGIONAL = {
  type: '24hours',
  regional: {
    override: true,
    country: { label: 'United Kingdom', value: 'GB' },
    timezone: { label: '(GMT+00:00) Europe/London', value: 'Europe/London' },
    country_code: { label: '+44', value: '+44' },
    time_format: { label: '24 hours', value: '24' },
  },
};

type Person = {
  uuid: string; first: string; last: string; email: string; role: string; roleUuid: string; ext: string;
  custom?: boolean; callForwarding?: Json; callerId?: string;
};

/* Sam's stored rules carry the broken shape the old drawer wrote (E17): the
   ring time wrapped twice, so the switch could not read it. */
const SAM_FORWARDING = {
  status: 'online',
  dnd: true,
  forward_calls: { enabled: false, type: 'VOICEMAIL', value: '1003', personal: true },
  incoming_calls: {
    enabled: true,
    type: 'sequential',
    device_options: [
      { type: 'web', status: true, label: '3 times / 15 secs', value: '1003', name: 'Sam Super', timeout: { label: '3 times / 15 secs', value: '15' }, isDefault: true },
      { type: 'mobile', status: true, label: '6 times / 30 secs', value: '1003', name: 'Sam Super', timeout: { label: '6 times / 30 secs', value: { label: '6 times / 30 secs', value: '30' } }, isDefault: false },
      { type: 'pstn', status: true, label: '6 times / 30 secs', value: '1003', name: 'Sam Super', number: '447700900555', timeout: '30', isDefault: false },
    ],
    failure_action: { enabled: true, type: 'VOICEMAIL', value: '1003', personal: true },
  },
  busy_action: { enabled: true, type: 'VOICEMAIL', value: '1003', personal: true },
  outgoing_calls: { enabled: true, default_caller_id: SAM_DID, ring_out: false, region: 'GB' },
};

export const PEOPLE: Person[] = [
  { uuid: ME_UUID, first: 'Ada', last: 'Lovelace', email: 'ada@example.invalid', role: 'ADMIN', roleUuid: OWNER_ROLE_UUID, ext: '1001' },
  { uuid: OTHER_UUID, first: 'Grace', last: 'Hopper', email: 'grace@example.invalid', role: 'AGENT', roleUuid: AGENT_ROLE_UUID, ext: '1002' },
  { uuid: SAM_UUID, first: 'Sam', last: 'Super', email: 'sam@example.invalid', role: 'SUPERVISOR', roleUuid: SUPERVISOR_ROLE_UUID, ext: '1003', callForwarding: SAM_FORWARDING, callerId: '' },
  { uuid: MAX_UUID, first: 'Maxi', last: 'Konst', email: 'maxi@example.invalid', role: 'Sales team lead', roleUuid: CUSTOM_ROLE_UUID, ext: '1099', custom: true },
];

const record = (p: Person) => ({
  uuid: p.uuid,
  user_uuid: p.uuid,
  first_name: p.first,
  last_name: p.last,
  name: `${p.first} ${p.last}`,
  email: p.email,
  role: p.role,
  role_uuid: p.custom ? null : p.roleUuid,
  role_data: { name: p.role, uuid: p.roleUuid },
  custom_role_data: p.custom ? { name: p.role, uuid: p.roleUuid } : null,
  custom_role_uuid: p.custom ? p.roleUuid : null,
  state: 'ACTIVE',
  status: 'ACTIVE',
  extension: p.ext,
  user_info: { extension: p.ext },
  site_uuid: 'site-1',
  site: { uuid: 'site-1', name: 'Head office', city: 'London', country: 'GB' },
  last_login_at: '2026-09-30T09:00:00.000Z',
  created_at: '2026-06-01T09:00:00.000Z',
  job_title: 'Agent',
  phone: '+447700900123',
  caller_id: p.callerId ?? '',
  profile: null,
  settings: JSON.stringify({ company_profile_fields: { values: { 'f-cost': 'CC-4410' } }, operational_hours: REGIONAL }),
  greetings: JSON.stringify({
    welcome: { enabled: false, label: '', value: '', uuid: null, is_default: true },
    voicemail: { enabled: true, label: 'My voicemail', value: 'mine.wav', uuid: 'vm-1', is_default: false },
  }),
  call_forwarding: JSON.stringify(p.callForwarding || { status: 'online' }),
});

const PLAN_FEATURES = {
  account_setting: { access: { USER: { action: { view: true, add: true, edit: true, delete: true } }, ROLE: { action: { view: true, add: true, edit: true, delete: true } } }, action: { view: true, edit: true } },
  phone_system_action: { action: { view: true, edit: true } },
  settings: { action: { view: true, edit: true, greeting: { view: true, edit: true } } },
  virtual_numbers: { IS_SHOW: true, action: { view: true, buy: true, assign_number: true } },
};

const userInfo = () =>
  ok({
    ...record(PEOPLE[0]),
    company_uuid: COMPANY_UUID,
    device_token: 'eeeeeeee-0000-0000-0000-000000000005',
    plan_info: { dataValues: { licenses: 50 } },
    company_info: {
      uuid: COMPANY_UUID, name: 'Test company', free_did: true, is_trial: 'N',
      plan_features: PLAN_FEATURES,
      allow_country: [{ country_name: 'United States', country_prefix: '1', country_code_iso2: 'US', country_code_iso3: 'USA' }],
    },
    user_info: {
      uuid: ME_UUID, extension: '1001', first_name: 'Ada', last_name: 'Lovelace', email: 'ada@example.invalid',
      site_uuid: 'site-1', site_detail: { name: 'Head office' },
      role: 'ADMIN', role_data: { name: 'ADMIN', permission: { plan_features: PLAN_FEATURES } },
    },
    greetings: {},
    call_forwarding: { outgoing_calls: { enabled: true, default_caller_id: '', ring_out: false, region: 'GB' } },
    settings: {},
  });

const companySections = () =>
  ok({
    sections: {
      operational_hours: { settings: { enabled: true, locked: false }, version: 2 },
      company_profile_fields: {
        settings: {
          fields: [
            { id: 'f-cost', label: 'Cost centre', type: 'text', required: true },
            { id: 'f-start', label: 'Start date', type: 'date', required: false },
          ],
        },
        version: 1,
      },
    },
  });

export type Call = { method: string; path: string; body: Json | null };

export async function installEditMocks(page: Page) {
  await page.route((url) => url.hostname !== 'localhost', (route) => route.abort());
  await mockApi(page);
  const calls: Call[] = [];
  await page.route('**/api/**', async (route: Route) => {
    const url = new URL(route.request().url());
    const p = url.pathname;
    let body: Json | null = null;
    try { body = route.request().postDataJSON(); } catch { body = null; }
    calls.push({ method: route.request().method(), path: p, body });
    const json = (payload: Json, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(payload) });
    if (p.endsWith('/api/user/info')) return json(userInfo());
    if (p.endsWith('/api/user/list')) return json(rows(PEOPLE.map(record)));
    if (p.endsWith('/api/person/state')) return json(rows(PEOPLE.map((x) => ({ uuid: x.uuid, state: 'ACTIVE' }))));
    if (p.endsWith('/api/site/list')) return json(rows(SITES));
    if (p.endsWith('/api/user/role/list') || p.endsWith('/api/user/roles')) return json(rows(ROLES));
    if (p.endsWith('/api/tenant/user/company-settings/list')) return json(companySections());
    if (p.includes('/api/user/update/')) return json({ status: true, message: 'User details updated successfully', data: { result: {} } });
    if (p.includes('/api/user/office-transfer/')) return json({ status: false, message: 'Not Found' }, 404);
    if (p.endsWith('/api/did/assigned-did-list') || p.endsWith('/api/did/user-assigned') || p.includes('assign-did-list')) {
      return json(rows(body?.user_uuid === SAM_UUID ? [{ uuid: 'did-1', did_number: SAM_DID }] : []));
    }
    if (p.endsWith('/api/c12/extension/check')) return json(ok({ ok: true }));
    if (p.endsWith('/api/c12/extension/next-free')) return json(ok({ extension: '1200' }));
    if (/\/api\/c12\/extension\/[^/]+$/.test(p) && route.request().method() === 'PUT') return json(ok({ extension: body?.extension }, 'Extension saved'));
    if (p.endsWith('/api/campaign/skills/list')) {
      return json(rows([
        { _id: 'sk1', name: 'Spanish', category_id: 'c1', category_name: 'Languages' },
        { _id: 'sk2', name: 'Billing', category_id: 'c2', category_name: 'Billing' },
      ]));
    }
    if (p.endsWith('/api/campaign/skills/user/get')) return json({ status: true, data: { skills: [{ skill_id: 'sk1', stars: 4 }] } });
    if (p.endsWith('/api/campaign/skills/user/set')) return json({ status: true, message: 'Skills saved', data: {} });
    return route.fallback();
  });
  return calls;
}

/* Opens People and the edit drawer for one person, waiting for the drawer to
   fill in from the record. */
export async function openDrawer(page: Page, name: string) {
  const calls = await installEditMocks(page);
  await signedIn(page);
  await page.goto('/admin-settings/people');
  await page.getByRole('tab', { name: /^Active/ }).waitFor({ timeout: 30_000 });
  await page.getByRole('button', { name: `Edit ${name}` }).click();
  const drawer = page.locator('#drawer-example');
  await drawer.getByRole('tab').first().waitFor({ timeout: 20_000 });
  await expect(drawer.locator('input[name="basic.first_name"]')).toHaveValue(name.split(' ')[0], { timeout: 15_000 });
  await page.waitForTimeout(800);
  return { drawer, calls };
}

export const updateRequest = (page: Page, uuid: string, timeout = 6_000) =>
  page.waitForRequest((r: Request) => r.method() === 'POST' && r.url().includes(`/api/user/update/${uuid}`), { timeout });

export const tab = (drawer: ReturnType<Page['locator']>, name: string) =>
  drawer.getByRole('tab', { name: new RegExp(name.replace(/[&]/g, '.')) });
