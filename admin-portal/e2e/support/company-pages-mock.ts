/*
 * What the mocked admin API answers for a company's own list pages: its
 * virtual numbers, calls, texts, meetings, bills and sites.
 *
 * WHERE THE SHAPES CAME FROM - the running admin API and the services it
 * relays to, read on 5 Oct 2026 (default-api dist, tenant-api dist, the
 * sms-api and video-api bundles):
 *
 *   POST admin/did/list             DidController.list: paginate plus `logs`;
 *                                   `type` (Paid/Free) is NOT selected
 *   POST admin/company/call-history relayed from tenant-api: `pageSize`, not
 *                                   `limit`; billsec in whole seconds; no
 *                                   `profit` (an attribute override drops it);
 *                                   no calls gives totalPages 100
 *   POST admin/sms/list             relayed from sms-api: `currentPage`; money
 *                                   and segments as strings; no `providerCost`
 *   POST admin/meeting/listing      relayed from video-api: `currentPage`; no
 *                                   `members`; `fileUrlRecording` is an array,
 *                                   empty when there is no recording
 *   POST admin/company/billing      CompanyController.billingList: `type` is
 *                                   read and ignored, so every billing tab gets
 *                                   the same rows; no `did_number`, no uuid
 *   POST admin/company/site-list    SiteController.list: the page size is 25
 *                                   whatever is asked; search does nothing
 *
 * Money from MySQL DECIMAL columns comes back as strings ("50.00"), days from
 * DATEONLY as "YYYY-MM-DD", moments as ISO strings - as here.
 *
 * When asked to fail, each answers the way its own server fails: the admin
 * API's own lists 422 {success:false, message}; the relayed ones
 * {success:false, error:{message, service}} with a 500.
 *
 * THE DATA IS MADE UP, at numbers and addresses that cannot be anyone's.
 */
type Json = Record<string, unknown>;

/* The companies of api-mock.ts (COMPANY), named again so the two files do not import each other. */
const C = {
  ACME: "company-acme-dental",
  BOLT: "company-bolt-logistics",
  CEDAR: "company-cedar-support",
  DUNE: "company-dune-outbound",
  EMBER: "company-ember-clinic",
} as const;

/* ---- virtual numbers ---------------------------------------------------- */

const number = (uuid: string, did: string, extra: Json = {}): Json => ({
  uuid,
  did_number: did,
  company_uuid: C.ACME,
  site_uuid: null,
  user_uuid: null,
  created_by: null,
  forward_call_actions: null,
  buy_date: "2026-09-01",
  renewal_date: "2026-10-01",
  did_name: null,
  did_country: "United States",
  did_type: "L",
  did_state: "CA",
  monthly_cost: "1.000",
  site_data: null,
  company_details: { name: "Acme Dental Group" },
  user_details: null,
  ...extra,
});

export const NUMBERS: Record<string, Json[]> = {
  [C.ACME]: [
    number("did-acme-1", "+14155550142", {
      did_name: "Front desk",
      user_uuid: "user-11",
      user_details: { first_name: "Priya", last_name: "Raman" },
      site_data: { name: "Austin clinic" },
      forward_call_actions: '{"type":"EXTENSION","value":"111"}',
    }),
    number("did-acme-2", "+18885550199", { did_type: "T", did_state: null, renewal_date: "2026-10-12", buy_date: "2026-08-12" }),
    number("did-acme-3", "+12125550117", { did_type: "M", did_state: "NY", buy_date: null, renewal_date: null, monthly_cost: "2.500" }),
  ],
  [C.BOLT]: [number("did-bolt-1", "+31205550123", { company_uuid: C.BOLT, did_country: "Netherlands", did_state: null, company_details: { name: "Bolt Logistics" } })],
};

/* The figures DidController adds; the screen does not read them. */
const numberLogs = (rows: Json[]): Json[] => [
  { key: "total", count: rows.length },
  { key: "today_buy", count: 0 },
  { key: "today_free_did_buy", count: 0 },
  { key: "today_did_cost", count: 0 },
  { key: "upcoming_renew_did", count: 1, date: "2026-10-12" },
  { key: "today_renew_did", count: 0 },
];

/* ---- calls ------------------------------------------------------------- */

