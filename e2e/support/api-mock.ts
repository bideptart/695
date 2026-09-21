import type { Page, Route } from '@playwright/test';

/*
 * The mocked API.
 *
 * Every shape here was read out of this repository - src/services/api/axios.tsx
 * for the envelope and headers, and the page components for each body. Nothing
 * was recorded from the live API and nothing here calls it. Where a shape is a
 * guess it says so beside the line.
 *
 * The envelope the client reads is res.data.data.result for a single object and
 * res.data.data.result.rows for a list (src/hooks/use-user-details.ts:20,
 * src/pages/directory/people-rows.ts:252).
 */

export const TOKEN = 'e2e-fake-jwt-token';
export const ORG_UUID = 'a894b6f1-9b23-48e7-b3be-36297753d991';
export const COMPANY_UUID = '11111111-2222-3333-4444-555555555555';
export const ME_UUID = 'aaaaaaaa-0000-0000-0000-000000000001';
export const OTHER_UUID = 'bbbbbbbb-0000-0000-0000-000000000002';
export const AGENT_ROLE_UUID = 'cccccccc-0000-0000-0000-000000000003';
export const OWNER_ROLE_UUID = 'dddddddd-0000-0000-0000-000000000004';
export const VALID_OTP = '123456';

type Json = Record<string, unknown>;

/** What the client unwraps: { status, message, data: { result } }. */
const ok = (result: unknown, message = 'Success'): Json => ({
  status: true,
  message,
  data: { result },
});

const rows = (list: unknown[]): Json => ok({ rows: list, total: list.length, totalPages: 1, count: list.length });

/** Anything the page has not been taught. An empty list is safe for both readers. */
const EMPTY = ok({ rows: [], total: 0, totalPages: 1, count: 0 });

export type Refusal = { status: number; body: Json };

/** The server's refusal shape: PermissionGuard.ts returns success:false + message. */
export const refusal = (message: string, permission?: string, status = 403): Refusal => ({
  status,
  body: { success: false, message, ...(permission ? { permission } : {}) },
});

/* The exact guard strings the router asks for, from src/router/index.tsx:
   people -> account_setting.access.USER.action.view
   company phone rules -> phone_system_action.action.view
   my greetings -> settings.action.greeting.view
   Roles is adminOnly, which useCompanyFeatures reads off user_info.role. */
const PLAN_FEATURES = {
  account_setting: {
    access: {
      USER: { action: { view: true, add: true, edit: true, delete: true } },
      ROLE: { action: { view: true, add: true, edit: true, delete: true } },
    },
    action: { view: true, edit: true },
  },
  phone_system_action: { action: { view: true, edit: true } },
  settings: { action: { view: true, edit: true, greeting: { view: true, edit: true } } },
};

export type MockOptions = {
  /** Paths (suffix match on the URL) that must be refused, and with what. */
  refuse?: Record<string, Refusal>;
  /** Make a company setting locked, so a personal control cannot be edited. */
  lockVoicemailGreeting?: boolean;
  /** How many OTP attempts are left after a wrong code. */
  otpAttemptsRemaining?: number;
  /** Sign in as somebody who is NOT an administrator. Used for the refusals. */
  notAnAdmin?: boolean;
  /**
   * The C12 restore refusal, which `refuse` cannot express: the SAME path has
   * to answer differently depending on what was sent.
   *
   * A plain restore is refused with 409 EXTENSION_TAKEN_SINCE_REMOVAL offering
   * `next`. A restore carrying `use_next_free_extension` succeeds — unless
   * `staysTaken` is set, in which case it is refused again with the SAME
   * number, which is the stale-offer case the screen must not loop on.
   */
  extensionTakenOnRestore?: { next: string; staysTaken?: boolean };
};

export type Recorder = {
  /** Every /api/ request the app made, in order. */
  calls: { url: string; method: string; body: Json | null }[];
  /** The last body posted to a path (suffix match). */
  lastBody(pathSuffix: string): Json | null;
  /** How many times a path was posted to. */
  count(pathSuffix: string): number;
};

