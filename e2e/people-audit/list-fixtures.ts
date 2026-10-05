import type { Page, Route } from '@playwright/test';
import { mockApi, signedIn, ME_UUID, OTHER_UUID, COMPANY_UUID, AGENT_ROLE_UUID, OWNER_ROLE_UUID } from '../support/api-mock';

/* Admin › People list fixture for the before/after audit. Mocked data only:
   nothing here reaches a real host. Shapes follow the live default-api
   (UserController.list): the paged list carries `status` but NOT
   `last_login_at`; the `displayType: "dropdown"` shape carries both. */

type Json = Record<string, any>;
const ok = (result: unknown, message = 'Success') => ({ status: true, success: true, message, data: { message, result } });
const rows = (list: unknown[], total = list.length, totalPages = 1) => ok({ rows: list, total, totalPages, count: total });

export { ME_UUID, OTHER_UUID };
export const KATHERINE_UUID = 'p002-0000-0000-0000-000000000000';
export const BARBARA_UUID = 'p006-0000-0000-0000-000000000000';
export const OLIVE_UUID = 'olive-000-0000-0000-000000000077';
export const LONG_UUID = 'long-0000-0000-0000-000000000099';

/* Built-in roles: the list's `uuid` is the role-permissions row, `role_uuid`
   is the role itself - the server wants the latter (Roles/index.js). */
export const AGENT_PERMISSION_UUID = 'perm-agent-0000-0000-000000000003';
export const SUPERVISOR_ROLE_UUID = 'ffffffff-0000-0000-0000-000000000006';
export const CUSTOM_ROLE_UUID = 'ffffffff-0000-0000-0000-000000000007';
export const MANAGER_ROLE_UUID = 'ffffffff-0000-0000-0000-000000000008';
const ROLES = [
  { uuid: 'perm-owner-0000-0000-000000000004', role_uuid: OWNER_ROLE_UUID, name: 'ADMIN', type: 'system' },
  { uuid: 'perm-manager-000-0000-000000000008', role_uuid: MANAGER_ROLE_UUID, name: 'MANAGER', type: 'system' },
  { uuid: 'perm-super-0000-0000-000000000006', role_uuid: SUPERVISOR_ROLE_UUID, name: 'SUPERVISOR', type: 'system' },
  { uuid: AGENT_PERMISSION_UUID, role_uuid: AGENT_ROLE_UUID, name: 'AGENT', type: 'system' },
  { uuid: CUSTOM_ROLE_UUID, role_uuid: null, name: 'Sales team lead (EMEA night shift, weekend cover)', type: 'custom' },
];
const EXTRA_ROLES = ['Billing clerk', 'Night shift supervisor (APAC)', 'Quality reviewer', 'Receptionist - front desk', 'Escalations desk', 'Field engineer', 'Read-only auditor']
  .map((name, i) => ({ uuid: `extra-${i}`, role_uuid: null, name, type: 'custom' }));

export const SITES = [
  { uuid: 'site-1', name: 'Head office', city: 'London', country: 'GB', is_main: true, label: 'Head office', value: 'site-1' },
  { uuid: 'site-2', name: 'Manchester contact centre - second floor annex', city: 'Manchester', country: 'GB', label: 'Manchester contact centre - second floor annex', value: 'site-2' },
  { uuid: 'site-3', name: 'Remote (US East)', city: 'New York', country: 'US', label: 'Remote (US East)', value: 'site-3' },
];

const FIRST = ['Grace', 'Alan', 'Katherine', 'Linus', 'Margaret', 'Dennis', 'Barbara', 'Ken', 'Frances', 'Edsger', 'Radia', 'Tim', 'Hedy', 'Donald', 'Sophie', 'John', 'Annie', 'Guido', 'Shafi', 'Bjarne', 'Adele', 'Niklaus', 'Joan'];
const LAST = ['Hopper', 'Turing', 'Johnson', 'Torvalds', 'Hamilton', 'Ritchie', 'Liskov', 'Thompson', 'Allen', 'Dijkstra', 'Perlman', 'Berners-Lee', 'Lamarr', 'Knuth', 'Wilson', 'McCarthy', 'Easley', 'van Rossum', 'Goldwasser', 'Stroustrup', 'Goldberg', 'Wirth', 'Clarke'];

export type P = {
  uuid: string; first: string; last: string; email: string; role: string; roleUuid: string; site: number; ext: string;
  login: string | null; state: string | null; status: string; invite?: { expired: boolean }; dids?: string[];
};

