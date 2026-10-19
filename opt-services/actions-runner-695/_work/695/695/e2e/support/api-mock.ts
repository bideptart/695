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

type FaxFailureOption = { reason?: string | null; detail?: string | null; settledCost?: number | null };
const faxMessages = (faxMessageId: string, count: number, extras: { failedFax?: boolean; settledFax?: boolean; failure?: FaxFailureOption } = {}) => {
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
      failureReason: failed ? (forcedFailure && extras.failure && 'reason' in extras.failure ? extras.failure.reason : 'receiver_call_dropped') : null,
      /* The carrier's internal reason and the settled bill, when a journey says so. */
      ...(forcedFailure && extras.failure?.detail ? { failureDetail: extras.failure.detail } : {}),
      ...(forcedFailure && extras.failure && 'settledCost' in extras.failure ? { settledCost: extras.failure.settledCost } : {}),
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
type FaxState = {
  usedKeys: Set<string>;
  sends: number;
  unread: number[];
  arrived: Set<number>;
  /* The faxes that arrived while the page was open, by conversation: each is
     in that conversation's list from then on, with an id of its own. */
  arrivals: Map<number, { faxId: string; at: string }[]>;
  arrivalCount: number;
  /* The fax that is still on its way (`fax.inFlight`): how it stands now. */
  inFlight: { status: string; extra: Json; at: string };
};
const faxStates = new WeakMap<Page, FaxState>();
const newFaxState = (unread: number[] = []): FaxState => ({
  usedKeys: new Set(), sends: 0, unread: [...unread], arrived: new Set(), arrivals: new Map(), arrivalCount: 0,
  inFlight: { status: 'sending', extra: {}, at: new Date(Date.UTC(2026, 9, 2, 6, 0)).toISOString() },
});
const faxState = (page: Page): FaxState => {
  const state = faxStates.get(page);
  if (!state) throw new Error('mockApi(page) has to be installed before the fax mock is used');
  return state;
};

/**
 * A fax arrives in a conversation (by its position in the list) while the page
 * is open. The conversation's unread count goes up, and the fax is in its list
 * from then on. Returns the ids of the faxes that arrived - what the server's
 * `fax_received` event carries as `fax_id`.
 */
export const faxArrives = (page: Page, conversation = 0, faxes = 1): string[] => {
  const state = faxState(page);
  state.unread[conversation] = (state.unread[conversation] ?? 0) + faxes;
  state.arrived.add(conversation);
  const ids: string[] = [];
  for (let i = 0; i < faxes; i += 1) {
    state.arrivalCount += 1;
    const faxId = `fax-arrived-${state.arrivalCount}`;
    /* Later than every fax the conversation started with, and in order. */
    const at = new Date(Date.UTC(2026, 9, 1, 12, 0) + state.arrivalCount * 60_000).toISOString();
    state.arrivals.set(conversation, [...(state.arrivals.get(conversation) || []), { faxId, at }]);
    ids.push(faxId);
  }
  return ids;
};

/* The socket, for the journeys that need the server to say something first.
   Every other journey still has socket.io cut off (see mockApi). With
   `socket` set the page gets a server it can connect to: engine.io's
   long-polling transport, answered from here, which is all a socket.io client
   needs - it is told there is nothing to upgrade to. What the real services
   emit, and in what order, was read out of the running socket service: a
   notification of type T reaches the person's tabs as an event named T
   carrying the notification's `payload`, then `notification-unread`, after
   which the app asks for `notification-list` and is answered in its ack. */
type SocketState = { queue: string[]; waiting: ((packets: string) => void) | null; notifications: Json[]; connected: boolean; acks: Record<string, unknown> };
const socketStates = new WeakMap<Page, SocketState>();
const socketState = (page: Page): SocketState => {
  const state = socketStates.get(page);
  if (!state) throw new Error('mockApi(page, { socket: {} }) has to be installed before the socket mock is used');
  return state;
};
const flushSocket = (state: SocketState) => {
  if (!state.waiting || !state.queue.length) return;
  const deliver = state.waiting;
  state.waiting = null;
  deliver(state.queue.splice(0).join('\x1e'));
};

/** Has the page's socket finished connecting? Events sent before that are queued. */
export const socketConnected = (page: Page) => socketState(page).connected;

/** The server emits an event to this page's socket. */
export const socketEmits = (page: Page, event: string, payload?: unknown) => {
  const state = socketState(page);
  state.queue.push(`42${JSON.stringify(payload === undefined ? [event] : [event, payload])}`);
  flushSocket(state);
};

/**
 * The server says a fax has been received, the way it says everything else to
 * one person: the notification is stored for the bell, then `fax_received` and
 * `notification-unread` are emitted.
 *
 * `payload` is what the `fax_received` event carries. The contract's is
 * { type, did_number, from, fax_id, pages }; pass `null` for a server that
 * emits the event with nothing in it, in which case the sender is only in the
 * stored notification (`notice.from`).
 */
export const faxPushArrives = (
  page: Page,
  payload: Json | null,
  notice: { from: string; id?: string; didNumber?: string } | null = null,
) => {
  const state = socketState(page);
  if (notice) {
    state.notifications = [
      {
        _id: notice.id || `notice-${state.notifications.length + 1}`,
        type: 'fax_received',
        from: notice.from,
        didNumber: notice.didNumber ?? null,
        description: `You have received a fax from ${notice.from}`,
        unread: true,
        time: new Date().toISOString(),
      },
      ...state.notifications,
    ];
  }
  if (payload === null) socketEmits(page, 'fax_received');
  else socketEmits(page, 'fax_received', payload);
  socketEmits(page, 'notification-unread', { unread: state.notifications.filter((row) => row.unread).length, unreadSMS: 0 });
};

/**
 * The carrier reports how the fax that was still on its way (`fax.inFlight`)
 * ended: delivered, or failed with a reason. Nothing is pushed to the page -
 * a sent fax has no notice of its own - so the page only finds out by asking.
 */
export const faxSettles = (page: Page, status: 'delivered' | 'failed', extra: Json = {}) => {
  const state = faxState(page);
  state.inFlight = { status, extra, at: new Date(Date.UTC(2026, 9, 2, 6, 2)).toISOString() };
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

/* A catalogue as the server sends it once every card takes its figures from
   it: fax as an ordinary, purchasable add-on ("Fax line", per number, with a
   one-off fee), beside two others. The prices are deliberately not ones the
   portal ever held, so a figure on the page can only have come from here. */
export const FAX_LINE_CATALOGUE_ROW = {
  id: 'fax',
  name: 'Fax line',
  price: 9.5,
  setup_fee: 2,
  per: 'number',
  max_qty: 10,
  purchasable: true,
  reason: null,
  included: false,
  grants: { fax_included_pages: 700, fax_max_pages_per_fax: 60 },
};
export const COPILOT_CATALOGUE_ROW = {
  id: 'ai-copilot',
  name: 'AI Copilot',
  price: 11,
  setup_fee: 0,
  per: 'seat',
  max_qty: 0,
  purchasable: true,
  reason: null,
  included: false,
  grants: null,
};
export const COMPLIANCE_CATALOGUE_ROW = {
  id: 'compliance',
  name: 'Messaging compliance pack',
  price: 10,
  setup_fee: 25,
  per: 'brand',
  max_qty: 20,
  purchasable: true,
  reason: null,
  included: false,
  grants: null,
};

/* The licence when a test says nothing else: on sale, priced, none held. */
export const DEFAULT_FAX_LICENCE = {
  on_sale: true,
  reason: null as string | null,
  price: 10 as number | null,
  setup_fee: 0.79 as number | null,
  included_pages: null as number | null,
  max_pages_per_fax: null as number | null,
  max_lines: null as number | null,
  held: 0,
};

/* The plan period every quote is worked out over: a 30-day period with 15
   days left, so half a month is due. */
const PLAN_DAYS = 30;
const REMAINING_DAYS = 15;
const TAX_PERCENT = 10;
const cents = (value: number) => Number(value.toFixed(2));

/* What the licence and add-on endpoints remember between requests, as the
   real ones do: how many fax licences are held, a purchase still on its way,
   the add-on rows, and the company's numbers - which adding, reassigning and
   releasing a fax line change. One per page. */
type AccountState = {
  held: number;
  pending: { qty: number; arrives: 'never' | number; reads: number } | null;
  addons: any[];
  numbers: any[] | null;
  bought: number;
  /* Faxes sent since the page opened, with what each did to its line's allowance. */
  sent: { line: string; included_pages_used: number; charged_pages: number; allowance_remaining: number | null }[];
};
const accountStates = new WeakMap<Page, AccountState>();

const isFaxRow = (row: any) => [true, 1, '1', 'true'].includes(row?.is_fax_enabled);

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
    /** The plan carries text messages too, so the Inbox has an SMS tab beside the Fax one. */
    withSms?: boolean;
    /** Unread faxes per conversation, by position in the list: [0, 2] gives the second one two. */
    unread?: number[];
    /** The newest fax of every conversation is one we sent that failed. */
    failedFax?: boolean;
    /** The oldest fax of every conversation was cut short by the carrier and its bill settled. */
    settledFax?: boolean;
    /** With `failedFax`: why that fax failed, as the server reports it (`failureReason`, `failureDetail`, `settledCost`). */
    failure?: FaxFailureOption;
    /**
     * The first conversation holds one more fax: one we sent that is still on
     * its way ("sending") until `faxSettles` says how it ended. `fileName` is
     * the name the server kept for the document; `null` is a server that kept
     * none, which leaves only the name it was stored under.
     */
    inFlight?: { fileName?: string | null };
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
  /**
   * The fax licence, as POST /api/fax/licence reports it (docs/FAX-LICENCE-MODEL.md
   * and the answers default-api confirmed on 1 Oct 2026). Anything left out
   * takes the value in DEFAULT_FAX_LICENCE; `null` means "not set" and is sent
   * as null. `consumed` and `spare` are not set here: they are counted from the
   * fax lines in `numbers`, as the server counts them.
   *
   * With `fax` set and this left out, the licence is the default one - on sale,
   * none held - so a journey written before licences existed still reaches a
   * dialog that can sell one.
   */
  faxLicence?: {
    on_sale?: boolean;
    reason?: string | null;
    price?: number | null;
    setup_fee?: number | null;
    included_pages?: number | null;
    max_pages_per_fax?: number | null;
    max_lines?: number | null;
    /** Licences held when the page opens. */
    held?: number;
    /** Left out, it is worked out: on sale and under the limit. */
    can_buy?: boolean;
    /** Left out, it is worked out from the price and the fee. Null: the server sent none. */
    due_today_for_one?: number | null;
    /**
     * When a licence that has just been bought shows up in `held`.
     * 'at-once' (the default): by the time `buy` answers, as the server now does
     * for a card that succeeds straight away. A number N: on the Nth
     * `licence` request after the purchase - the payment webhook was slow.
     * 'never': the purchase is taken and the licence does not appear.
     */
    arrives?: 'at-once' | 'never' | number;
  };
  /** What POST /api/fax/assign-line answers instead of adding the line. */
  faxAssignLine?: Refusal;
  /**
   * The `result` of POST /api/fax/usage. Left out, the endpoint is not answered
   * (the portal then says nothing about usage) unless `faxLicence` is set, in
   * which case every fax line in `numbers` is listed with nothing used.
   */
  faxUsage?: Json;
  /**
   * The company's fax history: every row POST /api/fax/ledger could answer
   * with, in the contract's own field names (docs/FAX-ROUND-3.md, section C).
   * The endpoint narrows them by the request's days, line, direction and
   * status, sorts newest first and pages them, and sends somebody who may not
   * buy numbers only the rows of their own lines. Left out, the endpoint is
   * not answered.
   */
  faxLedger?: Json[];
  /** What POST /api/fax/send adds to `fax_details` about the allowance. */
  faxSendAllowance?: { included_pages_used: number; charged_pages: number; allowance_remaining: number | null };
  /**
   * Give the page a socket it can connect to (see `socketEmits`). Left out,
   * socket.io is cut off as before. `notifications` is what the bell's list
   * holds when the page opens.
   */
  socket?: { notifications?: Json[]; /** Fixed ack answers by event name, e.g. `park-lots`. */ acks?: Record<string, unknown> };
  /**
   * The numbers each person holds, by their uuid, as the `assigned_did` a
   * person record carries on POST /api/user/list. Unset, the rows carry none,
   * as before.
   */
  assignedDid?: Record<string, Json[]>;
  /**
   * What POST /api/did/user-assigned answers, by the `user_uuid` asked for
   * ('' for the signed-in person). Unset, the endpoint answers an empty list
   * as before.
   */
  userAssigned?: Record<string, Json[]>;
  /**
   * Buying a call number from our own stock (Numbers > Add number). Setting
   * this answers the endpoints the wizard reads: the countries, the number
   * types, the stock, the quote and the order.
   *
   * `quote` is what POST /api/did/billing-details says one number costs (the
   * shape DidwwControllerOwn.billingDetails sends); 'unavailable' answers 500.
   *
   * `order` is how POST /api/didw/create-order treats the amount the browser
   * sends (docs/FAX-ROUND-3.md, A3):
   *   'ignores'  - the server works the charge out itself and takes the order
   *                whatever amount came with it. The default.
   *   'refuses'  - an amount more than a cent from `serverAmount` is answered
   *                422 in the server's own sentence, which carries the right
   *                amount; the right amount, or none at all, is taken.
   * Either way the answer to an order that is taken says what was charged
   * (`amount`), the monthly price (`monthly_price`) and how many (`numbers`),
   * as the server half does.
   * After a refusal the quote answers with `quoteAfterRefusal`, when given -
   * the price changed between the quote and the order.
   */
  numberPurchase?: {
    quote?: Json | 'unavailable';
    order?: 'ignores' | 'refuses';
    serverAmount?: number;
    quoteAfterRefusal?: Json;
    stock?: Json[];
  };
  /**
   * Released numbers that can still be brought back (GET /api/did/pending-release,
   * POST /api/did/undo-release/:uuid). The endpoint is answered whenever
   * `numbers` is set; a number released during the journey joins the list.
   *
   * `coolingOffDays` is the server's figure for how long that is - 30 unless
   * a journey says otherwise, and `null` for a server that sends none.
   * `rows` are numbers already released when the page opens. `undo` is what
   * bringing a row back answers instead of doing it, by the row's uuid.
   */
  pendingRelease?: {
    coolingOffDays?: number | null;
    rows?: Json[];
    undo?: Record<string, Refusal>;
  };
  /** The plans on sale, as GET /api/plan/list returns them. Unset, the list is empty as before. */
  plans?: Json[];
  /**
   * More of what GET /api/user/info says about the COMPANY, laid over the
   * mock's own: `payment_verified` and `payment_status`, for the journeys
   * about the payment step. Unset, the company is as it was.
   */
  companyInfo?: Json;
  /**
   * The Messenger screen. It reads a second service (inbox-api: inboxes,
   * labels, teams, conversations) whose lists come in a different envelope -
   * `{ success, data, meta }` - and it does not open on the empty answer the
   * rest of this mock gives. Set, those lists are answered empty in their own
   * shape and the plan carries the chat feature, so a journey can open a
   * direct conversation with a colleague and type in it. Unset, nothing here
   * answers and every journey written before it is as it was.
   */
  messenger?: Record<string, never>;
  /**
   * Giving a person a NEW number from People (POST /api/did/assign-number),
   * with the lists its picker reads. Unset, none of it answers and every
   * journey written before it is as it was.
   *
   * The route orders a number with no payment, which the round-three server
   * allows only for the number a seat includes: a seat with none left is
   * refused 422 "This seat has no included number left. Buy a number for it
   * instead." (default-api helpers/exposure, DidController.assignNumbers).
   *
   *   newSeats  the two counts on each person POST /api/user/add-member
   *             creates, in order (`did_entitlement_total` and `_used`, which
   *             the real answer carries because it sends the whole new row).
   *             A `null` entry is a seat whose row carries neither count.
   *   refused   uuids of people whose seat has no included number left,
   *             whatever their row said.
   */
  includedNumbers?: {
    newSeats?: ({ total: number; used: number } | null)[];
    refused?: string[];
  };
  /** The company's saved cards, as POST /api/card/list returns them. */
  savedCards?: Json[];
  /** Add-on rows the company already holds (POST /api/company-addon/list). */
  heldAddons?: Json[];
  /**
   * `plan_info` on GET /api/user/info: the company's plan as that answer
   * carries it, with `plan_requests` for a plan change or a cancellation that
   * is waiting for the period to end. Unset, the answer carries none.
   */
  planInfo?: Record<string, Json>;
  /**
   * More of what POST /api/user/current-plan-detail answers, laid over the
   * mock's own: `current_plan_details` and `license_detail` are merged key by
   * key, anything else (`next_billing_details`, `next_bill`, `last_billing`)
   * is taken whole. Unset, the answer is as it was - and carries no
   * `next_bill`, which is the server before it sent one.
   */
  planDetail?: Record<string, Json>;
  /**
   * More of the company's feature tree (`company_info.plan_features` on GET
   * /api/user/info), laid over what the other options put there: the switches
   * a plan carries, or one an add-on purchase turned on. Unset, the tree is
   * as it was.
   */
  planFeatures?: Record<string, Json>;
  /**
   * The signed-in person's own `call_forwarding` and `settings` on GET
   * /api/user/info, in place of the defaults below. Unset, they are as they were.
   */
  myRecord?: { call_forwarding?: Json; settings?: Json };
  /**
   * Keep what POST /api/update-user-setting saves under `settings`, and answer
   * GET /api/user/info with it afterwards, the way the server does. Unset, the
   * record is fixed as before.
   */
  keepSettings?: boolean;
  /**
   * `stripe` on GET /api/user/info: the signed-in company's own Stripe mode and
   * publishable key (server patch apply-stripe-modes.sh). Unset, the answer
   * carries none, as before that patch.
   */
  companyStripe?: { mode: string; publish_key: string } | null;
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
  const record: { call_forwarding?: Json; settings?: Json } = { ...(options.myRecord || {}) };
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

  if (options.socket) {
    const state: SocketState = { queue: [], waiting: null, notifications: [...(options.socket.notifications || [])], connected: false, acks: { ...(options.socket.acks || {}) } };
    socketStates.set(page, state);
    /* Registered after the rule above, so for this page it is the one that runs. */
    await page.route(/\/socket\.io\//, async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const text = (body: string) =>
        route.fulfill({ status: 200, contentType: 'text/plain; charset=UTF-8', body }).catch(() => undefined);
      if (url.searchParams.get('transport') !== 'polling') return route.abort().catch(() => undefined);

      /* The handshake: a session, nothing to upgrade to, and pings so far
         apart that no journey has to answer one. */
      if (request.method() === 'GET' && !url.searchParams.get('sid')) {
        /* A page that was reloaded left a long poll waiting. Let it go, or it
           is handed the new connection's first packet and the new page never
           hears that it is connected. */
        if (state.waiting) {
          state.waiting('6');
          state.waiting = null;
        }
        state.queue = [];
        state.connected = false;
        return text(`0${JSON.stringify({ sid: 'e2e-engine', upgrades: [], pingInterval: 600_000, pingTimeout: 600_000, maxPayload: 1_000_000 })}`);
      }

      if (request.method() === 'POST') {
        for (const packet of String(request.postData() || '').split('\x1e')) {
          /* 40: the client joins the default namespace. */
          if (packet.startsWith('40')) {
            state.queue.push(`40${JSON.stringify({ sid: 'e2e-socket' })}`);
            state.connected = true;
          }
          /* 42<ack id>[event, ...]: something the app emits. Only the bell's
             list is answered; everything else is heard and left. */
          const emitted = /^42(\d+)(\[[\s\S]*)$/.exec(packet);
          if (emitted) {
            let event = '';
            try {
              event = String(JSON.parse(emitted[2])[0]);
            } catch {
              event = '';
            }
            if (event === 'notification-list') state.queue.push(`43${emitted[1]}${JSON.stringify([{ data: state.notifications }])}`);
            else if (event in state.acks) state.queue.push(`43${emitted[1]}${JSON.stringify([state.acks[event]])}`);
          }
        }
        flushSocket(state);
        return text('ok');
      }

      /* The long poll: answered when there is something to say. */
      if (state.waiting) state.waiting('6');
      if (state.queue.length) return text(state.queue.splice(0).join('\x1e'));
      const packets = await new Promise<string>((resolve) => {
        state.waiting = resolve;
      });
      return text(packets);
    });
  }

  /* Fax: what its endpoints remember starts empty for every page, and the
     composer PUTs its PDF to the address /api/media/upload/url hands out
     below, which is not under /api/ - without this the send never starts. */
  faxStates.set(page, newFaxState(options.fax?.unread));

  /* The licence model. `licenceOn` is whether the licence endpoints answer at
     all; without it they fall to the catch-all, as on a server without them. */
  const licenceOn = Boolean(options.faxLicence || options.fax);
  const licenceSetting = { ...DEFAULT_FAX_LICENCE, ...(options.faxLicence || {}) };
  const account: AccountState = {
    held: licenceSetting.held,
    pending: null,
    addons: [...((options.heldAddons as any[]) || [])],
    numbers: Array.isArray(options.numbers) ? [...(options.numbers as any[])] : null,
    bought: 0,
    sent: [],
  };
  accountStates.set(page, account);
  if (account.held > 0 && !account.addons.some((row) => row?.addon_id === 'fax')) {
    account.addons.push({
      uuid: 'addon-fax-held', addon_id: 'fax', name: 'Fax line', qty: account.held,
      unit_price: licenceSetting.price, setup_fee: licenceSetting.setup_fee, per: 'number',
      status: 'ACTIVE', starts_at: '2026-09-16', ends_at: null,
    });
  }
  const consumed = () => (account.numbers || []).filter(isFaxRow).length;
  const catalogueRow = (id: string): any =>
    ((options.addonCatalogue as any[]) || []).find((row) => row?.id === id) ??
    (id === 'fax' && licenceOn
      ? { id: 'fax', name: 'Fax line', price: licenceSetting.price, setup_fee: licenceSetting.setup_fee, per: 'number', max_qty: licenceSetting.max_lines ?? 0, purchasable: licenceSetting.on_sale, reason: licenceSetting.reason }
      : null);
  /* What one licence costs today, before tax: the rest of the period plus the
     one-off fee. Null where the server would not work one out. */
  const dueTodayForOne = () => {
    if (options.faxLicence && 'due_today_for_one' in options.faxLicence) return options.faxLicence.due_today_for_one ?? null;
    if (!licenceSetting.on_sale || licenceSetting.price === null) return null;
    if (licenceSetting.max_lines !== null && account.held >= licenceSetting.max_lines) return null;
    return cents((licenceSetting.price / PLAN_DAYS) * REMAINING_DAYS + (licenceSetting.setup_fee ?? 0));
  };
  const licenceAnswer = () => {
    const underLimit = licenceSetting.max_lines === null || account.held < licenceSetting.max_lines;
    return {
      on_sale: licenceSetting.on_sale,
      reason: licenceSetting.reason,
      price: licenceSetting.price,
      setup_fee: licenceSetting.setup_fee,
      included_pages: licenceSetting.included_pages,
      max_pages_per_fax: licenceSetting.max_pages_per_fax,
      max_lines: licenceSetting.max_lines,
      held: account.held,
      consumed: consumed(),
      spare: Math.max(0, account.held - consumed()),
      can_buy: options.faxLicence?.can_buy ?? (licenceSetting.on_sale && underLimit),
      plan_days: PLAN_DAYS,
      remaining_days: REMAINING_DAYS,
      due_today_for_one: dueTodayForOne(),
    };
  };
  const refused = (message: string, status = 422) => ({ status, body: { success: false, message } });
  /* What each seat includes and has used (`includedNumbers`), by person. */
  const includedSeats = new Map<string, { total: number; used: number }>();
  /* The numbers that have been released and can still be brought back. */
  const coolingOffDays = options.pendingRelease && 'coolingOffDays' in options.pendingRelease ? options.pendingRelease.coolingOffDays : 30;
  let pendingRelease: any[] = [...((options.pendingRelease?.rows as any[]) || [])];
  /* What the number order remembers: whether an amount has been refused, and
     how many orders were taken. */
  const numberOrder = { refused: false, placed: 0 };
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
          /* The plan block of the same answer (`plan_requests` is a plan
             change or a cancellation waiting for the period to end). Sent only
             where a journey asks for it. */
          ...(options.planInfo ? { plan_info: options.planInfo } : {}),
          ...(options.companyStripe ? { stripe: options.companyStripe } : {}),
          /* The uuid of THIS signed-in session. The real endpoint always sends
             it (default-api UserController.info: device_token = the session
             row AuthMiddleware matched the token to), and POST /api/logout
             cannot end one session without it: its validator requires
             device_securities to name at least one. Left out, the portal has
             nothing valid to send, so sign-out could never reach the server
             here whatever the product did. */
          device_token: SESSION_UUID,
          /* A plan with no ceiling on seats (`licenses: 0`), so the wizard
             lets a journey add two people at once. Sent only where a journey
             gives people new numbers. */
          ...(options.includedNumbers ? { plan_info: { dataValues: { licenses: 0 } } } : {}),
          /* The app opens its socket only for somebody with a SIP domain
             (src/context/socket-events-context.tsx). Sent only where a journey
             asked for a socket, so every other one is as it was. */
          ...(options.socket ? { sip_credentials: { domain: 'e2e.sip.invalid' } } : {}),
          /* AuthProvider sends anyone whose company has no main number to
             /phone-lines-auth and nowhere else (src/auth/auth-provider.tsx:30),
             so without this the app never reaches any of these screens. */
          company_info: {
            uuid: COMPANY_UUID,
            name: 'Test company',
            free_did: true,
            is_trial: 'N',
            /* The countries the number picker offers. Sent only where a
               journey gives somebody a new number. */
            ...(options.includedNumbers ? { allow_country: [{ country_name: 'United States', country_prefix: '1', country_code_iso2: 'US', country_code_iso3: 'USA' }] } : {}),
            plan_features: {
              ...(options.fax
                ? {
                    ...PLAN_FEATURES,
                    ...FAX_FEATURES,
                    ...(options.fax.planWithoutFax ? { messages: { IS_SHOW: false, action: {} } } : {}),
                    ...(options.fax.withSms ? { messages: { IS_SHOW: true, action: { ...FAX_FEATURES.messages.action, send_message: true } } } : {}),
                    ...(options.numberActions ? { virtual_numbers: { IS_SHOW: true, action: { ...FAX_FEATURES.virtual_numbers.action, ...options.numberActions } } } : {}),
                  }
                : PLAN_FEATURES),
              /* The chat feature, where a journey opens the Messenger. */
              ...(options.messenger ? { chat: { IS_SHOW: true, action: { view: true }, access: { DIRECT_MESSAGE: true, TEAM_MESSAGE: true, UPLOAD_FILES: true } } } : {}),
              ...(options.planFeatures || {}),
            },
            /* What a journey says about the company itself (own block: portal
               security, the payment step). */
            ...(options.companyInfo || {}),
          },
          user_info: {
            extension: '1001',
            first_name: 'Ada',
            last_name: 'Lovelace',
            email: 'ada@example.invalid',
            /* The number wizard fills its Site box from the person's own site
               and loops for ever when they have none, which no real person is
               without. Sent only where a journey buys a number. */
            ...(options.numberPurchase ? { site_uuid: 'site-1', site_detail: { name: 'Head office' } } : {}),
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
          ...record,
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
            ...(options.fax?.inFlight && i === 0 ? { lastMessage: state.inFlight.status, direction: 'outbound', timestamp: state.inFlight.at } : {}),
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
        const [ours, theirs] = id.split('_').map((digits) => `+${digits}`);
        const arrivedHere = (conversation >= 0 ? state.arrivals.get(conversation) || [] : []).map((fax, i) => ({
          _id: fax.faxId,
          faxId: fax.faxId,
          faxMessageId: id,
          direction: 'inbound',
          from: theirs,
          to: ours,
          status: 'received',
          failureReason: null,
          pageCount: 2,
          fileName: `received-${i + 1}.pdf`,
          storedMediaUrl: `https://api.example.invalid/api/media/direct/c/fax/received-${i + 1}.pdf`,
          faxCost: null,
          createdAt: fax.at,
        }));
        /* The fax still on its way, in the first conversation. Its document
           is stored under a random name; `fileName` is the one it had when it
           was attached, as the server kept it. */
        const inFlightHere = options.fax.inFlight && conversation === 0
          ? [{
              _id: 'fax-in-flight',
              faxId: 'fax-in-flight',
              faxMessageId: id,
              direction: 'outbound',
              from: ours,
              to: theirs,
              status: state.inFlight.status,
              failureReason: null,
              pageCount: 1,
              ...(options.fax.inFlight.fileName === null ? {} : { fileName: options.fax.inFlight.fileName ?? 'fax-test-page.pdf' }),
              storedMediaUrl: 'https://api.example.invalid/api/media/direct/c/fax/21281509-6f1c-4c1e-9d3a-7b0c5a1e2f33.pdf',
              faxCost: 0.007,
              createdAt: new Date(Date.UTC(2026, 9, 2, 6, 0)).toISOString(),
              ...state.inFlight.extra,
            }]
          : [];
        const list = [...faxMessages(id, options.fax.faxesPerThread ?? 4, options.fax), ...arrivedHere, ...inFlightHere]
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
        /* What the send did to the line's allowance, when a test says so - and
           the usage answer follows it, as the real one does. */
        const allowance = options.faxSendAllowance || {};
        if (options.faxSendAllowance) account.sent.push({ line: String(body?.from || ''), ...options.faxSendAllowance });
        return json({ success: true, data: { fax_details: { ...details, ...allowance, fax_cost: Number((pages * 0.007).toFixed(4)), usage_charge_deducted: true } } });
      }

      /* --- fax licences ------------------------------------------------------
         docs/FAX-LICENCE-MODEL.md, "What each service does - default-api", with
         the envelope and refusals default-api confirmed on 1 Oct 2026. */
      case pathname.endsWith('/api/fax/licence') && licenceOn: {
        /* A licence that was bought and is on its way arrives on the Nth look. */
        if (account.pending && account.pending.arrives !== 'never') {
          account.pending.reads += 1;
          if (account.pending.reads >= account.pending.arrives) {
            account.held += account.pending.qty;
            account.pending = null;
          }
        }
        return json(ok(licenceAnswer()));
      }

      case pathname.endsWith('/api/fax/assign-line') && licenceOn: {
        if (options.faxAssignLine) return json(options.faxAssignLine.body, options.faxAssignLine.status);
        if (!licenceSetting.on_sale) return json(refused('Fax lines are not on sale.').body, 422);
        if (account.held - consumed() <= 0) return json(refused('No fax licence is spare.', 409).body, 409);
        const holder = String(body?.assign_to_user_uuid || ME_UUID);
        if (![ME_UUID, OTHER_UUID].includes(holder)) return json(refused('That person is not on this account.').body, 422);
        const uuid = `did-fax-new-${(account.numbers || []).length + 1}`;
        const row = {
          ...FAX_NUMBER_ROW,
          uuid,
          did_number: String(body?.did_number || ''),
          did_name: 'Fax DID',
          user_uuid: holder,
          owner_uuid: holder,
          User: holder === OTHER_UUID
            ? { first_name: 'Grace', last_name: 'Hopper', email: 'grace@example.invalid', extension: '1002' }
            : { first_name: 'Ada', last_name: 'Lovelace', email: 'ada@example.invalid', extension: '1001' },
        };
        account.numbers = [...(account.numbers || []), row];
        return json(ok({ did_number: row.did_number, uuid }, 'Fax line added.'));
      }

      case pathname.endsWith('/api/fax/reassign-line') && licenceOn: {
        const row = (account.numbers || []).find((candidate) => candidate?.uuid === body?.uuid);
        if (!row) return json(refused('That fax line is not on this account.', 404).body, 404);
        if (!isFaxRow(row)) return json(refused('That number is not a fax line.').body, 422);
        if (!body || !('assign_to_user_uuid' in body)) {
          return json(refused("Say who the line is for: a person's uuid, or null for nobody.").body, 422);
        }
        const holder = body.assign_to_user_uuid as string | null;
        if (holder !== null && ![ME_UUID, OTHER_UUID].includes(String(holder))) {
          return json(refused('That person is not on this account.').body, 422);
        }
        account.numbers = (account.numbers || []).map((candidate) =>
          candidate?.uuid !== row.uuid
            ? candidate
            : {
                ...candidate,
                user_uuid: holder,
                owner_uuid: holder,
                owner_type: holder ? 'person' : null,
                User: holder === OTHER_UUID
                  ? { first_name: 'Grace', last_name: 'Hopper', email: 'grace@example.invalid', extension: '1002' }
                  : holder === ME_UUID
                    ? { first_name: 'Ada', last_name: 'Lovelace', email: 'ada@example.invalid', extension: '1001' }
                    : null,
              },
        );
        return json(ok({ uuid: row.uuid, did_number: row.did_number, user_uuid: holder }, holder ? 'Fax line assigned.' : 'Fax line unassigned.'));
      }

      case pathname.endsWith('/api/fax/usage') && Boolean(options.faxUsage || options.faxLicence): {
        if (options.faxUsage) {
          const digits = (value: unknown) => String(value ?? '').replace(/\D/g, '');
          const lines = ((options.faxUsage.lines as any[]) || []).map((line) => {
            let next = { ...line };
            for (const sent of account.sent.filter((fax) => digits(fax.line) === digits(line.did_number))) {
              next = {
                ...next,
                used: Number(next.used || 0) + sent.included_pages_used,
                remaining: sent.allowance_remaining,
                charged_pages: Number(next.charged_pages || 0) + sent.charged_pages,
                pages: Number(next.pages || 0) + sent.included_pages_used + sent.charged_pages,
                faxes: Number(next.faxes || 0) + 1,
              };
            }
            return next;
          });
          return json(ok({ ...options.faxUsage, lines }));
        }
        const included = licenceSetting.included_pages;
        return json(ok({
          period: '2026-10',
          included_pages: included,
          lines: (account.numbers || []).filter(isFaxRow).map((row) => ({
            did_number: row.did_number,
            user_uuid: row.user_uuid ?? null,
            user_name: row.User ? `${row.User.first_name} ${row.User.last_name}` : null,
            used: 0,
            remaining: included,
            faxes: 0,
            pages: 0,
            charged_pages: 0,
            cost: 0,
          })),
        }));
      }

      /* The history. Days are whole UTC days, both ends included; absent
         means the current month. `pending` is every status that is not final.
         More than 200 a page is refused. */
      case pathname.endsWith('/api/fax/ledger') && Array.isArray(options.faxLedger): {
        const day = /^\d{4}-\d{2}-\d{2}$/;
        const today = new Date();
        const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)).toISOString().slice(0, 10);
        const monthEnd = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
        const from = body?.from === undefined ? monthStart : String(body.from);
        const to = body?.to === undefined ? monthEnd : String(body.to);
        if (!day.test(from) || !day.test(to)) return json(faxError('from and to must be dates, YYYY-MM-DD'), 422);
        if (body?.direction !== undefined && !FAX_DIRECTIONS.includes(String(body.direction))) return json(faxError('That is not a fax direction'), 422);
        if (body?.status !== undefined && !FAX_STATUSES.includes(String(body.status))) return json(faxError('That is not a fax status'), 422);
        const limit = body?.limit === undefined ? 50 : Number(body.limit);
        const pageNumber = body?.page === undefined ? 1 : Number(body.page);
        if (!Number.isInteger(limit) || limit < 1 || limit > 200) return json(faxError('limit must be between 1 and 200'), 422);
        if (!Number.isInteger(pageNumber) || pageNumber < 1) return json(faxError('page must be 1 or more'), 422);

        const digits = (value: unknown) => String(value ?? '').replace(/\D/g, '');
        const final = ['delivered', 'received', 'failed'];
        /* Somebody who may buy numbers sees every line; anybody else their own. */
        const seesAll = options.numberActions?.buy !== false;
        const matching = (options.faxLedger as any[])
          .filter((row) => seesAll || row?.user_uuid === ME_UUID)
          .filter((row) => {
            const created = String(row?.created_at || '').slice(0, 10);
            return created >= from && created <= to;
          })
          .filter((row) => !body?.line || digits(row?.did_number) === digits(body.line))
          .filter((row) => !body?.direction || row?.direction === body.direction)
          .filter((row) => !body?.status || (body.status === 'pending' ? !final.includes(String(row?.status)) : row?.status === body.status))
          .sort((first, second) => String(second?.created_at).localeCompare(String(first?.created_at)));
        return json(ok({
          from,
          to,
          total: matching.length,
          page: pageNumber,
          limit,
          rows: matching.slice((pageNumber - 1) * limit, pageNumber * limit),
        }));
      }

      /* Retired. Nothing in the portal may call it; if something does, this is
         what the server now says, and a test counting the path will see it. */
      case pathname.endsWith('/api/fax/buy-did-numbers'):
        return json(refused('Fax lines are added with a fax licence. Buy a licence, then add the line.', 409).body, 409);

      /* The ordinary number-assign, asked for a fax line. */
      case pathname.includes('/api/did/assign-did/') && (account.numbers || []).some((row) => isFaxRow(row) && row?.did_number === body?.did_number):
        return json(refused('A fax line is assigned from its own action, not as a call number.').body, 422);

      /* Giving up a number: kept for 30 days, then returned to the carrier. */
      case pathname.includes('/api/did/delete-did/') && Array.isArray(account.numbers): {
        const wanted = decodeURIComponent(pathname.split('/api/did/delete-did/')[1] || '').replace(/\D/g, '');
        const row = account.numbers.find((candidate) => String(candidate?.did_number || '').replace(/\D/g, '') === wanted);
        if (!row) return json(refused('That number is not on this account.', 404).body, 404);
        account.numbers = account.numbers.filter((candidate) => candidate !== row);
        pendingRelease = [
          {
            uuid: `released-${row.uuid}`,
            did_number: row.did_number,
            did_name: row.did_name,
            did_type: row.did_type,
            did_country: row.did_country,
            released_at: '2026-10-02T09:00:00.000Z',
            release_on: '2026-11-01T09:00:00.000Z',
            days_left: coolingOffDays ?? 30,
            /* Kept so that bringing it back can put the row on the account again. */
            was: row,
          },
          ...pendingRelease,
        ];
        /* The server's two sentences: a fax number goes back to its carrier, a call number does not. */
        return json({
          success: true,
          data: {
            message: isFaxRow(row)
              ? 'Number released. It is kept for 30 days in case you need it back, then given back to the carrier.'
              : 'Number released. It is kept for 30 days in case you need it back. After that it cannot be brought back.',
          },
        });
      }

      /* The numbers that can still be brought back, and for how long. */
      case pathname.endsWith('/api/did/pending-release') && Array.isArray(account.numbers):
        return json(ok({
          rows: pendingRelease.map(({ was: _was, ...row }) => row),
          ...(coolingOffDays === null || coolingOffDays === undefined ? {} : { cooling_off_days: coolingOffDays }),
        }));

      /* Bringing one back: it returns unassigned, with no call handling. */
      case pathname.includes('/api/did/undo-release/') && Array.isArray(account.numbers): {
        const uuid = decodeURIComponent(pathname.split('/api/did/undo-release/')[1] || '');
        const refusedUndo = options.pendingRelease?.undo?.[uuid];
        if (refusedUndo) {
          /* The carrier no longer has it, or it has been given out again: it
             is no longer something that can be brought back. */
          if (refusedUndo.status === 409) pendingRelease = pendingRelease.filter((candidate) => candidate.uuid !== uuid);
          return json(refusedUndo.body, refusedUndo.status);
        }
        const row = pendingRelease.find((candidate) => candidate.uuid === uuid);
        if (!row) return json(refused('That number is not waiting to be released.', 404).body, 404);
        pendingRelease = pendingRelease.filter((candidate) => candidate !== row);
        account.numbers = [
          ...account.numbers,
          { ...(row.was || {}), uuid: (row.was && row.was.uuid) || uuid, did_number: row.did_number, did_name: row.did_name, user_uuid: null, owner_uuid: null, owner_type: null, User: null, forward_call_actions: null },
        ];
        return json({ success: true, data: { message: `${row.did_number} is back on the account. It is unassigned and has no forwarding; set those up again from Numbers.` } });
      }

      /* --- buying a call number --------------------------------------------
         Shapes from the wizard that reads them (add-number-new/step-one.tsx,
         lib/did-inventory.ts) and from default-api's DidwwControllerOwn. */
      case pathname.endsWith('/api/did/country-list-V2') && Boolean(options.numberPurchase):
        return json(rows([{ uuid: 'country-us', country_name: 'United States', country_code_iso2: 'US', status: 1 }]));

      case pathname.endsWith('/api/didw/group-types') && Boolean(options.numberPurchase):
        return json(rows([{ id: 'group-type-local', name: 'Local' }, { id: 'group-type-tollfree', name: 'Toll-free' }]));

      case pathname.endsWith('/api/did/inventory/available') && Boolean(options.numberPurchase):
        return json(rows(options.numberPurchase?.stock || [
          { did_number: '+12135550100', area_code: '213', area_name: 'Los Angeles', region_name: 'California', did_type: 'local' },
          { did_number: '+16145550111', area_code: '614', area_name: 'Columbus', region_name: 'Ohio', did_type: 'local' },
        ]));

      case pathname.endsWith('/api/did/billing-details') && Boolean(options.numberPurchase): {
        const purchase = options.numberPurchase!;
        if (purchase.quote === 'unavailable') return json({ success: false, message: 'Unhandled error occurred while fetching billing details.' }, 500);
        const quote = numberOrder.refused && purchase.quoteAfterRefusal ? purchase.quoteAfterRefusal : purchase.quote;
        return json(ok({ rows: { plan_expiration_date: '2026-10-18', package_type: String(body?.packages_type || ''), package_uuid: 'package-us-local', ...(quote as Json) } }));
      }

      case pathname.endsWith('/api/didw/create-order') && Boolean(options.numberPurchase): {
        const purchase = options.numberPurchase!;
        const count = Array.isArray(body?.did_ids) ? (body?.did_ids as unknown[]).length : 1;
        const quoted = (numberOrder.refused && purchase.quoteAfterRefusal ? purchase.quoteAfterRefusal : purchase.quote) as any;
        /* What the server charges: its own sum, whatever the browser said. */
        const charged = purchase.serverAmount ?? cents(Math.round(Number(quoted?.prorated_cost) * 100) * count / 100);
        const said = body?.amount === undefined || body?.amount === null || body?.amount === '' ? null : Number(body.amount);
        if (purchase.order === 'refuses' && said !== null && Math.abs(Math.round(said * 100) - Math.round(charged * 100)) > 1) {
          numberOrder.refused = true;
          return json({
            success: false,
            message: `The amount due for ${count === 1 ? 'this number' : `these ${count} numbers`} is $${charged.toFixed(2)}, not $${said.toFixed(2)}. Nothing was charged - please refresh the page and try again.`,
          }, 422);
        }
        numberOrder.placed += 1;
        return json({
          success: true,
          data: { message: 'Order Created Successfully', result: { requires_action: false, did_status: 'processing', amount: charged, monthly_price: Number(quoted?.original_price), numbers: count } },
        });
      }

      case pathname.endsWith('/api/card/list') && Array.isArray(options.savedCards):
        return json(rows(options.savedCards));

      /* --- add-ons: what is held, a quote, a purchase, a stop ----------------
         Shapes from default-api's CompanyAddonController: the quote is prorated
         over what is left of the period, with the one-off fee and tax on top;
         the purchase answers with the payment's state. */
      case pathname.endsWith('/api/company-addon/list') && (licenceOn || Array.isArray(options.heldAddons)): {
        const held: Record<string, number> = {};
        for (const row of account.addons) {
          if (row.status === 'ACTIVE' || row.status === 'CANCELLED') held[row.addon_id] = (held[row.addon_id] || 0) + Number(row.qty || 0);
        }
        return json(ok({ addons: account.addons, held }));
      }

      case pathname.endsWith('/api/company-addon/quote') && (licenceOn || Array.isArray(options.addonCatalogue)): {
        const addon = catalogueRow(String(body?.addon_id || ''));
        const qty = Number(body?.qty);
        if (!addon) return json(refused('Unknown add-on.').body, 422);
        if (!addon.purchasable) return json(refused(addon.reason || 'This add-on cannot be bought here.').body, 422);
        if (!Number.isInteger(qty) || qty < 1) return json(refused('Quantity must be a whole number of at least 1.').body, 422);
        if (addon.id === 'fax' && licenceSetting.max_lines !== null && account.held + qty > licenceSetting.max_lines) {
          return json(refused(`At most ${licenceSetting.max_lines} fax licences can be held on this account, and it holds ${account.held}.`).body, 422);
        }
        const base = { addon_id: addon.id, name: addon.name, per: addon.per, qty, plan_days: PLAN_DAYS, remaining_days: REMAINING_DAYS, period_end: '2026-10-16' };
        if (addon.included) {
          return json(ok({ ...base, free: true, monthly_price: 0, setup_fee: 0, prorated_unit: 0, actual_cost: 0, sub_total: 0, monthly_total: 0, tax_calculation_id: null, tax_amount: 0, tax_percentage: 0, total_amount: 0, tax_note: null }));
        }
        const proratedUnit = cents((Number(addon.price) / PLAN_DAYS) * REMAINING_DAYS);
        const setup = Number(addon.setup_fee || 0);
        const subTotal = cents((proratedUnit + setup) * qty);
        const tax = cents((subTotal * TAX_PERCENT) / 100);
        return json(ok({
          ...base,
          monthly_price: addon.price,
          setup_fee: setup,
          prorated_unit: proratedUnit,
          actual_cost: cents(proratedUnit + setup),
          sub_total: subTotal,
          monthly_total: cents(Number(addon.price) * qty),
          tax_calculation_id: 'taxcalc_e2e_1',
          tax_amount: tax,
          tax_percentage: TAX_PERCENT,
          total_amount: cents(subTotal + tax),
          tax_note: null,
        }));
      }

      case pathname.endsWith('/api/company-addon/buy') && (licenceOn || Array.isArray(options.addonCatalogue)): {
        const addon = catalogueRow(String(body?.addon_id || ''));
        const qty = Number(body?.qty);
        if (!addon || !addon.purchasable) return json(refused('This add-on cannot be bought here.').body, 422);
        const payment = (body?.payment || {}) as Record<string, unknown>;
        if (!addon.included && !payment.card_id && !payment.payment_method_id) {
          return json(refused('A payment method is required.').body, 422);
        }
        account.bought += 1;
        const row = {
          uuid: `addon-${addon.id}-bought-${account.bought}`, addon_id: addon.id, name: addon.name, qty,
          unit_price: addon.included ? 0 : addon.price, setup_fee: addon.setup_fee || 0, per: addon.per,
          status: 'ACTIVE', starts_at: '2026-10-01', ends_at: null,
        };
        const arrives = options.faxLicence?.arrives ?? 'at-once';
        if (addon.id === 'fax' && arrives !== 'at-once') {
          /* Paid, and not on the account yet. */
          account.pending = { qty, arrives, reads: 0 };
        } else {
          account.addons.push(row);
          if (addon.id === 'fax') account.held += qty;
        }
        if (addon.included) {
          return json(ok({ requires_action: false, payment_intent: null, payment_verified: true, free: true, addon: row }, 'Added to your plan.'));
        }
        return json(ok({ requires_action: false, payment_intent: 'pi_e2e_secret_never_logged', payment_verified: true }, 'Payment completed successfully'));
      }

      case pathname.endsWith('/api/company-addon/cancel') && (licenceOn || Array.isArray(options.heldAddons)): {
        const row = account.addons.find((candidate) => candidate.uuid === body?.uuid && candidate.status === 'ACTIVE');
        if (!row) return json(refused('Add-on not found.').body, 422);
        /* A fax licence that a line is using cannot be stopped. */
        if (row.addon_id === 'fax' && account.held - Number(row.qty || 0) < consumed()) {
          return json(refused('Release a fax line first.').body, 422);
        }
        row.status = 'CANCELLED';
        row.ends_at = '2026-10-16';
        return json(ok({ addon: row }, 'The add-on will end with the current plan period.'));
      }

      case pathname.endsWith('/api/media/upload/url'):
        return json(ok({ url: 'https://upload.example.invalid/put-here', file_name: `e2e-${String(body?.file_name || 'file.pdf')}` }));

      /* --- numbers and add-ons ---------------------------------------------
         Only answered when a test supplies them, so every journey written
         before these existed still gets the empty list it was written against.
         `type` narrows the list the way DidController.list does: in_use is
         held by a person or routed somewhere, inventory is neither. */
      case pathname.endsWith('/api/numbers/list') && Array.isArray(account.numbers): {
        const all = account.numbers as any[];
        const used = (row: any) => Boolean(row?.user_uuid) || Boolean(row?.forward_call_actions);
        const type = String(body?.type || '');
        const wanted = type === 'in_use' ? all.filter(used) : type === 'inventory' ? all.filter((row) => !used(row)) : all;
        const search = String(body?.search || '').replace(/\s/g, '').toLowerCase();
        return json(rows(search ? wanted.filter((row) => `${row?.did_number}${row?.did_name}`.toLowerCase().includes(search)) : wanted));
      }

      case pathname.endsWith('/api/company-addon/catalogue') && Array.isArray(options.addonCatalogue):
        return json(ok({ addons: options.addonCatalogue }));

      case pathname.endsWith('/api/plan/list') && Array.isArray(options.plans):
        return json(rows(options.plans));

      /* --- people -------------------------------------------------------- */
      case pathname.endsWith('/api/user/list'):
        return json(rows([
          person(ME_UUID, 'Ada', 'Lovelace', 'ACCOUNT_OWNER', OWNER_ROLE_UUID),
          person(OTHER_UUID, 'Grace', 'Hopper', 'AGENT', AGENT_ROLE_UUID),
        ].map((row) => (options.assignedDid?.[row.uuid] ? { ...row, assigned_did: options.assignedDid[row.uuid] } : row))));

      case pathname.endsWith('/api/did/user-assigned') && Boolean(options.userAssigned):
        return json(rows(options.userAssigned?.[String(body?.user_uuid || '')] || []));

      /* --- the Messenger's second service (own block: portal security) ------
         inbox-api's lists, in its own envelope, answered empty. Only for a
         journey that sets `messenger`. */
      case Boolean(options.messenger) && request.method() === 'GET' && /\/api\/(inboxes|labels|teams|conversations|contact_groups|canned_responses|macros|custom_filters|custom_attribute_definitions|translation)(\/|$)/.test(pathname):
        return json({ success: true, data: [], meta: { total_count: 0, current_page: 1, total_pages: 1 } } as Json);

      /* --- a new number for a person (own block: portal security, F7) -------
         Answered only when a journey sets `includedNumbers`. The shapes are
         the server's: createdUsers is the new rows themselves, so each carries
         its seat's two counts; assign-number answers like
         DidController.assignNumbers - one sentence per person it could not
         serve, 422 when nobody was served, 200 "Partial success" when some
         were, and the seat's own sentence as the headline when that is the
         only reason. */
      case pathname.endsWith('/api/user/add-member') && Boolean(options.includedNumbers): {
        const created = ((body?.users as any[]) || []).map((person, index) => {
          const seat = options.includedNumbers?.newSeats?.[index];
          return {
            uuid: `new-person-${index + 1}`,
            first_name: String(person?.first_name || ''),
            last_name: String(person?.last_name || ''),
            email: String(person?.email || ''),
            extension: String(person?.extension || ''),
            ...(seat ? { did_entitlement_total: seat.total, did_entitlement_used: seat.used } : {}),
          };
        });
        created.forEach((person, index) => {
          const seat = options.includedNumbers?.newSeats?.[index];
          /* A seat whose row does not say has the model's default: one, unused. */
          includedSeats.set(person.uuid, seat ? { ...seat } : { total: 1, used: 0 });
        });
        return json(ok({ createdUsers: created }, 'People added'));
      }

      /* The seat's own count, as POST /api/didw/entitlement answers it: the
         wizard's number step reads it for each new person. */
      case pathname.endsWith('/api/didw/entitlement') && Boolean(options.includedNumbers): {
        const seat = includedSeats.get(String(body?.user_uuid || ''));
        if (!seat) return json(ok({}));
        return json(ok({ total: seat.total, used: seat.used, remaining: Math.max(0, seat.total - seat.used) }));
      }

      case pathname.endsWith('/api/didw/region-list') && Boolean(options.includedNumbers):
        return json(rows([{ id: 'region-ca', name: 'California' }]));
      case pathname.endsWith('/api/didw/nanpa/prefix') && Boolean(options.includedNumbers):
        return json(rows([{ id: 'prefix-213', npanxx: '213' }]));
      case pathname.endsWith('/api/didw/group') && Boolean(options.includedNumbers):
        return json(rows([{ id: 'group-213', prefix: '213', sku_id: 'sku-213', area_name: 'Los Angeles', features: ['voice'], needs_registration: false }]));
      case pathname.endsWith('/api/didw/available') && Boolean(options.includedNumbers):
        return json(rows([
          { id: '9001', number: '+12135550101' },
          { id: '9002', number: '+12135550102' },
          { id: '9003', number: '+12135550103' },
        ]));
      case pathname.endsWith('/api/didw/reservation/general') && Boolean(options.includedNumbers):
        return json(ok({ reserved: body?.available_did_id || [] }, 'Reserved'));

      case pathname.endsWith('/api/did/assign-number') && Boolean(options.includedNumbers): {
        const NO_INCLUDED_NUMBER = 'This seat has no included number left. Buy a number for it instead.';
        const asked = (body?.users as any[]) || [];
        if (!asked.length) return json({ success: false, message: 'Please select at least one user to proceed.' } as Json, 422);
        let successCount = 0;
        const errors: string[] = [];
        for (const one of asked) {
          const uuid = String(one?.user_uuid || '');
          const seat = includedSeats.get(uuid) || { total: 1, used: 0 };
          if ((options.includedNumbers?.refused || []).includes(uuid) || seat.total - seat.used <= 0) {
            errors.push(NO_INCLUDED_NUMBER);
            continue;
          }
          includedSeats.set(uuid, { total: seat.total, used: seat.used + 1 });
          successCount += 1;
        }
        const counts = { successCount, errorCount: errors.length, errors };
        if (successCount > 0 && !errors.length) return json({ success: true, data: { message: 'Number assigned successfully' } } as Json);
        if (successCount > 0) return json({ success: true, data: { message: 'Partial success while assigning numbers', result: counts } } as Json);
        return json({
          success: false,
          message: errors.every((one) => one === NO_INCLUDED_NUMBER) ? NO_INCLUDED_NUMBER : 'Unable to assign number(s).',
          data: counts,
        } as Json, 422);
      }
      /* --- end of: a new number for a person ---------------------------------- */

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
      case pathname.endsWith('/api/user/current-plan-detail'): {
        const extra = (options.planDetail || {}) as Record<string, any>;
        return json(ok({
          ...extra,
          current_plan_details: {
            original_price: 0, discount_enabled: false, discount_price: 0,
            /* The fax quote prorates over what is left of the billing period
               (src/lib/fax-pricing.ts): a one-month plan with 15 days to run. */
            plan_duration: 1,
            plan_expiration_date: new Date(Date.now() + 15 * 86_400_000).toISOString().slice(0, 10),
            ...(extra.current_plan_details || {}),
          },
          license_detail: { total_licenses: 10, used_licenses: 2, free_licenses: 8, free_revoked_licenses: 0, ...(extra.license_detail || {}) },
        }));
      }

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
        if (options.keepSettings && (body as any)?.key === 'settings') record.settings = (body as any).value;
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
            /* Inside the 72-hour window whenever the suite runs: People hides
               Restore once restore_until has passed, as the server refuses it. */
            deleted_at: new Date(Date.now() - 24 * 3_600_000).toISOString(),
            restore_until: new Date(Date.now() + 48 * 3_600_000).toISOString(),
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
