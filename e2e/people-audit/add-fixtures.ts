import { expect, type Locator, type Page, type Route } from '@playwright/test';
import { mockApi, signedIn, ME_UUID, OTHER_UUID, COMPANY_UUID, AGENT_ROLE_UUID, OWNER_ROLE_UUID } from '../support/api-mock';

/* Mocks for the Add people wizard audit (area "add"). Everything not on the
   local preview is cut off, Stripe is a stub, and every money and carrier
   call is answered here, so nothing can reach a real host. */

export type Json = Record<string, any>;
const ok = (result: unknown, message = 'Success') => ({ status: true, success: true, message, data: { message, result } });
const rows = (list: unknown[]) => ok({ rows: list, total: list.length, totalPages: 1, count: list.length });
const fail = (message: string, data: Json | null = null) => ({ success: false, message, ...(data ? { data } : {}) });

export const ROLES = [
  { uuid: OWNER_ROLE_UUID, role_uuid: OWNER_ROLE_UUID, name: 'ADMIN', label: 'ADMIN', type: 'system', value: OWNER_ROLE_UUID },
  { uuid: AGENT_ROLE_UUID, role_uuid: AGENT_ROLE_UUID, name: 'AGENT', label: 'AGENT', type: 'system', value: AGENT_ROLE_UUID },
];

const BASE_SITES = [
  { uuid: 'site-1', name: 'Head office', city: 'London', country: 'GB' },
  { uuid: 'site-2', name: 'Manchester', city: 'Manchester', country: 'GB' },
  { uuid: 'site-3', name: 'Remote (US East)', city: 'New York', country: 'US' },
];
/* 30 locations; the 30th is called "7" (no letter, one character). */
export const MANY_SITES = [
  ...BASE_SITES,
  ...Array.from({ length: 26 }, (_, i) => ({ uuid: `site-${i + 4}`, name: `Branch ${String(i + 4).padStart(2, '0')}`, city: 'Leeds', country: 'GB' })),
  { uuid: 'site-30', name: '7', city: 'Bristol', country: 'GB' },
];

const ROSTER = [
  { uuid: ME_UUID, first_name: 'Ada', last_name: 'Lovelace', email: 'ada@example.invalid', extension: '1001', role: 'ADMIN', state: 'ACTIVE', site: { uuid: 'site-1', name: 'Head office' } },
  { uuid: OTHER_UUID, first_name: 'Grace', last_name: 'Hopper', email: 'grace@example.invalid', extension: '1002', role: 'AGENT', state: 'ACTIVE', site: { uuid: 'site-1', name: 'Head office' } },
];

export const REMOVED = [
  { uuid: 'gone-1', first_name: 'Rita', last_name: 'Removed', email: 'rita.removed@example.invalid', extension: '1777', role: 'AGENT', deleted_at: new Date(Date.now() - 3600_000).toISOString(), restore_until: new Date(Date.now() + 70 * 3600_000).toISOString() },
];

/* The company's own unassigned local numbers: US and GB. */
export const INVENTORY = [
  { uuid: 'n-us-1', did_number: '+12135550100', did_type: 'L', type: 'P', did_country: 'US', did_state: 'California', user_uuid: null, forward_call_actions: null },
  { uuid: 'n-us-2', did_number: '+12135550101', did_type: 'L', type: 'P', did_country: 'US', did_state: 'California', user_uuid: null, forward_call_actions: null },
  { uuid: 'n-gb-1', did_number: '+442079460000', did_type: 'L', type: 'P', did_country: 'GB', did_state: 'London', user_uuid: null, forward_call_actions: null },
];

/* For the "Give a number" window: 30 numbers, one forwarded, one Grace's. */
export const ALL_NUMBERS = [
  { uuid: 'all-fwd', did_number: '+12135550200', did_name: 'Main line', did_type: 'L', type: 'P', did_country: 'US', user_uuid: null, forward_call_actions: '{"type":"ivr"}' },
  { uuid: 'all-grace', did_number: '+12135550201', did_name: 'Grace desk', did_type: 'L', type: 'P', did_country: 'US', user_uuid: OTHER_UUID, User: { first_name: 'Grace', last_name: 'Hopper' } },
  ...Array.from({ length: 28 }, (_, i) => ({ uuid: `all-${i}`, did_number: `+1213555${String(300 + i).padStart(4, '0')}`, did_name: '', did_type: 'L', type: 'P', did_country: 'US', user_uuid: null, forward_call_actions: null })),
];