export const GRACE_LOGIN = '2026-09-30T09:00:00.000Z';

export const basePeople = (): P[] => {
  const list: P[] = [
    { uuid: ME_UUID, first: 'Ada', last: 'Lovelace', email: 'ada@example.invalid', role: 'ADMIN', roleUuid: OWNER_ROLE_UUID, site: 0, ext: '1001', login: new Date(Date.now() - 3600_000).toISOString(), state: 'ACTIVE', status: 'ACTIVE' },
    { uuid: OTHER_UUID, first: 'Grace', last: 'Hopper', email: 'grace@example.invalid', role: 'AGENT', roleUuid: AGENT_ROLE_UUID, site: 0, ext: '1002', login: GRACE_LOGIN, state: 'ACTIVE', status: 'ACTIVE', dids: ['+12135550101', '+13105550144'] },
    {
      uuid: LONG_UUID,
      first: 'Maximiliana-Alexandrovna',
      last: 'Konstantinopoulou-Vanderbilt',
      email: 'maximiliana.konstantinopoulou-vanderbilt@international-subsidiary-holdings.example.invalid',
      role: 'Sales team lead (EMEA night shift, weekend cover)', roleUuid: CUSTOM_ROLE_UUID, site: 1, ext: '1099', login: '2026-08-01T09:00:00.000Z', state: 'ACTIVE', status: 'ACTIVE',
    },
  ];
  for (let i = 2; i < 23; i += 1) {
    const f = FIRST[i]; const l = LAST[i];
    const kind = i % 6; // 0,1,2 active; 3 invited; 4 suspended; 5 no state known
    list.push({
      uuid: `p${String(i).padStart(3, '0')}-0000-0000-0000-000000000000`,
      first: f, last: l,
      email: `${f.toLowerCase()}.${l.toLowerCase().replace(/[^a-z]/g, '')}@example.invalid`,
      role: i % 5 === 0 ? 'SUPERVISOR' : i % 7 === 0 ? 'MANAGER' : 'AGENT',
      roleUuid: i % 5 === 0 ? SUPERVISOR_ROLE_UUID : i % 7 === 0 ? MANAGER_ROLE_UUID : AGENT_ROLE_UUID,
      site: i % 3,
      ext: String(1100 + i),
      login: kind === 3 ? null : kind === 2 ? null : new Date(Date.now() - i * 86_400_000 * 3).toISOString(),
      state: kind === 3 ? 'PENDING' : kind === 4 ? 'SUSPENDED' : kind === 5 ? null : 'ACTIVE',
      status: kind === 3 ? 'PENDING' : kind === 4 ? 'SUSPENDED' : 'ACTIVE',
      invite: kind === 3 ? { expired: i % 4 === 1 } : undefined,
    });
  }
  /* Turned off by the plan job (users.status INACTIVE); person/state folds that into SUSPENDED. */
  list.push({ uuid: OLIVE_UUID, first: 'Olive', last: 'Planoff', email: 'olive@example.invalid', role: 'AGENT', roleUuid: AGENT_ROLE_UUID, site: 0, ext: '1177', login: '2026-07-01T09:00:00.000Z', state: 'SUSPENDED', status: 'INACTIVE' });
  return list;
};

/* Groups: Sales has Grace and Katherine, Support has Linus. */
export const GROUPS = (managerUuid: string | null) => [
  {
    uuid: 'g-sales', name: 'Sales',
    manager: managerUuid ? JSON.stringify({ user_uuid: managerUuid, value: '1001' }) : null,
    members: JSON.stringify([{ user_uuid: OTHER_UUID, value: '1002' }, { user_uuid: KATHERINE_UUID, value: '1102' }]),
  },
  { uuid: 'g-support', name: 'Support', manager: null, members: JSON.stringify([{ user_uuid: 'p003-0000-0000-0000-000000000000', value: '1103' }]) },
];