const person = (uuid: string, first: string, last: string, role: string, roleUuid: string) => ({
  uuid,
  first_name: first,
  last_name: last,
  name: `${first} ${last}`,
  email: `${first.toLowerCase()}@example.invalid`,
  role,
  role_data: { name: role, uuid: roleUuid },
  custom_role_data: null,
  state: 'ACTIVE',
  extension: uuid === ME_UUID ? '1001' : '1002',
  user_info: { extension: uuid === ME_UUID ? '1001' : '1002' },
  site: { uuid: 'site-1', name: 'Head office', city: 'London', country: 'GB' },
  last_login_at: '2026-09-20T09:00:00.000Z',
});

const ROLES = [
  { uuid: OWNER_ROLE_UUID, role_uuid: OWNER_ROLE_UUID, name: 'ACCOUNT_OWNER', label: 'ACCOUNT_OWNER', display: 'Account owner', type: 'system', value: OWNER_ROLE_UUID },
  { uuid: AGENT_ROLE_UUID, role_uuid: AGENT_ROLE_UUID, name: 'AGENT', label: 'AGENT', display: 'Agent', type: 'system', value: AGENT_ROLE_UUID },
];

/* The settings tree the lock is read from: src/lib/company-rule-flags.ts reads
   node.locked === true. Greeting slots read greetings.<slot>.override. */
const companySections = (lockVoicemail: boolean) => ({
  sections: {
    greetings: {
      settings: {
        voicemail: { value: 'company-voicemail.wav', locked: lockVoicemail, override: !lockVoicemail },
        welcome: { value: '', locked: false, override: true },
        hold: { value: '', locked: false, override: true },
        ring_tone: { value: '', locked: false, override: true },
      },
      version: 3,
      updated_at: '2026-09-20T12:00:00.000Z',
      updated_by_name: 'Priya Nair',
    },
    operational_hours: { settings: { enabled: true, locked: false }, version: 2, updated_at: '2026-09-20T12:00:00.000Z', updated_by_name: 'Priya Nair' },
    recording: { settings: { mode: 'off', locked: false }, version: 2, updated_at: '2026-09-20T12:00:00.000Z', updated_by_name: 'Priya Nair' },
    display_number: { settings: {}, version: 1, updated_at: null, updated_by_name: null },
    transcription: { settings: {}, version: 1, updated_at: null, updated_by_name: null },
    ai_call_monitoring: { settings: {}, version: 1, updated_at: null, updated_by_name: null },
  },
});

/**
 * Install the mock. Returns a recorder so a test can assert what was SENT, not
 * only what was drawn - a screen that renders a success toast without ever
 * posting is exactly the failure this project keeps finding.
 */