export type AddOpts = {
  /** No free seats, so the payment step appears. */
  paid?: boolean;
  /** The plan's seat cap as both answers carry it. `null` = none set. Default 50. */
  planCap?: number | null;
  trial?: boolean;
  manySites?: boolean;
  tax?: 'ok' | 'fail';
  taxCurrency?: string;
  /** Delay the quote for this many seats, in ms. */
  taxDelay?: Record<number, number>;
  /** How add-member answers the first request. */
  addMember?: 'ok' | 'payment-required' | '3ds';
  /** Emails the server's field check says are taken. */
  takenEmails?: string[];
  /** did/assign-number fails for these people (by first name). */
  assignFailFor?: string[];
  inventory?: Json[];
  /** Plan expiry, days from today. Default 15. */
  expiryDays?: number;
};

export type Rec = { url: string; path: string; method: string; body: any; at: number };
export type Recorder = {
  calls: Rec[];
  bodies(pathSuffix: string): any[];
  count(pathSuffix: string): number;
};

/* Stripe.js stub: enough for Elements to mount, and a 3-D Secure confirm that succeeds. */
const STRIPE_STUB = `
(function(){
  function el(){ return { mount(){}, unmount(){}, destroy(){}, on(){ return this; }, off(){ return this; }, once(){ return this; }, update(){}, clear(){}, focus(){}, blur(){}, collapse(){} }; }
  window.Stripe = function(){
    var els = { create: function(){ return el(); }, getElement: function(){ return null; }, update: function(){}, fetchUpdates: function(){ return Promise.resolve({}); } };
    return {
      elements: function(){ return els; },
      createToken: function(){ return Promise.resolve({ token: { id: 'tok_e2e' } }); },
      createPaymentMethod: function(){ return Promise.resolve({ paymentMethod: { id: 'pm_e2e_new' } }); },
      confirmCardPayment: function(cs){ window.__confirmed3ds = cs; return Promise.resolve({ paymentIntent: { id: 'pi_e2e_3ds', status: 'succeeded' } }); },
      handleCardAction: function(){ return Promise.resolve({ paymentIntent: { id: 'pi_e2e_3ds', status: 'requires_confirmation' } }); },
      registerAppInfo: function(){}, _registerWrapper: function(){},
    };
  };
  window.Stripe.version = 3;
})();`;

