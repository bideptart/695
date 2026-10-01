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
/** This browser's session row, as /api/user/info reports it in `device_token`. */
export const SESSION_UUID = 'eeeeeeee-0000-0000-0000-000000000005';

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

/* The fax line the mocked person owns, and the party they fax. */
export const FAX_LINE = '+12125550100';
export const FAX_LINE_2 = '+13105550144';

/* What a plan with fax and number-buying adds to the tree. The Fax tab and
   Inbox itself read messages.action.send_fax (src/pages/inbox/index.tsx); the
   "Add a fax line" item reads virtual_numbers.action.assign_number AND .buy
   (src/pages/admin-settings/people/people-screen.tsx). */
const FAX_FEATURES = {
  messages: { IS_SHOW: true, action: { send_fax: true } },
  virtual_numbers: { IS_SHOW: true, action: { view: true, buy: true, assign_number: true } },
};

const faxThreads = (count: number) =>
  Array.from({ length: count }, (_, i) => {
    const them = `+1415555${String(1000 + i)}`;
    const status = i % 7 === 3 ? 'failed' : i % 2 ? 'received' : 'delivered';
    return {
      _id: `thread-${i}`,
      faxMessageId: `${FAX_LINE.slice(1)}_${them.slice(1)}`,
      from: FAX_LINE,
      to: them,
      metaData: {
        lastMessage: status,
        direction: i % 2 ? 'inbound' : 'outbound',
        timestamp: new Date(Date.UTC(2026, 8, 30, 12, 0) - i * 3_600_000).toISOString(),
      },
    };
  });

const faxMessages = (faxMessageId: string, count: number, extras: { failedFax?: boolean; settledFax?: boolean } = {}) => {
  const [ours, theirs] = faxMessageId.split('_').map((digits) => `+${digits}`);
  return Array.from({ length: count }, (_, i) => {
    /* `failedFax` makes the newest fax one we sent that failed - the fax
       "Send again" is offered on - whatever its position would have made it. */
    const forcedFailure = Boolean(extras.failedFax) && i === count - 1;
    const outbound = forcedFailure || i % 2 === 0;
    const failed = forcedFailure || i % 6 === 4;
    /* `settledFax` makes the oldest fax one the carrier cut short: five pages
       asked for and charged, three sent, and the bill settled on three
       (docs/FAX-V2-CONTRACT.md, section 2). */
    const settled = extras.settledFax && i === 0
      ? { pageCount: 5, carrierPageCount: 3, settledPages: 3, faxCost: 0.035, settledCost: 0.021 }
      : {};
    return {
      _id: `fax-${i}`,
      faxId: `fax-${i}`,
      faxMessageId,
      direction: outbound ? 'outbound' : 'inbound',
      from: outbound ? ours : theirs,
      to: outbound ? theirs : ours,
      status: failed ? 'failed' : outbound ? 'delivered' : 'received',
      failureReason: failed ? 'receiver_call_dropped' : null,
      pageCount: (i % 9) + 1,
      /* One deliberately long name: file names are the customer's, not ours. */
      fileName: i === 1 ? 'Master services agreement - countersigned copy with all annexes (final) (2).pdf' : `document-${i}.pdf`,
      storedMediaUrl: `https://api.example.invalid/api/media/direct/c/fax/document-${i}.pdf`,
      faxCost: outbound ? Number((((i % 9) + 1) * 0.007).toFixed(3)) : null,
      createdAt: new Date(Date.UTC(2026, 8, 28, 9, 0) + i * 5_400_000).toISOString(),
      ...settled,
    };
  });
};

/* What the fax endpoints remember between requests, as the real services do:
   which idempotency keys have been used, and how many faxes are unread in each
   conversation. One per page, so two tests never share it. The behaviour is
   docs/FAX-V2-CONTRACT.md sections 1, 3 and 4 - written from that page, since
   the server halves were being built at the same time as this mock. */
type FaxState = { usedKeys: Set<string>; sends: number; unread: number[]; arrived: Set<number> };
const faxStates = new WeakMap<Page, FaxState>();
const newFaxState = (unread: number[] = []): FaxState => ({ usedKeys: new Set(), sends: 0, unread: [...unread], arrived: new Set() });
const faxState = (page: Page): FaxState => {
  const state = faxStates.get(page);
  if (!state) throw new Error('mockApi(page) has to be installed before the fax mock is used');
  return state;
};