export async function mockApi(page: Page, options: MockOptions = {}): Promise<Recorder> {
  const recorder: Recorder = {
    calls: [],
    lastBody(suffix) {
      for (let i = recorder.calls.length - 1; i >= 0; i -= 1) {
        if (recorder.calls[i].url.includes(suffix)) return recorder.calls[i].body;
      }
      return null;
    },
    count(suffix) {
      return recorder.calls.filter((c) => c.url.includes(suffix)).length;
    },
  };

  // Third parties the app loads but the journeys do not need. Left to reach the
  // internet they turn every run into a timing accident.
  await page.route(/challenges\.cloudflare\.com|accounts\.google\.com|fonts\.googleapis\.com|fonts\.gstatic\.com|gstatic\.com/, (route) => route.abort());
  // socket.io retries 99999 times (src/lib/utils.ts:572). Cut it off.
  await page.route(/socket\.io|\/ws(\?|$)/, (route) => route.abort());

  await page.route('**/api/**', async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathname = url.pathname;
    let body: Json | null = null;
    try {
      body = request.postDataJSON() as Json;
    } catch {
      body = null;
    }
    recorder.calls.push({ url: pathname, method: request.method(), body });

    const refuse = options.refuse || {};
    for (const suffix of Object.keys(refuse)) {
      if (pathname.endsWith(suffix)) {
        const r = refuse[suffix];
        await route.fulfill({ status: r.status, contentType: 'application/json', body: JSON.stringify(r.body) });
        return;
      }
    }

    const json = (payload: Json, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(payload) });

    switch (true) {
      /* --- sign in ------------------------------------------------------- */
      case pathname.endsWith('/api/login'):
        return json(ok({
          auth: {
            uuid: ME_UUID,
            email: String(body?.email || 'owner@example.invalid'),
            first_name: 'Ada',
            last_name: 'Lovelace',
            company_uuid: COMPANY_UUID,
            payment_verified: true,
            free_did: true,
            role: 'ACCOUNT_OWNER',
          },
          token: TOKEN,
        }));

      case pathname.endsWith('/api/send-otp'):
        return json(ok({ otp_required: true, skip_reason: null }, 'OTP sent successfully'));

      case pathname.endsWith('/api/verify-otp'): {
        if (String(body?.otp || '') === VALID_OTP) {
          return json(ok({ token: TOKEN, auth: { uuid: ME_UUID, company_uuid: COMPANY_UUID, payment_verified: true, free_did: true } }, 'OTP Verified successfully'));
        }
        const remaining = options.otpAttemptsRemaining ?? 2;
        return route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({ status: false, message: 'That code is not right.', data: { remainingAttempts: remaining } }),
        });
      }

      case pathname.endsWith('/api/logout'):
        return json(ok({}, 'Logged out'));

      /* --- startup ------------------------------------------------------- */
      /* This one endpoint is both the org id AND the whole-app boot gate:
         OrganizationProvider renders a full-page loader until it has a Stripe
         publishable key (src/context/organization-context.tsx:265). A mock
         without one leaves the app on a spinner forever. */
      case pathname.includes('/organisation/get-meta-data'):
        return json(ok({
          uuid: ORG_UUID,
          source_name: 'Test company',
          organization_name: 'Test company',
          fav_title: 'Test company',
          fav_icon: '',
          small_logo: '',
          large_logo: '',
          stripe_publish_key: 'pk_test_e2e0000000000000000000000',
        }));

      case pathname.endsWith('/api/user/info'):
        return json(ok({
          ...person(ME_UUID, 'Ada', 'Lovelace', 'ACCOUNT_OWNER', OWNER_ROLE_UUID),
          company_uuid: COMPANY_UUID,
          /* AuthProvider sends anyone whose company has no main number to
             /phone-lines-auth and nowhere else (src/auth/auth-provider.tsx:30),
             so without this the app never reaches any of these screens. */
          company_info: {
            uuid: COMPANY_UUID,
            name: 'Test company',
            free_did: true,
            is_trial: 'N',
            plan_features: PLAN_FEATURES,
          },
          user_info: {
            extension: '1001',
            first_name: 'Ada',
            last_name: 'Lovelace',
            email: 'ada@example.invalid',
            // useCompanyFeatures reads admin-ness off this one string.
            role: options.notAnAdmin ? 'AGENT' : 'ADMIN',
            role_data: { name: options.notAnAdmin ? 'AGENT' : 'ADMIN', permission: { plan_features: options.notAnAdmin ? {} : PLAN_FEATURES } },
          },
          greetings: {
            welcome: { enabled: false, label: '', value: '', uuid: null, is_default: true },
            voicemail: { enabled: true, label: 'My voicemail', value: 'mine.wav', uuid: 'vm-1', is_default: false },
            ring_tone: { enabled: false, label: '', value: '', uuid: null, is_default: true },
            hold: { enabled: false, label: '', value: '', uuid: null, is_default: true },
          },
          call_forwarding: { busy_action: 'voicemail', outgoing_calls: { enabled: true, default_caller_id: '', ring_out: false, region: 'GB' } },
          settings: {},
        }));

      case pathname.endsWith('/api/main-site-info'):
        return json(ok({ uuid: 'site-1', name: 'Head office' }));

      case pathname.endsWith('/api/site/list'):
        return json(rows([
          { uuid: 'site-1', name: 'Head office', city: 'London', country: 'GB', is_main: true, label: 'Head office', value: 'site-1' },
        ]));

      /* --- people -------------------------------------------------------- */
      case pathname.endsWith('/api/user/list'):
        return json(rows([
          person(ME_UUID, 'Ada', 'Lovelace', 'ACCOUNT_OWNER', OWNER_ROLE_UUID),
          person(OTHER_UUID, 'Grace', 'Hopper', 'AGENT', AGENT_ROLE_UUID),
        ]));

      case pathname.endsWith('/api/user/add-member'):
        return json(ok({ createdUsers: [{ uuid: 'new-person-uuid', email: String((body?.users as any)?.[0]?.email || '') }] }, 'People added'));

      case pathname.endsWith('/api/user/assign-role-bulk-users'):
        return json(ok({ updated: (body?.users as string[])?.length ?? 1 }, 'Role assigned successfully.'));

      case pathname.endsWith('/api/user/role/list'):
      case pathname.endsWith('/api/user/roles'):
        return json(rows(ROLES));

      case pathname.endsWith('/api/person/state'):
        return json(rows([]));

      case pathname.endsWith('/api/user/scopes'):
        return json(ok({ rows: [], is_administrator: true, scope: { kind: 'account' } }));

      case pathname.endsWith('/api/invite/pending'):
        return json(rows([]));

      /* Spare seats, so the Add-people wizard does not route through Stripe.
         The maths is licence total minus used, and the smaller of that and the
         reported free count (add-user-info/index.tsx:192). */
      case pathname.endsWith('/api/user/current-plan-detail'):
        return json(ok({
          current_plan_details: { original_price: 0, discount_enabled: false, discount_price: 0 },
          license_detail: { total_licenses: 10, used_licenses: 2, free_licenses: 8, free_revoked_licenses: 0 },
        }));

      /* The platform's own check on an email or extension before the wizard
         will move on. 200 here means "nobody has this". */
      case pathname.endsWith('/api/user/validate'):
        return json(ok({ available: true }));

      /* --- company and personal settings --------------------------------- */
      case pathname.endsWith('/api/tenant/user/company-settings/list'):
        return json(ok(companySections(!!options.lockVoicemailGreeting)));

      case pathname.endsWith('/api/tenant/user/company-settings/save'):
        return json(ok({ section: body?.section, version: Number(body?.version || 0) + 1 }, 'Saved'));

      case pathname.endsWith('/api/update-user-setting'):
        return json(ok({ key: body?.key, value: body?.value }, 'Saved'));

      /* --- removed people, and the 72-hour restore ------------------------ */
      case pathname.endsWith('/api/user/list-deleted'):
        return json(ok({
          restore_window_hours: 72,
          rows: [{
            uuid: OTHER_UUID,
            first_name: 'Grace',
            last_name: 'Hopper',
            email: 'grace@example.invalid',
            extension: '2001',
            role: 'AGENT',
            deleted_at: '2026-09-20T09:00:00.000Z',
            restore_until: '2026-09-23T09:00:00.000Z',
          }],
        }));

      case pathname.includes('/api/user/restore/'): {
        const taken = options.extensionTakenOnRestore;
        if (!taken) return json(ok({}, 'Person restored'));
        const accepted = Boolean((body as any)?.use_next_free_extension);
        if (accepted && !taken.staysTaken) return json(ok({}, 'Person restored'));
        /* The shape emitted by C12RestoreService.planRestore. */
        return json({
          success: false,
          message: `Extension 2001 now belongs to Cy Reed. Restore Grace Hopper on ${taken.next}, the next free extension, or free 2001 first.`,
          data: {
            code: 'EXTENSION_TAKEN_SINCE_REMOVAL',
            holder: { kind: 'user', name: 'Cy Reed', extension: '2001' },
            person: { uuid: OTHER_UUID, name: 'Grace Hopper', extension: '2001' },
            next_free_extension: taken.next,
            retry: { use_next_free_extension: true },
          },
        } as Json, 409);
      }

      /* --- everything else ----------------------------------------------- */
      default:
        return json(EMPTY);
    }
  });

  return recorder;
}

/**
 * Skip the sign-in journey and arrive already signed in.
 *
 * Written once into storage rather than as an init script on purpose: an init
 * script runs again after every reload, and signing out reloads the page. The
 * sign-out journey would then put the session straight back and pass whatever
 * the product did.
 */
export async function signedIn(page: Page) {
  await page.goto('/');
  await page.evaluate(
    ([token, org]) => {
      window.localStorage.setItem('ucaas-public-token', token);
      window.localStorage.setItem('org_uuid', org);
    },
    [TOKEN, ORG_UUID],
  );
}