export async function installAddMocks(page: Page, opts: AddOpts = {}): Promise<Recorder> {
  const rec: Recorder = {
    calls: [],
    bodies(suffix) {
      return rec.calls.filter((c) => c.path.endsWith(suffix) || c.path.includes(suffix)).map((c) => c.body);
    },
    count(suffix) {
      return rec.calls.filter((c) => c.path.endsWith(suffix) || c.path.includes(suffix)).length;
    },
  };

  await page.route((url) => url.hostname !== 'localhost', (route) => route.abort());
  await page.route(/js\.stripe\.com/, (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: STRIPE_STUB }));
  await mockApi(page, {});

  const cap = opts.planCap === undefined ? 50 : opts.planCap;
  const sites = opts.manySites ? MANY_SITES : BASE_SITES;
  const free = opts.paid ? 0 : 8;
  const expiry = new Date(Date.now() + (opts.expiryDays ?? 15) * 86_400_000).toISOString().slice(0, 10);
  let addMemberCalls = 0;

  const PLAN_FEATURES = {
    account_setting: { access: { USER: { action: { view: true, add: true, edit: true, delete: true } }, ROLE: { action: { view: true, add: true, edit: true, delete: true } } }, action: { view: true, edit: true } },
    phone_system_action: { action: { view: true, edit: true } },
    settings: { action: { view: true, edit: true } },
    virtual_numbers: { IS_SHOW: true, action: { view: true, buy: true, assign_number: true } },
  };

  const userInfo = () =>
    ok({
      ...ROSTER[0],
      user_uuid: ME_UUID,
      company_uuid: COMPANY_UUID,
      device_token: 'eeeeeeee-0000-0000-0000-000000000005',
      role_uuid: OWNER_ROLE_UUID,
      role_data: { name: 'ADMIN', uuid: OWNER_ROLE_UUID },
      plan_info: { dataValues: { licenses: cap } },
      company_info: {
        uuid: COMPANY_UUID, name: 'Test company', free_did: true,
        is_trial: opts.trial ? 'Y' : 'N', plan_status: 'ACTIVE',
        plan_features: PLAN_FEATURES,
        allow_country: [
          { country_name: 'United States', country_prefix: '1', country_code_iso2: 'US', country_code_iso3: 'USA' },
          { country_name: 'United Kingdom', country_prefix: '44', country_code_iso2: 'GB', country_code_iso3: 'GBR' },
        ],
      },
      user_info: {
        uuid: ME_UUID, extension: '1001', first_name: 'Ada', last_name: 'Lovelace', email: 'ada@example.invalid',
        site_uuid: 'site-1', site_detail: { name: 'Head office' },
        role: 'ADMIN', role_data: { name: 'ADMIN', permission: { plan_features: PLAN_FEATURES } },
      },
      greetings: {},
      call_forwarding: { busy_action: 'voicemail', outgoing_calls: { enabled: true, default_caller_id: '', ring_out: false, region: 'GB' } },
      settings: {},
    });

  await page.route('**/api/**', async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    const p = url.pathname;
    let body: any = null;
    try {
      body = request.postDataJSON();
    } catch {
      body = null;
    }
    rec.calls.push({ url: request.url(), path: p, method: request.method(), body, at: Date.now() });
    const json = (payload: Json, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(payload) });

    if (p.endsWith('/api/user/info')) return json(userInfo());
    if (p.endsWith('/api/user/list')) return json(rows(ROSTER));
    if (p.endsWith('/api/user/list-deleted')) return json(ok({ restore_window_hours: 72, rows: REMOVED }));
    if (p.endsWith('/api/invite/pending')) return json(ok({ pending: [] }));
    if (p.endsWith('/api/user/role/list') || p.endsWith('/api/user/roles')) return json(rows(ROLES));
    if (p.endsWith('/api/site/list')) {
      /* The server's own paging: parseInt(x, 25), 25 by default. */
      const length = parseInt(String(body?.length ?? '25'), 25) || 25;
      const pageNo = parseInt(String(body?.page ?? '1'), 25) || 1;
      const slice = sites.slice((pageNo - 1) * length, pageNo * length);
      return json(ok({ page: pageNo, limit: length, total: sites.length, totalPages: Math.ceil(sites.length / length), rows: slice }));
    }
    if (p.endsWith('/api/user/current-plan-detail')) {
      return json(ok({
        current_plan_details: {
          original_price: 25, discount_enabled: false, discount_price: 0, plan_duration: 1,
          plan_expiration_date: expiry, licenses_limit: cap, is_trial: opts.trial ? 'Y' : 'N', plan_status: 'ACTIVE',
        },
        license_detail: { total_licenses: 10, used_licenses: 10 - free, free_licenses: free, free_revoked_licenses: 0, revoked_licenses: 0, payable_licenses: 10 },
      }));
    }
    if (p.endsWith('/api/user/validate')) {
      const value = String(body?.value || '').toLowerCase();
      if (body?.type === 'email' && (opts.takenEmails || []).includes(value)) {
        return json(fail('Email already exists!'), 422);
      }
      return json(ok({ available: true }));
    }
    if (p.endsWith('/api/plan/calculate-tax')) {
      const units = Number(body?.licenses) || 0;
      const delay = opts.taxDelay?.[units];
      if (delay) await new Promise((r) => setTimeout(r, delay));
      if (opts.tax === 'fail') return json(fail('Tax service unavailable'), 500);
      const sub = 12.5 * units;
      return json(ok({
        plan_cost: 25, per_license_cost: 12.5, licenses: units, sub_total: sub.toFixed(2), tax_amount: (sub * 0.1).toFixed(2),
        tax_percentage: '10.00', total_amount: (sub * 1.1).toFixed(2), currency: opts.taxCurrency || 'usd', tax_calculation_id: 'taxcalc_e2e',
      }));
    }
    if (p.endsWith('/api/card/list')) {
      return json(rows([{ uuid: 'card-1', id: 'pm_saved_4242', payment_method_id: 'pm_saved_4242', last4: '4242', brand: 'visa' }]));
    }
    if (p.endsWith('/api/user/add-member')) {
      addMemberCalls += 1;
      const users = (body?.users as any[]) || [];
      const created = () => ok({
        requires_action: false,
        client_secret: null,
        createdUsers: users.map((u, i) => ({ uuid: `new-${i}`, first_name: u.first_name, last_name: u.last_name, email: u.email, extension: u.extension })),
      }, 'People added. We sent them a link to choose a password. It works for 3 days.');
      if (opts.addMember === 'payment-required' && !body?.payment) return json(fail('Payment is required for this transaction.'), 422);
      if (opts.addMember === '3ds' && body?.payment && !body.payment.status) {
        return json(ok({ requires_action: true, client_secret: 'pi_e2e_3ds_secret_abc' }, 'Payment needs confirming'));
      }
      void addMemberCalls;
      return json(created());
    }
    if (p.endsWith('/api/numbers/list')) {
      if (body?.type === 'inventory') {
        const list = opts.inventory || INVENTORY;
        const pageNo = Number(body?.page) || 1;
        const limit = Number(body?.limit) || 25;
        return json(ok({ rows: list.slice((pageNo - 1) * limit, pageNo * limit), total: list.length, totalPages: Math.ceil(list.length / limit), page: pageNo, limit }));
      }
      const pageNo = Number(body?.page) || 1;
      const limit = Number(body?.limit) || 25;
      return json(ok({ rows: ALL_NUMBERS.slice((pageNo - 1) * limit, pageNo * limit), total: ALL_NUMBERS.length, totalPages: Math.ceil(ALL_NUMBERS.length / limit), page: pageNo, limit }));
    }
    if (p.endsWith('/api/did/remove-forward-call-actions')) return json(ok({}, 'Forwarding removed'));
    if (p.includes('/api/did/assign-did')) return json(ok({}, 'Number assigned successfully'));
    if (p.endsWith('/api/didw/group-types')) return json(rows([{ id: 'gt-global', name: 'Global' }, { id: 'gt-local', name: 'Local' }, { id: 'gt-mobile', name: 'Mobile' }]));
    if (p.endsWith('/api/didw/region-list')) {
      return json(rows(body?.country_iso === 'GB' ? [{ id: 'reg-ldn', name: 'London' }] : [{ id: 'reg-ca', name: 'California' }, { id: 'reg-ny', name: 'New York' }]));
    }
    if (p.endsWith('/api/didw/nanpa/prefix')) return json(rows([{ id: 'npa-213', npanxx: '213555' }, { id: 'npa-310', npanxx: '310555' }]));
    if (p.endsWith('/api/didw/group')) {
      return json(rows(body?.country_iso === 'GB'
        ? [{ id: 'grp-ldn', prefix: '20', area_name: 'London', features: ['voice'], needs_registration: false }]
        : [{ id: 'grp-1', prefix: '213', area_name: 'Los Angeles', features: ['voice', 'sms'], needs_registration: false }]));
    }
    if (p.endsWith('/api/didw/available')) {
      const gb = body?.group_id === 'grp-ldn';
      return json(rows(Array.from({ length: 12 }, (_, i) => ({ id: `avail-${gb ? 'gb' : 'us'}-${i}`, number: gb ? `+44207946${String(1000 + i)}` : `+1213555${String(1000 + i)}` }))));
    }
    if (p.endsWith('/api/didw/reservation/general')) {
      const ids = (body?.available_did_id as string[]) || [];
      return json(ok({ rows: ids.map((id) => ({ reservation_id: `res-${id}`, available_did_id: id, expire_at: '2026-10-05T14:32:00.000Z' })) }));
    }
    if (p.endsWith('/api/didw/entitlement')) return json(ok({ total: 1, used: 0, remaining: 1, can_claim_included: true }));
    if (p.endsWith('/api/did/assign-number')) {
      const users = (body?.users as any[]) || [];
      const failing = users.filter((u) => (opts.assignFailFor || []).some((n) => String(u?.name || '').startsWith(n)));
      if (failing.length && failing.length === users.length) {
        return json(fail('Unable to assign number(s).', { successCount: 0, errorCount: users.length, errors: ['Unable to process DID order'] }), 422);
      }
      if (failing.length) return json(ok({ successCount: users.length - failing.length, errorCount: failing.length, errors: ['Unable to process DID order'] }, 'Partial success while assigning numbers'));
      return json(ok({}, 'Number assigned successfully'));
    }
    return route.fallback();
  });
  return rec;
}