const record = (p: P, opts: { withLogin: boolean; siteFilter?: string | null }) => {
  const site = SITES[p.site];
  const siteVisible = !opts.siteFilter || site.name.startsWith(opts.siteFilter);
  return {
    uuid: p.uuid,
    first_name: p.first,
    last_name: p.last,
    email: p.email,
    role: p.role,
    role_uuid: p.roleUuid,
    custom_role_uuid: p.roleUuid === CUSTOM_ROLE_UUID ? p.roleUuid : null,
    role_data: p.roleUuid === CUSTOM_ROLE_UUID ? null : { name: p.role, description: '' },
    custom_role_data: p.roleUuid === CUSTOM_ROLE_UUID ? { name: p.role, description: '' } : null,
    status: p.status,
    extension: p.ext,
    site_uuid: site.uuid,
    /* The live list's LEFT JOIN: a site filter blanks everyone else's site rather than dropping them. */
    site: siteVisible ? { name: site.name } : null,
    ...(opts.withLogin ? { last_login_at: p.login } : {}),
    created_at: '2026-06-01T09:00:00.000Z',
    job_title: p.uuid === LONG_UUID ? 'Senior regional director of enterprise partnerships' : 'Agent',
    phone: '+447700900123',
    caller_id: '',
    assigned_did: (p.dids || []).map((did_number) => ({ did_number, did_name: 'Line', type: 'P' })),
    settings: JSON.stringify({ company_profile_fields: { values: { 'f-cost': 'CC-4410' } } }),
    greetings: JSON.stringify({
      welcome: { enabled: false, label: '', value: '', uuid: null, is_default: true },
      voicemail: { enabled: true, label: 'My voicemail', value: 'mine.wav', uuid: 'vm-1', is_default: false },
    }),
    call_forwarding: JSON.stringify({ status: 'online', busy_action: 'voicemail' }),
  };
};

export const PLAN_FEATURES = {
  account_setting: { access: { USER: { action: { view: true, add: true, edit: true, delete: true } }, ROLE: { action: { view: true, add: true, edit: true, delete: true } } }, action: { view: true, edit: true } },
  phone_system_action: { action: { view: true, edit: true } },
  settings: { action: { view: true, edit: true, greeting: { view: true, edit: true } } },
  virtual_numbers: { IS_SHOW: true, action: { view: true, buy: true, assign_number: true } },
};

export type ListFixture = {
  /** The signed-in person's role. Default ADMIN (the owner). */
  myRole?: 'ADMIN' | 'MANAGER' | 'SUB-ADMIN' | 'AGENT';
  /** The signed-in person's site. Default site-1. */
  mySite?: string;
  /** Extra active people appended to the roster (for the 200-row limit). */
  extraPeople?: number;
  manyRoles?: boolean;
  /** Every POST /api/user/list answers 500. */
  listFails?: boolean;
  /** The paged list carries last_login_at (a fixed backend). Default false, as live. */
  pagedHasLastLogin?: boolean;
  /** POST /api/invite/resend answers ok:false (link made, e-mail not sent). */
  resendNoMail?: boolean;
  /** POST /api/invite/resend is refused with this message (429). */
  resendRefused?: string;
  /** Person uuids whose suspend is refused (403). */
  suspendRefused?: string[];
  /** Person uuid the bulk role change refuses (403, names them in data.user_uuid). */
  roleRefused?: string;
  /** Removed people already on the Removed tab. */
  removed?: Array<{ uuid: string; first: string; last: string; restoreUntil: string }>;
};

export type ListMock = {
  calls: { url: string; method: string; body: Json | null; query: string; at: number }[];
  count: (suffix: string, pred?: (call: ListMock['calls'][number]) => boolean) => number;
  people: P[];
};