let callId = 100;
const call = (start: string, seconds: number, extra: Json = {}): Json => {
  callId += 1;
  const end = new Date(new Date(start).getTime() + (seconds + 5) * 1000).toISOString();
  return {
    id: callId,
    xml_cdr_uuid: `cdr-${callId}`,
    domain_name: "acme.ucaas",
    accountcode: C.ACME,
    site_uuid: null,
    context: "default",
    direction: "Outbound",
    contact_uuid: null,
    contact_name: null,
    caller_id_number: "+14155550142",
    display_caller_number: null,
    caller_destination: null,
    destination_number: "+12125550100",
    forward_type: null,
    forward_value: null,
    forward_name: null,
    sentiment: null,
    sentiment_score: null,
    csat: null,
    extension: "111",
    did_name: null,
    members: null,
    is_voicemail: 0,
    start_stamp: start,
    answer_stamp: seconds ? start : null,
    end_stamp: end,
    duration: seconds + 5,
    recording_duration: 0,
    is_missed: 0,
    billsec: seconds,
    hangup_cause: "NORMAL_CLEARING",
    cost: "0.012",
    charge: "0.020",
    recording_file: null,
    is_deleted: "N",
    push_status: "N",
    status: "ANSWERED",
    call_flow: null,
    transcript_file: null,
    seen_at: null,
    ...extra,
  };
};

export const CALLS: Record<string, Json[]> = {
  [C.ACME]: [
    call("2026-10-04T15:12:00.000Z", 184, { recording_file: "rec-acme-1.wav" }),
    call("2026-10-04T13:40:00.000Z", 62, {
      direction: "Inbound",
      caller_id_number: "+12125550133",
      destination_number: "+14155550142",
      forward_type: "EXTENSION",
      forward_value: "111",
      forward_name: "Priya Raman",
      cost: "0.004",
      charge: "0.010",
    }),
    call("2026-10-03T09:05:00.000Z", 0, {
      direction: "Inbound",
      caller_id_number: "+13105550161",
      destination_number: "+14155550142",
      status: "NO_ANSWER",
      hangup_cause: "NO_ANSWER",
      cost: "0.000",
      charge: "0.000",
    }),
  ],
};

/* The counts tenant-api adds; the screen does not read them. */
const callLogs = (rows: Json[]): Json[] => [
  { key: "total", count: rows.length },
  { key: "inbound", count: rows.filter((row) => row.direction === "Inbound").length },
  { key: "outbound", count: rows.filter((row) => row.direction === "Outbound").length },
  { key: "missed", count: rows.filter((row) => row.billsec === 0).length },
  { key: "voicemail", count: 0 },
  { key: "recording", count: rows.filter((row) => row.recording_file).length },
];

/* ---- texts ------------------------------------------------------------- */

const text = (id: string, at: string, direction: "Outbound" | "Inbound", from: string, to: string, extra: Json = {}): Json => ({
  _id: id,
  message: "Your appointment is confirmed.",
  chatId: `chat-${id}`,
  direction,
  messageMimeType: "text",
  mediaUrl: null,
  companyId: C.ACME,
  messageCost: "0.0079",
  messageSegments: "1",
  chargedSegments: "1",
  dlrStatus: "Delivered",
  status: "sent",
  free_sms_used: 0,
  createdAt: at,
  updatedAt: at,
  __v: 0,
  messages: [
    {
      _id: `m-${id}`,
      to,
      from,
      chatId: `chat-${id}`,
      users: [],
      metaData: { lastMessage: "Your appointment is confirmed.", timestamp: at, direction, messageType: "text", _id: `meta-${id}` },
      createdAt: at,
      updatedAt: at,
      __v: 0,
    },
  ],
  ...extra,
});

export const TEXTS: Record<string, Json[]> = {
  [C.ACME]: [
    text("sms-1", "2026-10-04T16:20:00.000Z", "Outbound", "+14155550142", "+12125550133"),
    text("sms-2", "2026-10-04T16:24:00.000Z", "Inbound", "+12125550133", "+14155550142", { messageCost: "0.0000", chargedSegments: "0" }),
    text("sms-3", "2026-10-02T10:02:00.000Z", "Outbound", "+14155550142", "+13105550161", { messageMimeType: "image/jpeg", messageCost: "0.0200", messageSegments: "3", chargedSegments: "3" }),
  ],
};

/* ---- meetings ------------------------------------------------------------ */

const meeting = (id: string, name: string | null, start: string, minutes: number | null, extra: Json = {}): Json => ({
  _id: id,
  meetingId: `acm-${id}`,
  companyId: C.ACME,
  siteId: null,
  createdById: "user-11",
  name,
  description: null,
  status: "COMPLETED",
  mode: "VIDEO",
  type: "SCHEDULED",
  timezone: "America/Chicago",
  duration: minutes,
  startUtc: start,
  endUtc: minutes ? new Date(new Date(start).getTime() + minutes * 60000).toISOString() : null,
  password: null,
  hostName: "Priya Raman",
  allowHost: "Y",
  isHostJoined: true,
  reminder: false,
  reminderMode: [],
  feedback: [],
  createdAt: start,
  updatedAt: start,
  __v: 0,
  video_recordings: [],
  fileUrlRecording: [],
  ...extra,
});