/* ---------------------------------------------------------------- helpers */

export async function openPeople(page: Page, opts: AddOpts = {}) {
  const api = await installAddMocks(page, opts);
  await signedIn(page);
  await page.goto('/admin-settings/people');
  await page.getByRole('button', { name: 'Add people' }).waitFor({ timeout: 30_000 });
  return api;
}

export async function openWizard(page: Page, opts: AddOpts = {}) {
  const api = await openPeople(page, opts);
  await page.getByRole('button', { name: 'Add people' }).click();
  const dialog = page.getByRole('dialog').filter({ hasText: 'Add people' }).first();
  await dialog.waitFor();
  await dialog.locator('input[placeholder="First name"]').first().waitFor();
  await page.waitForTimeout(600);
  return { api, dialog };
}

export async function fillPerson(dialog: Locator, person: { first: string; last: string; email: string; ext?: string }) {
  await dialog.locator('input[placeholder="First name"]:visible').first().fill(person.first);
  await dialog.locator('input[placeholder="Last name"]:visible').first().fill(person.last);
  await dialog.locator('input[placeholder="name@company.com"]:visible').first().fill(person.email);
  if (person.ext) await dialog.locator('input[placeholder="Extension"]:visible').first().fill(person.ext);
}

export async function fillPeople(page: Page, dialog: Locator, people: Array<{ first: string; last: string; email: string; ext?: string }>) {
  const add = dialog.getByRole('button', { name: 'Add another person' });
  for (let i = 1; i < people.length; i += 1) await add.click();
  for (let i = 0; i < people.length; i += 1) {
    await dialog.getByRole('button', { name: new RegExp(`^Go to (Person ${i + 1}|.*)`) }).nth(i).click();
    await page.waitForTimeout(150);
    await fillPerson(dialog, people[i]);
  }
  await page.waitForTimeout(900);
}