/** A fax arrives in a conversation (by its position in the list) while the page is open. */
export const faxArrives = (page: Page, conversation = 0, faxes = 1) => {
  const state = faxState(page);
  state.unread[conversation] = (state.unread[conversation] ?? 0) + faxes;
  state.arrived.add(conversation);
};

const FAX_KEY_SHAPE = /^[A-Za-z0-9_-]{16,64}$/;
const FAX_DIRECTIONS = ['outbound', 'inbound'];
const FAX_STATUSES = ['delivered', 'received', 'failed', 'pending'];
/* A fax endpoint's refusal, as default-api's FaxController writes it - the
   message is under `error`, not at the top where `refusal()` above puts it. */
const faxError = (message: string) => ({ success: false, error: { message } });

/* A fax line and an ordinary number, as POST /api/numbers/list sends them
   (default-api DidController.list: the row's own columns plus the joined User
   and Site). The fax row is the first real one on the live site with the
   person changed: bought for one person, type "P", no call routing at all, and
   `features: ["fax"]`. The ordinary row is what the rest of that list looks
   like: type "F", `features: null`, routing set. */
export const FAX_NUMBER_ROW = {
  uuid: 'did-fax-0001',
  did_number: '+16146359495',
  did_name: 'Fax DID',
  did_type: 'L',
  is_fax_enabled: 1,
  type: 'P',
  did_country: 'United States',
  did_state: 'OH',
  did_city: 'Columbus',
  buy_date: '2026-10-01',
  renewal_date: '2026-10-31',
  monthly_cost: 0,
  forward_call_actions: null,
  outgoing_call_recording: null,
  user_uuid: OTHER_UUID,
  site_uuid: 'site-1',
  owner_type: 'person',
  owner_uuid: OTHER_UUID,
  features: ['fax'],
  did_status_response: null,
  User: { first_name: 'Grace', last_name: 'Hopper', email: 'grace@example.invalid', extension: '1002' },
  Site: { name: 'Head office' },
};

export const VOICE_NUMBER_ROW = {
  uuid: 'did-voice-0001',
  did_number: '+12135103420',
  did_name: 'Main DID',
  did_type: 'L',
  is_fax_enabled: 0,
  type: 'F',
  did_country: 'United States',
  did_state: 'CA',
  did_city: 'Los Angeles',
  buy_date: '2026-08-01',
  renewal_date: '2026-11-01',
  monthly_cost: 0,
  forward_call_actions: JSON.stringify({
    call_handling: { business_hours: { type: 'QUEUE', value: 'queue-1', name: 'Front desk' } },
  }),
  outgoing_call_recording: null,
  user_uuid: null,
  site_uuid: 'site-1',
  owner_type: 'queue',
  owner_uuid: 'queue-1',
  features: null,
  did_status_response: null,
  User: null,
  Site: { name: 'Head office' },
};

/* A voice number nobody has pointed anywhere: no person, no call handling.
   This is the row "Not routed" is for. */
export const UNROUTED_NUMBER_ROW = {
  ...VOICE_NUMBER_ROW,
  uuid: 'did-voice-0002',
  did_number: '+13235550177',
  did_name: 'Spare DID',
  forward_call_actions: null,
  owner_type: null,
  owner_uuid: null,
};

/* The server's add-on catalogue row for fax (GET /api/company-addon/catalogue,
   from the addon_catalogue table). The price really is 0 there - an unset
   column, not a free product - and it is not sold from the Add-ons screen. The
   reason is the live sentence as far as it was quoted to us; its ending is a
   guess. */
export const FAX_CATALOGUE_ROW = {
  id: 'fax',
  name: 'Internet fax',
  price: 0,
  setup_fee: 0,
  per: 'number',
  max_qty: 0,
  purchasable: false,
  reason: 'Bought on the Numbers page, where the number itself is chosen. Price not set here.',
};