export const MEETINGS: Record<string, Json[]> = {
  [C.ACME]: [
    meeting("m1", "Weekly clinic sync", "2026-10-03T14:00:00.000Z", 45, {
      video_recordings: [{ _id: "rec-1", meetingId: "acm-m1", name: "weekly-sync.mp4", recordingDuration: 2700 }],
      fileUrlRecording: ["https://media.test.invalid/api/media/direct/company-acme-dental/video_recording/weekly-sync.mp4"],
    }),
    meeting("m2", "New patient intake review", "2026-10-08T15:30:00.000Z", 30, { status: "PENDING" }),
    meeting("m3", null, "2026-10-01T09:00:00.000Z", null, { type: "INSTANT", status: "CANCELED" }),
  ],
};

/* ---- bills ---------------------------------------------------------------- */

const bill = (no: string, at: string, type: string, total: string, extra: Json = {}): Json => ({
  bill_no: no,
  type,
  mode: "Credit Card",
  desc: null,
  amount: total,
  total_amount: total,
  status: "Completed",
  created_at: at,
  plan: null,
  company: { uuid: C.ACME, name: "Acme Dental Group", plan_start_date: "2026-09-12", plan_expiration_date: "2026-10-12" },
  payment_dispute: null,
  ...extra,
});

export const BILLS: Record<string, Json[]> = {
  [C.ACME]: [
    bill("INV-000431", "2026-10-02T09:00:00.000Z", "TOPUP", "50.00", { desc: "Wallet top-up" }),
    bill("INV-000418", "2026-09-12T09:00:00.000Z", "Plan Payment", "1249.00", {
      desc: "Business Pro - monthly, 10 licences, paid by card ending 4242, renewed automatically on the plan's renewal day",
      plan: { uuid: "plan-business-pro", plan_name: "Business Pro", cost: [] },
    }),
    bill("INV-000417", "2026-09-12T08:58:00.000Z", "DID Charges", "2.50", { desc: "Virtual number +1 212 555 0117", mode: "Wallet", status: "Pending" }),
    bill("INV-000402", "2026-09-01T11:30:00.000Z", "TOPUP", "25.00", {
      desc: "Wallet top-up",
      status: "Refunded",
      payment_dispute: {
        dispute_id: "dp_test_0001",
        event_type: "charge.dispute.closed",
        status: "won",
        reason: "fraudulent",
        case_type: "chargeback",
        amount: "25.00",
        currency: "usd",
        due_by: "2026-09-20T00:00:00.000Z",
        closed_at: "2026-09-18T10:00:00.000Z",
        funds_withdrawn_at: "2026-09-03T10:00:00.000Z",
        funds_reinstated_at: "2026-09-18T10:00:00.000Z",
        updated_at: "2026-09-18T10:00:00.000Z",
      },
    }),
    bill("INV-000390", "2026-08-30T07:15:00.000Z", "TOPUP", "10.00", { desc: "Wallet top-up", status: "Failed", mode: "Credit Card" }),
  ],
};

/* ---- sites ----------------------------------------------------------------- */

const site = (uuid: string, name: string, extra: Json = {}): Json => ({
  uuid,
  company_uuid: C.ACME,
  name,
  address: null,
  city: null,
  state: null,
  country: null,
  postal_code: null,
  caller_id_type: "MAIN",
  caller_id_name: null,
  timezone: "America/Chicago",
  is_default: false,
  created_at: "2026-09-01T09:00:00.000Z",
  updated_at: "2026-09-01T09:00:00.000Z",
  deleted_at: null,
  ...extra,
});

export const SITES: Record<string, Json[]> = {
  [C.ACME]: [
    site("site-acme-1", "Austin clinic", { address: "100 Example Row, Suite 4", city: "Austin", state: "TX", country: "United States", postal_code: "73301", is_default: true }),
    site("site-acme-2", "Round Rock satellite", { city: "Round Rock", state: "TX", country: "United States" }),
  ],
};

/* ---- the answers ------------------------------------------------------------- */

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const pageOf = (rows: Json[], body: Json | null, fixedLimit?: number) => {
  const page = Math.max(1, Number(body?.page) || 1);
  const limit = fixedLimit ?? Math.max(1, Number(body?.limit) || 25);
  return { page, limit, total: rows.length, totalPages: Math.ceil(rows.length / limit), rows: rows.slice((page - 1) * limit, page * limit) };
};