export const continueBtn = (dialog: Locator) => dialog.getByRole('button', { name: /Save & Continue/ }).last();
export const stepTwoLede = (dialog: Locator) => dialog.getByText('How should they sign in?');

/** Step 1 → step 2 → Add N people (free seats). */
export async function addFree(page: Page, dialog: Locator) {
  await continueBtn(dialog).click();
  const add = dialog.getByRole('button', { name: /^Add \d+ (person|people)/ });
  await expect(add).toBeEnabled({ timeout: 15_000 });
  await add.click();
}

/** Step 1 → step 2 → payment → pay with the saved card. */
export async function payWithSavedCard(page: Page, dialog: Locator) {
  await continueBtn(dialog).click();
  await dialog.getByRole('button', { name: /Continue to payment/ }).click();
  await dialog.getByText('4242').first().click({ timeout: 20_000 });
  const pay = dialog.getByRole('button', { name: /^Pay/ }).last();
  await expect(pay).toBeEnabled({ timeout: 15_000 });
  await pay.click();
}

/** Inside the viewport, and not covered by something else at its centre. */
export async function inViewport(page: Page, loc: Locator) {
  return loc.evaluate((node) => {
    const r = node.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    return r.width > 0 && r.top >= -1 && r.left >= -1 && r.bottom <= vh + 1 && r.right <= vw + 1;
  });
}