export type MockOptions = {
  /** The company's numbers, as POST /api/numbers/list returns them. Unset, the list is empty as before. */
  numbers?: Json[];
  /** The server's add-on catalogue rows. Unset, the catalogue is empty as before. */
  addonCatalogue?: Json[];
  /**
   * What the plan lets an admin do to a number (plan_features.virtual_numbers.action),
   * on top of view / buy / assign_number. Only read together with `fax`, which is
   * what puts virtual_numbers on the plan at all.
   */
  numberActions?: Record<string, boolean>;
  /** Give the company a fax plan, a fax line, conversations and number stock. */
  fax?: {
    threads?: number;
    faxesPerThread?: number;
    numbersOnOffer?: number;
    /** The signed-in person has no fax line of their own. */
    noLines?: boolean;
    /** The plan and role do NOT carry "send fax". The line alone has to be enough. */
    planWithoutFax?: boolean;
    /** Unread faxes per conversation, by position in the list: [0, 2] gives the second one two. */
    unread?: number[];
    /** The newest fax of every conversation is one we sent that failed. */
    failedFax?: boolean;
    /** The oldest fax of every conversation was cut short by the carrier and its bill settled. */
    settledFax?: boolean;
    /**
     * How POST /api/fax/send behaves. Left out, every fax is sent - once per
     * `idempotency_key`: a key seen before is answered `duplicate: true`.
     *
     * 'conflict'    - 409 "This fax is already being sent." every time.
     * 'answer-lost' - the first request is carried out, then the connection
     *                 drops before the answer. Later requests are answered.
     */
    send?: 'conflict' | 'answer-lost';
  };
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

  /* Fax: what its endpoints remember starts empty for every page, and the
     composer PUTs its PDF to the address /api/media/upload/url hands out
     below, which is not under /api/ - without this the send never starts. */
  faxStates.set(page, newFaxState(options.fax?.unread));
  await page.route('https://upload.example.invalid/**', (route) => route.fulfill({ status: 200, body: '' }));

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
          /* The uuid of THIS signed-in session. The real endpoint always sends
             it (default-api UserController.info: device_token = the session
             row AuthMiddleware matched the token to), and POST /api/logout
             cannot end one session without it: its validator requires
             device_securities to name at least one. Left out, the portal has
             nothing valid to send, so sign-out could never reach the server
             here whatever the product did. */
          device_token: SESSION_UUID,
          /* AuthProvider sends anyone whose company has no main number to
             /phone-lines-auth and nowhere else (src/auth/auth-provider.tsx:30),
             so without this the app never reaches any of these screens. */
          company_info: {
            uuid: COMPANY_UUID,
            name: 'Test company',
            free_did: true,
            is_trial: 'N',
            plan_features: options.fax
              ? {
                  ...PLAN_FEATURES,
                  ...FAX_FEATURES,
                  ...(options.fax.planWithoutFax ? { messages: { IS_SHOW: false, action: {} } } : {}),
                  ...(options.numberActions ? { virtual_numbers: { IS_SHOW: true, action: { ...FAX_FEATURES.virtual_numbers.action, ...options.numberActions } } } : {}),
                }
              : PLAN_FEATURES,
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

      /* --- fax -------------------------------------------------------------
         Shapes from src/pages/inbox/{index,list-item,fax-content}.tsx and
         src/pages/directory/add-fax-line-dialog.tsx: lists are
         result.rows; the number search is result as a bare array. */
      case pathname.endsWith('/api/fax/did/number/assigned'):
        if (!options.fax || options.fax.noLines) return json(rows([]));
        return json(rows([
          { uuid: 'fax-line-1', did_number: FAX_LINE, did_name: 'Fax DID' },
          { uuid: 'fax-line-2', did_number: FAX_LINE_2, did_name: 'Fax DID' },
        ]));

      /* Each row carries metaData.unread, and the result unreadTotal - the
         sum over the fax line (contract section 3). */
      case pathname.endsWith('/api/fax/to-number-list'): {
        if (!options.fax) return json(rows([]));
        const state = faxState(page);
        const list = faxThreads(options.fax.threads ?? 3).map((thread, i) => ({
          ...thread,
          metaData: {
            ...thread.metaData,
            ...(state.arrived.has(i) ? { lastMessage: 'received', direction: 'inbound' } : {}),
            unread: state.unread[i] ?? 0,
          },
        }));
        const unreadTotal = list.reduce((sum, thread) => sum + thread.metaData.unread, 0);
        return json(ok({ rows: list, total: list.length, totalPages: 1, count: list.length, unreadTotal }));
      }

      /* filters.direction and filters.status narrow the conversation; anything
         else in them is a 422. Reading page 1 marks the conversation read,
         unless the body says `peek: true` (contract sections 3 and 4). */
      case pathname.endsWith('/api/fax/list'): {
        const filters = (body?.filters || {}) as Record<string, unknown>;
        const id = String(filters.faxMessageId || '');
        if (!options.fax || !id) return json(rows([]));
        if (filters.direction !== undefined && !FAX_DIRECTIONS.includes(String(filters.direction))) {
          return json(faxError('That is not a fax direction'), 422);
        }
        if (filters.status !== undefined && !FAX_STATUSES.includes(String(filters.status))) {
          return json(faxError('That is not a fax status'), 422);
        }
        const state = faxState(page);
        const conversation = faxThreads(options.fax.threads ?? 3).findIndex((thread) => thread.faxMessageId === id);
        if (conversation >= 0 && Number(body?.page ?? 1) === 1 && body?.peek !== true) state.unread[conversation] = 0;
        const final = ['delivered', 'received', 'failed'];
        const list = faxMessages(id, options.fax.faxesPerThread ?? 4, options.fax)
          .filter((fax) => !filters.direction || fax.direction === filters.direction)
          .filter((fax) => !filters.status || (filters.status === 'pending' ? !final.includes(fax.status) : fax.status === filters.status));
        return json(rows(list));
      }

      case pathname.endsWith('/api/fax/did/country/list'):
        return json(rows([{
          uuid: '99999999-0000-4000-8000-000000000001',
          country_name: 'United States',
          country_code_iso2: 'US',
          local: { cost: 10, setupFee: 0.79, isAvailable: true },
          toll_free: { cost: 20, setupFee: 1, isAvailable: true },
        }]));

      case pathname.endsWith('/api/fax/available-did-numbers'): {
        const code = String((body as any)?.national_destination_code || '212');
        const offered = Array.from({ length: options.fax?.numbersOnOffer ?? 12 }, (_, i) => ({
          phone_number: `+1${code}555${String(100 + i).padStart(4, '0')}`,
        }));
        return json(ok(offered));
      }

      case pathname.endsWith('/api/fax/reserve-did-number'):
        return json(ok({ reservation_id: 'reservation-1' }, 'Fax DID reserved successfully.'));

      /* One fax per idempotency_key (contract section 1). The answer is
         default-api's own shape - data.fax_details, not data.result - read off
         its FaxController and the contract. */
      case pathname.endsWith('/api/fax/send'): {
        const state = faxState(page);
        const key = body?.idempotency_key;
        if (key !== undefined && !FAX_KEY_SHAPE.test(String(key))) return json(faxError('That is not a valid idempotency key'), 422);
        if (options.fax?.send === 'conflict') return json(faxError('This fax is already being sent.'), 409);
        const pages = Number(body?.pageCount) || 1;
        const details = { fax_rate: 0.007, page_count: pages };
        if (key && state.usedKeys.has(String(key))) {
          return json({ success: true, data: { fax_details: { ...details, duplicate: true, usage_charge_deducted: false, fax_cost: 0 } } });
        }
        if (key) state.usedKeys.add(String(key));
        state.sends += 1;
        /* The fax went; the sender is never told. */
        if (options.fax?.send === 'answer-lost' && state.sends === 1) return route.abort('connectionreset');
        return json({ success: true, data: { fax_details: { ...details, fax_cost: Number((pages * 0.007).toFixed(4)), usage_charge_deducted: true } } });
      }

      case pathname.endsWith('/api/media/upload/url'):
        return json(ok({ url: 'https://upload.example.invalid/put-here', file_name: `e2e-${String(body?.file_name || 'file.pdf')}` }));

      /* --- numbers and add-ons ---------------------------------------------
         Only answered when a test supplies them, so every journey written
         before these existed still gets the empty list it was written against.
         `type` narrows the list the way DidController.list does: in_use is
         held by a person or routed somewhere, inventory is neither. */
      case pathname.endsWith('/api/numbers/list') && Array.isArray(options.numbers): {
        const all = options.numbers as any[];
        const used = (row: any) => Boolean(row?.user_uuid) || Boolean(row?.forward_call_actions);
        const type = String(body?.type || '');
        const wanted = type === 'in_use' ? all.filter(used) : type === 'inventory' ? all.filter((row) => !used(row)) : all;
        const search = String(body?.search || '').replace(/\s/g, '').toLowerCase();
        return json(rows(search ? wanted.filter((row) => `${row?.did_number}${row?.did_name}`.toLowerCase().includes(search)) : wanted));
      }

      case pathname.endsWith('/api/company-addon/catalogue') && Array.isArray(options.addonCatalogue):
        return json(ok({ addons: options.addonCatalogue }));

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
          current_plan_details: {
            original_price: 0, discount_enabled: false, discount_price: 0,
            /* The fax quote prorates over what is left of the billing period
               (src/lib/fax-pricing.ts): a one-month plan with 15 days to run. */
            plan_duration: 1,
            plan_expiration_date: new Date(Date.now() + 15 * 86_400_000).toISOString().slice(0, 10),
          },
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