export async function installListMocks(page: Page, fx: ListFixture = {}): Promise<ListMock> {
  await page.route((url) => url.hostname !== 'localhost', (route) => route.abort());
  await mockApi(page, {});
  const people = basePeople();
  for (let i = 0; i < (fx.extraPeople || 0); i += 1) {
    people.push({
      uuid: `x${String(i).padStart(4, '0')}-0000-0000-0000-000000000000`, first: 'Extra', last: `Person ${String(i).padStart(3, '0')}`,
      email: `extra${i}@example.invalid`, role: 'AGENT', roleUuid: AGENT_ROLE_UUID, site: 0, ext: String(3000 + i),
      login: null, state: 'ACTIVE', status: 'ACTIVE',
    });
  }
  const removed = (fx.removed || []).map((r) => ({ ...r }));
  const myRole = fx.myRole || 'ADMIN';
  const mock: ListMock = {
    calls: [],
    count: (suffix, pred) => mock.calls.filter((c) => c.url.endsWith(suffix) && (!pred || pred(c))).length,
    people,
  };

  const userInfo = () => {
    const me = people[0];
    return ok({
      ...record(me, { withLogin: true }),
      role: myRole,
      company_uuid: COMPANY_UUID,
      device_token: 'eeeeeeee-0000-0000-0000-000000000005',
      plan_info: { dataValues: { licenses: 500 } },
      company_info: {
        uuid: COMPANY_UUID, name: 'Test company', free_did: true, is_trial: 'N',
        plan_features: PLAN_FEATURES,
        allow_country: [{ country_name: 'United States', country_prefix: '1', country_code_iso2: 'US', country_code_iso3: 'USA' }],
      },
      user_info: {
        uuid: ME_UUID, extension: '1001', first_name: 'Ada', last_name: 'Lovelace', email: 'ada@example.invalid',
        site_uuid: fx.mySite || 'site-1', site_detail: { name: 'Head office' },
        role: myRole, role_data: { name: myRole, permission: { plan_features: PLAN_FEATURES } },
      },
      greetings: {
        welcome: { enabled: false, label: '', value: '', uuid: null, is_default: true },
        voicemail: { enabled: true, label: 'My voicemail', value: 'mine.wav', uuid: 'vm-1', is_default: false },
        ring_tone: { enabled: false, label: '', value: '', uuid: null, is_default: true },
        hold: { enabled: false, label: '', value: '', uuid: null, is_default: true },
      },
      call_forwarding: { busy_action: 'voicemail', outgoing_calls: { enabled: true, default_caller_id: '', ring_out: false, region: 'GB' } },
      settings: {},
    });
  };

  await page.route('**/api/**', async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    const p = url.pathname;
    let body: Json | null = null;
    try { body = request.postDataJSON(); } catch { body = null; }
    mock.calls.push({ url: p, method: request.method(), body, query: url.search, at: Date.now() });
    const json = (payload: Json, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(payload) });
    const live = () => people.filter((x) => !removed.some((r) => r.uuid === x.uuid));

    if (p.endsWith('/api/user/info')) return json(userInfo());
    if (p.endsWith('/api/user/list')) {
      if (fx.listFails) return json({ success: false, message: 'The people list is unavailable right now.' }, 500);
      const q = String(body?.search || '').toLowerCase();
      const dropdown = body?.displayType === 'dropdown';
      const filter = Array.isArray(body?.filter) ? body!.filter : [];
      const siteFilter = filter.find((f: any) => f?.key === 'site_name')?.value || null;
      const all = live().filter((x) => !q || `${x.first} ${x.last} ${x.email} ${x.ext}`.toLowerCase().includes(q));
      const limit = Math.max(1, Number(body?.limit) || 50);
      const pageNo = Math.max(1, Number(body?.page) || 1);
      const slice = all.slice((pageNo - 1) * limit, pageNo * limit);
      if (dropdown) {
        return json(ok({ rows: slice.map((x) => ({ uuid: x.uuid, first_name: x.first, last_name: x.last, email: x.email, extension: x.ext, status: x.status, last_login_at: x.login, created_at: '2026-06-01T09:00:00.000Z' })) }));
      }
      return json(rows(slice.map((x) => record(x, { withLogin: Boolean(fx.pagedHasLastLogin), siteFilter })), all.length, Math.max(1, Math.ceil(all.length / limit))));
    }
    if (p.endsWith('/api/person/state')) return json(rows(live().filter((x) => x.state).map((x) => ({ uuid: x.uuid, state: x.state }))));
    if (p.endsWith('/api/person/scope')) return json(rows([]));
    if (p.endsWith('/api/invite/pending')) {
      return json(ok({ pending: live().filter((x) => x.invite).map((x, i) => ({ user_uuid: x.uuid, expired: x.invite!.expired, expires_at: new Date(Date.now() + (x.invite!.expired ? -1 : 1) * (i + 1) * 86_400_000).toISOString(), sent_at: new Date(Date.now() - 2 * 86_400_000).toISOString() })) }));
    }
    if (p.endsWith('/api/invite/resend')) {
      if (fx.resendRefused) return json({ success: false, message: fx.resendRefused }, 429);
      return json(ok({ ok: !fx.resendNoMail, email: 'x@example.invalid', expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString() },
        fx.resendNoMail ? 'The link was made, but the e-mail could not be sent. Please try again in a minute.' : 'We sent them a new link. It works for 7 days.'));
    }
    if (p.endsWith('/api/site/list')) return json(rows(SITES));
    if (p.endsWith('/api/tenant/department/list')) return json(rows(GROUPS(myRole === 'SUB-ADMIN' ? ME_UUID : null)));
    if (p.endsWith('/api/user/role/list') || p.endsWith('/api/user/roles')) return json(rows(fx.manyRoles ? [...ROLES, ...EXTRA_ROLES] : ROLES));
    if (p.endsWith('/api/user/assign-role-bulk-users')) {
      const users: string[] = Array.isArray(body?.users) ? body!.users : [];
      const known = ROLES.concat(EXTRA_ROLES).some((r) => (r.type === 'custom' ? r.uuid : r.role_uuid) === body?.role_uuid);
      if (!known) return json({ success: false, message: 'Role does not exist' }, 422);
      if (fx.roleRefused && users.includes(fx.roleRefused)) {
        return json({ success: false, message: 'That person is outside your scope.', data: { user_uuid: fx.roleRefused } }, 403);
      }
      return json(ok({}, 'Role assigned successfully.'));
    }
    if (p.includes('/api/person/suspend/')) {
      const id = p.split('/').pop() || '';
      if ((fx.suspendRefused || []).includes(id)) return json({ success: false, message: 'You cannot suspend this person.' }, 403);
      const x = people.find((y) => y.uuid === id); if (x) x.state = 'SUSPENDED';
      return json(ok({}, 'Suspended'));
    }
    if (p.includes('/api/person/sign-out/')) return json(ok({ sessions_ended: 1 }));
    if (p.includes('/api/person/reactivate/')) return json(ok({}, 'Reactivated'));
    if (p.endsWith('/api/user/list-deleted')) {
      return json(ok({ rows: removed.map((r) => ({ uuid: r.uuid, first_name: r.first, last_name: r.last, email: '', extension: '', role: 'AGENT', deleted_at: new Date(Date.now() - 3600_000).toISOString(), restore_until: r.restoreUntil })), restore_window_hours: 72 }));
    }
    if (request.method() === 'DELETE' || /\/api\/user\/(delete|remove)/.test(p)) {
      const id = p.split('/').pop() || '';
      const x = people.find((y) => y.uuid === id);
      if (x) removed.push({ uuid: x.uuid, first: x.first, last: x.last, restoreUntil: new Date(Date.now() + 71 * 3600_000).toISOString() });
      return json(ok({}, 'Removed'));
    }
    if (p.endsWith('/api/numbers/list')) {
      const all = [
        { uuid: 'n-free', did_number: '+13235550177', did_name: 'Spare DID', user_uuid: null, forward_call_actions: null, owner_type: null, owner_uuid: null, features: null, buy_date: '2026-08-01' },
        { uuid: 'n-queue', did_number: '+12135103420', did_name: 'Main DID', user_uuid: null, forward_call_actions: JSON.stringify({ call_handling: { business_hours: { type: 'QUEUE', value: 'queue-1' } } }), owner_type: 'queue', owner_uuid: 'queue-1', features: null, buy_date: '2026-08-01' },
        { uuid: 'n-grace', did_number: '+12135550101', did_name: 'Line', user_uuid: OTHER_UUID, forward_call_actions: null, owner_type: 'person', owner_uuid: OTHER_UUID, features: null, buy_date: '2026-08-01' },
      ];
      const list = body?.type === 'inventory' ? all.filter((n) => !n.user_uuid && !n.forward_call_actions) : all;
      return json(rows(list));
    }
    if (p.endsWith('/api/did/released-number-listing')) {
      return json(rows([{ uuid: 'rel-1', did_number: '+14155550199', did_name: 'Old line', user_name: 'Alan Turing' }]));
    }
    if (p.endsWith('/api/tenant/user/company-settings/list')) return json(ok({ sections: {} }));
    return route.fallback();
  });

  /* Every toast the page shows, in order, even ones replaced a moment later. */
  await page.addInitScript(() => {
    (window as any).__toasts = [];
    const seen = new WeakSet<Element>();
    const scan = () => {
      document.querySelectorAll('.Toastify__toast').forEach((el) => {
        if (seen.has(el)) return;
        seen.add(el);
        (window as any).__toasts.push((el.textContent || '').trim());
      });
    };
    new MutationObserver(scan).observe(document, { childList: true, subtree: true });
  });
  return mock;
}

export async function openPeople(page: Page, fx: ListFixture = {}, path = '/admin-settings/people') {
  const mock = await installListMocks(page, fx);
  await signedIn(page);
  await page.goto(path);
  await page.getByRole('tab', { name: /^Active/ }).waitFor({ timeout: 30_000 });
  if (!fx.listFails) await page.getByText('Grace Hopper').first().waitFor({ timeout: 30_000 });
  return mock;
}

export const toasts = (page: Page): Promise<string[]> => page.evaluate(() => (window as any).__toasts || []);