/* Search over the words of a row, the way each list's server does it roughly. */
const searched = (rows: Json[], body: Json | null, fields: (row: Json) => unknown[]): Json[] => {
  const words = String(body?.search || "").trim().toLowerCase();
  if (!words) return rows;
  return rows.filter((row) => fields(row).some((value) => String(value ?? "").toLowerCase().includes(words)));
};

const ok = (result: Json): { status: number; body: Json } => ({ status: 200, body: { success: true, data: { message: "Success", result } } });

export type CompanyPagesOptions = { empty?: boolean; failing: (path: string) => boolean };

/**
 * The answer to one of the company pages' list requests, or null when the
 * path is not one of them.
 */
export const companyPagesAnswer = (method: string, path: string, body: Json | null, options: CompanyPagesOptions): { status: number; body: Json } | null => {
  if (method !== "POST") return null;
  const uuid = String(body?.company_uuid || "");
  const rowsOf = (table: Record<string, Json[]>) => (options.empty ? [] : clone(table[uuid] || []));

  if (path === "admin/did/list") {
    if (options.failing(path)) return { status: 422, body: { success: false, message: "Unknown column 'did_number' in 'where clause' (made up by the test)" } };
    const rows = searched(rowsOf(NUMBERS), body, (row) => [row.did_number, row.did_name]);
    return ok({ logs: numberLogs(rows), ...pageOf(rows, body) });
  }
  if (path === "admin/company/call-history") {
    if (options.failing(path)) return { status: 500, body: { success: false, error: { message: "AxiosError: connect ECONNREFUSED 127.0.0.1:4002 (made up by the test)", service: "TENANT" } } };
    const rows = searched(rowsOf(CALLS), body, (row) => [row.caller_id_number, row.destination_number, row.extension]);
    const { page, limit, total, rows: shown } = pageOf(rows, body);
    /* Math.ceil(count / limit || 100): no calls reads as a hundred pages. */
    return ok({ page, pageSize: limit, total, totalPages: Math.ceil(total / limit || 100), logs: callLogs(rows), rows: shown });
  }
  if (path === "admin/sms/list") {
    if (options.failing(path)) return { status: 500, body: { success: false, error: { message: "connect ECONNREFUSED 127.0.0.1:4005 (made up by the test)", service: "SMS" } } };
    const rows = searched(rowsOf(TEXTS), body, (row) => [(row.messages as Json[])[0]?.from, (row.messages as Json[])[0]?.to, row.message]);
    const { page, limit, total, totalPages, rows: shown } = pageOf(rows, body);
    return ok({ limit, currentPage: page, total, totalPages, rows: shown });
  }
  if (path === "admin/meeting/listing") {
    if (!uuid) return { status: 422, body: { status: false, message: "Please select company.", errors: "Please select company." } };
    if (options.failing(path)) return { status: 500, body: { success: false, error: { message: "AxiosError: connect ECONNREFUSED 127.0.0.1:4007 (made up by the test)", service: "VIDEO" } } };
    const rows = searched(rowsOf(MEETINGS), body, (row) => [row.name, row.meetingId]);
    const { page, limit, total, totalPages, rows: shown } = pageOf(rows, body);
    return ok({ limit, currentPage: page, total, totalPages, rows: shown });
  }
  if (path === "admin/company/billing") {
    const dated = ((body?.filter as Json[]) || []).some((entry) => entry && typeof entry.value === "object" && entry.value !== null);
    if (dated) return { status: 422, body: { status: false, message: '"filter[0].value" must be one of [string, number, boolean]', errors: '"filter[0].value" must be one of [string, number, boolean]' } };
    if (options.failing(path)) return { status: 422, body: { success: false, message: "Something broke on the server (made up by the test).", data: 500 } };
    /* `type` is read and ignored: every billing tab gets the same rows. */
    const rows = searched(rowsOf(BILLS), body, (row) => [row.bill_no, row.type, row.desc, row.total_amount, row.status]);
    return ok(pageOf(rows, body));
  }
  if (path === "admin/company/site-list") {
    if (options.failing(path)) return { status: 422, body: { success: false, message: "Something broke on the server (made up by the test)." } };
    /* Search does nothing here, and the page size is 25 whatever is asked. */
    return ok(pageOf(rowsOf(SITES), body, 25));
  }
  /* The Add user drawer's roles. NOT read from the server's code: the shape is
     what the drawer reads (data.result.rows of {uuid, name}) in the admin
     API's usual list envelope. */
  if (path === "admin/user/role-list") {
    const rows = [
      { uuid: "role-admin", name: "ADMIN" },
      { uuid: "role-agent", name: "AGENT" },
      { uuid: "role-supervisor", name: "SUPERVISOR" },
    ];
    return ok({ page: 1, limit: 25, total: rows.length, totalPages: 1, rows });
  }
  return null;
};
