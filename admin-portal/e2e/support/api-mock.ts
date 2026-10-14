import type { Page, Route } from "@playwright/test";
import { orgSettingsMock, type StripeModeOptions, type TelnyxCheckScenario } from "./org-settings-mock";
import { companyLogs, dashboardAnswer, type DashboardScenario } from "./dashboard-mock";
import { COMPANY_EXTRAS, MEMBERS, memberPage } from "./company-mock";
import { companyPagesAnswer } from "./company-pages-mock";

/*
 * The mocked admin API - the one place every request of the back office is
 * answered.
 *
 * WHERE THE SHAPES CAME FROM. The envelopes and the fields the screens read
 * were read out of this repository: src/services/axios/apiInstance.tsx (the
 * client returns the BODY, not the axios envelope), src/components/CommonTable
 * (a list is body.data.result.rows), each screen's own action.ts/route.ts, and -
 * for what the admin API adds - its final answer shapes: FINAL-SHAPES.md of
 * the back-office API patch and, for its second round (`unread`, a licence's
 * `included`, the company record as named fields), the patch's own rules file
 * (server/services-104/back-office-api/backOffice.js on feature/back-office-api).
 * Nothing was recorded from a live server and nothing here calls one.
 *
 *   a list            { success, data: { message, result: { rows, total } } }
 *   company-ops/*     { success, message, data }
 *   a refusal         { success: false, message }
 *
 * WHAT IS NOT MOCKED FAILS THE TEST. The application is built with
 * https://api.test.invalid as its API (e2e/env/.env.e2e). Every request that
 * is not for the locally served build goes through `mockApi`'s one route: a
 * path it has been taught is answered, anything else - an API path nobody
 * taught it, or any other host - is ABORTED and written into
 * `recorder.unmocked`. e2e/support/session.ts fails the test on a non-empty
 * list, so nothing can quietly reach a real server and an untaught call
 * cannot quietly be answered with an empty list either.
 *
 * THE DATA IS MADE UP, and deliberately odd: prices like $17.35 and $7.25,
 * companies that do not exist. A figure on the screen can only have come from
 * here - if a screen prints $20.00 it made it up.
 */

export const API_ORIGIN = "https://api.test.invalid";

export const TOKEN = "e2e-made-up-admin-token";
export const ORG_UUID = "0e2e0000-0000-4000-8000-00000000a001";
/* The organisation's logos: the header asks the API host for them as images
   (WorkspaceHeader: `${VITE_API_BASE_URL}/${organisation_large_logo}`). */
export const ORG_LOGO_LARGE = "uploads/organisation/e2e-large-logo.png";
export const ORG_LOGO_SMALL = "uploads/organisation/e2e-small-logo.png";
const ONE_PIXEL_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
export const ADMIN = {
  uuid: "0e2e0000-0000-4000-8000-00000000ad01",
  first_name: "Noor",
  last_name: "Haddad",
  name: "Noor Haddad",
  email: "noor.haddad@backoffice.test.invalid",
};

type Json = Record<string, unknown>;

/* ---- dates: relative to the day the test runs ------------------------------ */

const DAY_MS = 24 * 60 * 60 * 1000;
/** `2026-10-20` - a whole day, `days` from today (UTC). */
export const dayFromNow = (days: number): string => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
/** `2026-10-20T09:30:00.000Z`. */
export const stampFromNow = (days: number): string => `${dayFromNow(days)}T09:30:00.000Z`;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/**
 * A day as a screen might print it - `2026-10-20` or `20 Oct 2026` - as a
 * pattern, so a test holds a date without holding its spelling.
 */
export const dayOnScreen = (days: number): RegExp => {
  const iso = dayFromNow(days);
  const [year, month, day] = iso.split("-");
  return new RegExp(`${iso}|(?<!\\d)${Number(day)} ${MONTHS[Number(month) - 1]} ${year}`);
};

/* ---- envelopes ---------------------------------------------------------------- */

const listOf = (rows: unknown[], extra: Json = {}): Json => ({
  success: true,
  data: { message: "Success", result: { page: 1, limit: Math.max(rows.length, 25), total: rows.length, totalPages: 1, rows, ...extra } },
});
const resultOf = (result: unknown): Json => ({ success: true, data: { message: "Success", result } });
const opsOk = (data: unknown, message = "Saved"): Json => ({ success: true, message, data });

/* The organisation list masks the publishable key to its last 8 characters
   (OrganisationController); a site with no keys has them empty or null. */
export const ORGANISATIONS: Json[] = [
  { uuid: "e2e-org-with-stripe", created_at: "2026-09-01T10:00:00.000Z", domain: "mycountrymobile.com", sub_domain: "695.mycountrymobile.com", source_name: "695", status: 1, api_url: "https://695api.example.test", stripe_account_name: "695 Test", stripe_publish_key: "ab12cd34", stripe_secret_key: "ef56gh78", stripe_webhook_secret: "ij90kl12", telnyx_details: { telnyx_api_key: "***Key1234", telnyx_fax_connection_id: "1293384261075731499" } },
  { uuid: "e2e-org-no-stripe", created_at: "2026-09-02T10:00:00.000Z", domain: "example.test", sub_domain: "new.example.test", source_name: "new", status: 1, api_url: "https://new-api.example.test", stripe_account_name: null, stripe_publish_key: "", stripe_secret_key: "", stripe_webhook_secret: "", telnyx_details: null },
];

/* =============================================================================
 * Rate cards
 * ========================================================================== */

export const RATE_CARDS = {
  CALL: [
    { uuid: "rc-call-na", name: "North America calls 2026" },
    { uuid: "rc-call-world", name: "World calls 2026" },
  ],
  SMS: [{ uuid: "rc-sms-na", name: "North America texts 2026" }],
  MMS: [{ uuid: "rc-mms-na", name: "North America MMS 2026" }],
  FAX: [{ uuid: "rc-fax-na", name: "North America fax 2026" }],
};

/* =============================================================================
 * Plans
 *
 * Product lines are the five values of `plans.product_line`; three of them
 * carry plans here (BUSINESS, CX - the Support ladder - and SELL), plus one
 * plan on the older Contact centre line (SUPPORT), which the public portal
 * has no tab for.
 *
 *   Active, on the pricing page         Business Starter, Business Professional,
 *                                       Support Essentials, Sell Essentials
 *   Deactivated                         Business Legacy 2024 (a company is on it)
 *   Active but hidden                   Business Partner (no fax rate card)
 *   Active, shown, with no price        Support Advanced
 *   Quote only, sold by sales           Sell Enterprise
 *   A line the public page lacks        Contact Centre Classic
 * ========================================================================== */

const cost = (monthly: number | null, yearly: number | null = null, yearlyDiscount: number | null = null) => [
  { type: "MONTHLY", original_price: monthly ?? 0, discount_price: 0, discount: 0, discount_enabled: false },
  { type: "QUARTERLY", original_price: 0, discount_price: 0, discount: 0, discount_enabled: false },
  { type: "SIX_MONTH", original_price: 0, discount_price: 0, discount: 0, discount_enabled: false },
  {
    type: "YEARLY",
    original_price: yearly ?? 0,
    discount_price: yearlyDiscount ?? 0,
    discount: yearly && yearlyDiscount ? Math.round(((yearly - yearlyDiscount) / yearly) * 100) : 0,
    discount_enabled: Boolean(yearlyDiscount),
  },
];

const FEATURES = (fax: boolean) => ({
  plan_features: {
    messages: { IS_SHOW: true, access: { SMS: true, MMS: true, FAX: fax }, action: { send_message: true, send_fax: fax } },
    ai: { IS_SHOW: false, access: { CHAT: false, VOICE: false } },
    video: { IS_SHOW: true, action: { view: true, create: true } },
  },
});

const US = { country_prefix: "1", country_name: "United States" };

type PlanSeed = Partial<Json> & { uuid: string; plan_name: string; product_line: string; tier: string };

const plan = (seed: PlanSeed): Json => ({
  id: 0,
  description: `${seed.plan_name}: made up for the browser tests.`,
  tier_rank: 1,
  billing_model: "PER_SEAT",
  min_seats: 1,
  pool_size: null,
  licenses: 0,
  is_default: 0,
  custom_plan: 0,
  is_trial: 0,
  trial_period: 0,
  trial_requires_card: "Y",
  status: "A",
  show_on_pricing: 1,
  sort_order: 0,
  is_popular: 0,
  sales_led: 0,
  pricing_bullets: ["Unlimited calling in the US and Canada", "1 local number per person"],
  cost: cost(17.35, 208.2, 166.56),
  credits: 0,
  free_calls: null,
  free_sms: null,
  free_outbound_mms: null,
  call_countries: [US],
  sms_countries: [US],
  fax_countries: [US],
  did_count: 1,
  did_countries: [US],
  did_number_type: ["Local"],
  free_storage: 10,
  per_gb_price: 0.45,
  cloud_space_amount: "GB",
  outbound_ratecard_uuid: "rc-call-na",
  sms_rate_card_uuid: "rc-sms-na",
  mms_rate_card_uuid: "rc-mms-na",
  fax_rate_card_uuid: "rc-fax-na",
  tollfree_rates: 0.03,
  ratecard_amount: { sms_price: null, call_price: null, mms_price: null, fax_price: null },
  ai_message_rate: 0,
  ai_call_rate: 0,
  ai_message_free_reply: 0,
  ai_call_free_minutes: 0,
  features: FEATURES(true),
  trial_features: FEATURES(true),
  created_at: stampFromNow(-200),
  ...seed,
});

/* A plan's id is an opaque key: 1 to 64 of [A-Za-z0-9_-]. Most look like
   GUIDs. Two here have the SHAPE of a GUID and letters outside hex - as three
   live plans do - and one of them is the plan most of the mock's companies
   are on. A screen that checks, tidies or re-cases an id breaks on these. */
export const PLAN = {
  BIZ_STARTER: "3f6b1c2e-8a4d-4f7b-9c1e-5d2a7b8c9e01",
  BIZ_PRO: "a7c0e1d2-f3g4-5678-h9j0-12345678wxyz",
  BIZ_LEGACY: "9d8c7b6a-5e4f-4a3b-8c2d-1e0f9a8b7c6d",
  BIZ_PARTNER: "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
  CX_ESSENTIALS: "k1m2n3p4-q5r6-7890-s1t2-uvw345678xyz",
  CX_ADVANCED: "5c4d3e2f-1a0b-4c9d-8e7f-6a5b4c3d2e1f",
  SELL_ESSENTIALS: "7e8f9a0b-1c2d-4e3f-9a4b-5c6d7e8f9a0b",
  SELL_ENTERPRISE: "2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e",
  CC_CLASSIC: "8a9b0c1d-2e3f-4a4b-8c5d-6e7f8a9b0c1d",
} as const;
/** The plan ids that are not GUIDs. */
export const NOT_A_GUID = [PLAN.BIZ_PRO, PLAN.CX_ESSENTIALS] as const;

const PLAN_SEEDS: Json[] = [
  plan({
    uuid: PLAN.BIZ_STARTER,
    id: 11,
    plan_name: "Business Starter",
    product_line: "BUSINESS",
    tier: "Starter",
    tier_rank: 1,
    sort_order: 1,
    licenses: 25,
    cost: cost(17.35, 208.2, 166.56),
    free_calls: 500,
    free_sms: 250,
    free_outbound_mms: 0,
  }),
  plan({
    uuid: PLAN.BIZ_PRO,
    id: 12,
    plan_name: "Business Professional",
    product_line: "BUSINESS",
    tier: "Professional",
    tier_rank: 2,
    sort_order: 2,
    is_popular: 1,
    is_trial: 1,
    trial_period: 14,
    cost: cost(27.4, 328.8, 263.04),
    free_calls: 2500,
    free_sms: 1000,
    free_outbound_mms: 100,
  }),
  plan({
    uuid: PLAN.BIZ_LEGACY,
    id: 13,
    plan_name: "Business Legacy 2024",
    product_line: "BUSINESS",
    tier: "Legacy",
    tier_rank: 3,
    status: "D",
    cost: cost(12.9, 154.8),
  }),
  plan({
    uuid: PLAN.BIZ_PARTNER,
    id: 14,
    plan_name: "Business Partner",
    product_line: "BUSINESS",
    tier: "Partner",
    tier_rank: 4,
    show_on_pricing: 0,
    cost: cost(9.15, 109.8),
    /* No fax rate card: nothing to price a page by. */
    fax_rate_card_uuid: null,
    fax_countries: [],
    features: FEATURES(false),
    trial_features: FEATURES(false),
  }),
  plan({
    uuid: PLAN.CX_ESSENTIALS,
    id: 21,
    plan_name: "Support Essentials",
    product_line: "CX",
    tier: "Essentials",
    tier_rank: 1,
    cost: cost(31.6, 379.2, 303.36),
    free_calls: 0,
  }),
  plan({
    uuid: PLAN.CX_ADVANCED,
    id: 22,
    plan_name: "Support Advanced",
    product_line: "CX",
    tier: "Advanced",
    tier_rank: 2,
    /* Active and set to show, but nobody priced it. */
    cost: [],
  }),
  plan({
    uuid: PLAN.SELL_ESSENTIALS,
    id: 31,
    plan_name: "Sell Essentials",
    product_line: "SELL",
    tier: "Essentials",
    tier_rank: 1,
    cost: cost(42.75, 513, 410.4),
  }),
  plan({
    uuid: PLAN.SELL_ENTERPRISE,
    id: 32,
    plan_name: "Sell Enterprise",
    product_line: "SELL",
    tier: "Enterprise",
    tier_rank: 3,
    billing_model: "QUOTE",
    sales_led: 1,
    cost: cost(0, 0),
  }),
  plan({
    uuid: PLAN.CC_CLASSIC,
    id: 41,
    plan_name: "Contact Centre Classic",
    product_line: "SUPPORT",
    tier: "Essentials",
    tier_rank: 1,
    cost: cost(55.2, 662.4),
  }),
];

/* What the admin API adds to a plan row. */
const PLAN_ADDITIONS: Record<string, Json> = {
  [PLAN.BIZ_STARTER]: { companies_count: 0, companies_active_count: 0, on_pricing_page: { shown: true, reason: null } },
  [PLAN.BIZ_PRO]: { companies_count: 2, companies_active_count: 1, on_pricing_page: { shown: true, reason: null } },
  [PLAN.BIZ_LEGACY]: { companies_count: 1, companies_active_count: 1, on_pricing_page: { shown: false, reason: "deactivated" } },
  [PLAN.BIZ_PARTNER]: { companies_count: 0, companies_active_count: 0, on_pricing_page: { shown: false, reason: "hidden" } },
  [PLAN.CX_ESSENTIALS]: { companies_count: 1, companies_active_count: 1, on_pricing_page: { shown: true, reason: null } },
  [PLAN.CX_ADVANCED]: { companies_count: 0, companies_active_count: 0, on_pricing_page: { shown: true, reason: "no price" } },
  [PLAN.SELL_ESSENTIALS]: { companies_count: 1, companies_active_count: 0, on_pricing_page: { shown: true, reason: null } },
  [PLAN.SELL_ENTERPRISE]: { companies_count: 0, companies_active_count: 0, on_pricing_page: { shown: true, reason: null } },
  [PLAN.CC_CLASSIC]: { companies_count: 0, companies_active_count: 0, on_pricing_page: { shown: true, reason: null } },
};
const PLAN_ADDITION_KEYS = ["companies_count", "companies_active_count", "on_pricing_page", "addons"];

/* =============================================================================
 * Add-ons - every override state
 *
 *   fax          own price on Starter, included on Professional, not sold on
 *                Partner (which has no fax rate card), no setting elsewhere
 *   call-notes   included on two plans, does something
 *   intl-pool    no per-plan setting at all
 *   wallboard    on sale and DOES NOTHING (the server says so); not sold on
 *                one plan, and a stored "Add-on" row with no price on another
 *   compliance   shown, not sold here (purchasable 0, with the reason)
 *   old-bundle   deactivated
 * ========================================================================== */

export const ADDON = {
  FAX: "addon-fax",
  CALL_NOTES: "addon-call-notes",
  INTL_POOL: "addon-intl-pool",
  WALLBOARD: "addon-wallboard",
  COMPLIANCE: "addon-compliance",
  OLD_BUNDLE: "addon-old-bundle",
} as const;

/* An add-on row as the server answers it: `price` a string of four decimals
   and `setup_fee` of two (DECIMAL columns), `purchasable` 1 or 0, `reason`
   null when there is none, and each stored per-plan setting with its own id
   and its price, when it has one, as a string of four decimals. The seeds
   below are written the readable way and stored this way. */
let overrideSerial = 0;
const asStoredAddon = (row: Json): Json => ({
  ...row,
  price: Number(row.price).toFixed(4),
  setup_fee: Number(row.setup_fee || 0).toFixed(2),
  purchasable: row.purchasable === false || Number(row.purchasable) === 0 ? 0 : 1,
  reason: String(row.reason ?? "").trim() || null,
  plan_overrides: ((row.plan_overrides as Json[]) || []).map((entry) => ({
    uuid: String(entry.uuid || `override-${String((overrideSerial += 1)).padStart(4, "0")}`),
    plan_uuid: entry.plan_uuid,
    state: entry.state,
    override_price: entry.override_price === null || entry.override_price === undefined || entry.override_price === "" ? null : Number(entry.override_price).toFixed(4),
  })),
});

const ADDON_SEEDS_AS_WRITTEN: Json[] = [
  {
    uuid: ADDON.FAX,
    addon_key: "fax",
    name: "Paper-free fax",
    price: 7.25,
    setup_fee: 0,
    per: "number",
    max_qty: 0,
    purchasable: 1,
    reason: "",
    entitlement_key: null,
    grants: { fax_included_pages: 0, fax_max_pages_per_fax: 40 },
    sort_order: 1,
    status: "A",
    plan_overrides: [
      { plan_uuid: PLAN.BIZ_STARTER, state: "ADD_ON", override_price: 5.6 },
      { plan_uuid: PLAN.BIZ_PRO, state: "INCLUDED", override_price: null },
      { plan_uuid: PLAN.BIZ_PARTNER, state: "NOT_AVAILABLE", override_price: null },
    ],
    does_something: true,
  },
  {
    uuid: ADDON.CALL_NOTES,
    addon_key: "ai-copilot",
    name: "Call notes",
    price: 11,
    setup_fee: 0,
    per: "seat",
    max_qty: 0,
    purchasable: 1,
    reason: "",
    entitlement_key: "advance_call_management.access.TRANSCRIPTION",
    grants: null,
    sort_order: 2,
    status: "A",
    plan_overrides: [
      { plan_uuid: PLAN.SELL_ESSENTIALS, state: "INCLUDED", override_price: null },
      { plan_uuid: PLAN.CX_ESSENTIALS, state: "INCLUDED", override_price: null },
    ],
    does_something: true,
  },
  {
    uuid: ADDON.INTL_POOL,
    addon_key: "international",
    name: "International calling pool",
    price: 13.8,
    setup_fee: 4.5,
    per: "seat",
    max_qty: 50,
    purchasable: 1,
    reason: "",
    entitlement_key: null,
    grants: { intl_pool_minutes: 2000 },
    sort_order: 3,
    status: "A",
    plan_overrides: [],
    does_something: true,
  },
  {
    uuid: ADDON.WALLBOARD,
    addon_key: "wallboard",
    name: "Live wallboard",
    price: 19.9,
    setup_fee: 0,
    per: "account",
    max_qty: 1,
    purchasable: 1,
    reason: "",
    entitlement_key: "wallboard.IS_SHOW",
    grants: null,
    sort_order: 4,
    status: "A",
    plan_overrides: [
      { plan_uuid: PLAN.SELL_ESSENTIALS, state: "NOT_AVAILABLE", override_price: null },
      /* A stored row that says Add-on and gives no price of its own: it sells
         at the add-on's price, like no row at all - and it IS a row. */
      { plan_uuid: PLAN.BIZ_STARTER, state: "ADD_ON", override_price: null },
    ],
    /* It can be bought, and nothing on the platform reads it. */
    does_something: false,
  },
  {
    uuid: ADDON.COMPLIANCE,
    addon_key: "a2p-brand",
    name: "Texting brand registration",
    price: 4,
    setup_fee: 44,
    per: "brand",
    max_qty: 0,
    purchasable: 0,
    reason: "Registered on the Numbers page.",
    entitlement_key: null,
    grants: null,
    sort_order: 5,
    status: "A",
    plan_overrides: [],
    does_something: true,
  },
  {
    uuid: ADDON.OLD_BUNDLE,
    addon_key: "old-bundle",
    name: "Launch bundle 2024",
    price: 3.3,
    setup_fee: 0,
    per: "account",
    max_qty: 1,
    purchasable: 1,
    reason: "",
    entitlement_key: null,
    grants: null,
    sort_order: 9,
    status: "D",
    plan_overrides: [{ plan_uuid: PLAN.BIZ_LEGACY, state: "INCLUDED", override_price: null }],
    does_something: false,
  },
];
const ADDON_SEEDS: Json[] = ADDON_SEEDS_AS_WRITTEN.map(asStoredAddon);
const ADDON_ADDITION_KEYS = ["does_something"];

/* =============================================================================
 * Companies
 * ========================================================================== */

export const COMPANY = {
  ACME: "company-acme-dental",
  BOLT: "company-bolt-logistics",
  CEDAR: "company-cedar-support",
  DUNE: "company-dune-outbound",
  EMBER: "company-ember-clinic",
} as const;

const planBrief = (uuid: string): Json => {
  const row = PLAN_SEEDS.find((entry) => entry.uuid === uuid) as Json;
  const costs = (row.cost as Json[]) || [];
  const of = (type: string) => costs.find((entry) => entry.type === type);
  return {
    uuid,
    plan_name: row.plan_name,
    product_line: row.product_line,
    tier: row.tier,
    status: row.status,
    monthly_cost: of("MONTHLY")?.original_price ?? null,
    yearly_cost: of("YEARLY")?.original_price ?? null,
    free_storage: row.free_storage,
    per_gb_price: row.per_gb_price,
    cloud_space_amount: "GB",
    licenses: row.licenses,
  };
};

const COMPANY_SEEDS: Json[] = [
  {
    uuid: COMPANY.ACME,
    name: "Acme Dental Group",
    created_at: stampFromNow(-140),
    plan_status: "ACTIVE",
    plan_uuid: PLAN.BIZ_PRO,
    plan: planBrief(PLAN.BIZ_PRO),
    plan_duration: 1,
    is_trial: "N",
    plan_start_date: dayFromNow(-12),
    plan_expiration_date: dayFromNow(18),
    licenses: 12,
    revoked_license_count: 1,
    amount: 250.4,
    did_count: 6,
    site_count: 2,
    sms: 318,
    extra_storage_space: 0,
    email_verified: true,
    payment_verified: true,
    free_did: true,
    kyc_status: "Y",
  },
  {
    uuid: COMPANY.BOLT,
    name: "Bolt Logistics",
    created_at: stampFromNow(-410),
    plan_status: "ACTIVE",
    plan_uuid: PLAN.BIZ_LEGACY,
    plan: planBrief(PLAN.BIZ_LEGACY),
    plan_duration: 12,
    is_trial: "N",
    plan_start_date: dayFromNow(-300),
    plan_expiration_date: dayFromNow(65),
    licenses: 40,
    revoked_license_count: 0,
    amount: 18.05,
    did_count: 3,
    site_count: 1,
    sms: 0,
    extra_storage_space: 5,
    email_verified: true,
    payment_verified: true,
    free_did: false,
    kyc_status: "Y",
  },
  {
    uuid: COMPANY.CEDAR,
    name: "Cedar Support Co",
    created_at: stampFromNow(-9),
    plan_status: "ACTIVE",
    plan_uuid: PLAN.CX_ESSENTIALS,
    plan: planBrief(PLAN.CX_ESSENTIALS),
    plan_duration: 1,
    is_trial: "Y",
    plan_start_date: dayFromNow(-9),
    plan_expiration_date: dayFromNow(5),
    licenses: 3,
    revoked_license_count: 0,
    amount: 0,
    did_count: 1,
    site_count: 1,
    sms: 4,
    extra_storage_space: 0,
    email_verified: true,
    payment_verified: false,
    free_did: true,
    kyc_status: "N",
  },
  {
    uuid: COMPANY.DUNE,
    name: "Dune Outbound",
    created_at: stampFromNow(-95),
    plan_status: "EXPIRED",
    plan_uuid: PLAN.SELL_ESSENTIALS,
    plan: planBrief(PLAN.SELL_ESSENTIALS),
    plan_duration: 1,
    is_trial: "N",
    plan_start_date: dayFromNow(-34),
    plan_expiration_date: dayFromNow(-4),
    licenses: 8,
    revoked_license_count: 0,
    amount: 3.1,
    did_count: 2,
    site_count: 1,
    sms: 77,
    extra_storage_space: 0,
    email_verified: true,
    payment_verified: true,
    free_did: false,
    kyc_status: "Y",
  },
  {
    uuid: COMPANY.EMBER,
    name: "Ember Clinic",
    created_at: stampFromNow(-60),
    plan_status: "INACTIVE",
    plan_uuid: PLAN.BIZ_PRO,
    plan: planBrief(PLAN.BIZ_PRO),
    plan_duration: 1,
    is_trial: "N",
    plan_start_date: dayFromNow(-20),
    plan_expiration_date: dayFromNow(10),
    licenses: 5,
    revoked_license_count: 0,
    amount: 61,
    did_count: 1,
    site_count: 1,
    sms: 0,
    extra_storage_space: 0,
    email_verified: true,
    payment_verified: true,
    free_did: true,
    kyc_status: "Y",
  },
];

/* The Manage drawer's History tab: GET admin/company-ops/history/:uuid. */
const HISTORY: Record<string, Json[]> = {
  [COMPANY.ACME]: [
    {
      id: 902,
      action: "funds:add",
      created_at: stampFromNow(-3),
      admin_email: "ops.lead@backoffice.test.invalid",
      reason: "Goodwill credit after the outage",
      before_state: { amount: 225.4 },
      after_state: { amount: 250.4 },
    },
    {
      id: 871,
      action: "plan",
      created_at: stampFromNow(-12),
      admin_email: ADMIN.email,
      reason: "Moved up at the customer's request",
      before_state: { plan_uuid: PLAN.BIZ_STARTER, licenses: 10 },
      after_state: { plan_uuid: PLAN.BIZ_PRO, plan_name: "Business Professional", licenses: 12 },
    },
  ],
  [COMPANY.EMBER]: [
    {
      id: 640,
      action: "status:SUSPENDED",
      created_at: stampFromNow(-2),
      admin_email: ADMIN.email,
      reason: "Card declined twice",
      before_state: { plan_status: "ACTIVE" },
      after_state: { plan_status: "INACTIVE" },
    },
  ],
};

/* POST admin/company-ops/overview - what the admin API adds for a company. */
const OVERVIEWS: Record<string, Json> = {
  [COMPANY.ACME]: {
    company: {
      uuid: COMPANY.ACME,
      name: "Acme Dental Group",
      status: "ACTIVE",
      is_trial: "N",
      plan_status: "ACTIVE",
      plan_expiration_date: dayFromNow(18),
      plan_duration: 1,
      seats: 12,
    },
    plan: { uuid: PLAN.BIZ_PRO, name: "Business Professional", product_line: "BUSINESS", status: "A", cost_bought_at: 24.65 },
    next_bill: {
      plan_amount: 271.15,
      addons: [
        { addon_id: "fax", name: "Paper-free fax", qty: 2, unit_price: 7.25, amount: 0, included: true },
        { addon_id: "international", name: "International calling pool", qty: 11, unit_price: 13.8, amount: 151.8, included: false },
      ],
      addons_amount: 151.8,
      total: 422.95,
    },
    addons: [
      { uuid: "held-acme-fax", addon_id: "fax", name: "Paper-free fax", qty: 2, unit_price: 7.25, per: "number", status: "ACTIVE", starts_at: dayFromNow(-40), ends_at: null, included: true },
      { uuid: "held-acme-intl", addon_id: "international", name: "International calling pool", qty: 11, unit_price: 13.8, per: "seat", status: "ACTIVE", starts_at: dayFromNow(-12), ends_at: null, included: false },
      { uuid: "held-acme-notes", addon_id: "ai-copilot", name: "Call notes", qty: 4, unit_price: 11, per: "seat", status: "CANCELLED", starts_at: dayFromNow(-70), ends_at: dayFromNow(18), included: false },
    ],
    pending_request: null,
    history: [
      { at: stampFromNow(-3), admin: "ops.lead@backoffice.test.invalid", action: "funds:add", detail: "Added $25.00; balance $250.40 - Goodwill credit after the outage" },
      { at: stampFromNow(-12), admin: ADMIN.email, action: "plan", detail: "Plan changed to Business Professional, 12 seats - Moved up at the customer's request" },
    ],
    unread: [],
  },
  /* On a deactivated plan; the next bill could not be worked out: null, not 0. */
  [COMPANY.BOLT]: {
    company: {
      uuid: COMPANY.BOLT,
      name: "Bolt Logistics",
      status: "ACTIVE",
      is_trial: "N",
      plan_status: "ACTIVE",
      plan_expiration_date: dayFromNow(65),
      plan_duration: 12,
      seats: 40,
    },
    plan: { uuid: PLAN.BIZ_LEGACY, name: "Business Legacy 2024", product_line: "BUSINESS", status: "D", cost_bought_at: null },
    next_bill: { plan_amount: null, addons: [], addons_amount: 0, total: null },
    addons: [],
    pending_request: null,
    history: [],
    /* Read, and there is none: a plan amount with no price set is not "unread". */
    unread: [],
  },
  /* A trial with a downgrade waiting for the next billing date. */
  [COMPANY.CEDAR]: {
    company: {
      uuid: COMPANY.CEDAR,
      name: "Cedar Support Co",
      status: "ACTIVE",
      is_trial: "Y",
      plan_status: "ACTIVE",
      plan_expiration_date: dayFromNow(5),
      plan_duration: 1,
      seats: 3,
    },
    plan: { uuid: PLAN.CX_ESSENTIALS, name: "Support Essentials", product_line: "CX", status: "A", cost_bought_at: 31.6 },
    next_bill: {
      plan_amount: 94.8,
      addons: [{ addon_id: "fax", name: "Paper-free fax", qty: 1, unit_price: null, amount: null, included: false }],
      addons_amount: null,
      total: null,
    },
    addons: [{ uuid: "held-cedar-fax", addon_id: "fax", name: "Paper-free fax", qty: 1, unit_price: null, per: "number", status: "ACTIVE", starts_at: dayFromNow(-9), ends_at: null, included: false }],
    pending_request: { type: "DOWNGRADE", plan_uuid: PLAN.BIZ_STARTER, plan_name: "Business Starter", effective_on: dayFromNow(5) },
    /* The administrators' actions could not be read: null, and named in `unread`. */
    history: null,
    unread: ["history"],
  },
  [COMPANY.DUNE]: {
    company: {
      uuid: COMPANY.DUNE,
      name: "Dune Outbound",
      status: "EXPIRED",
      is_trial: "N",
      plan_status: "EXPIRED",
      plan_expiration_date: dayFromNow(-4),
      plan_duration: 1,
      seats: 8,
    },
    plan: { uuid: PLAN.SELL_ESSENTIALS, name: "Sell Essentials", product_line: "SELL", status: "A", cost_bought_at: 42.75 },
    next_bill: { plan_amount: 342, addons: [], addons_amount: 0, total: 342 },
    addons: [],
    pending_request: { type: "CANCEL", plan_uuid: null, plan_name: null, effective_on: dayFromNow(-4) },
    history: [],
    unread: [],
  },
  [COMPANY.EMBER]: {
    company: {
      uuid: COMPANY.EMBER,
      name: "Ember Clinic",
      status: "SUSPENDED",
      is_trial: "N",
      plan_status: "INACTIVE",
      plan_expiration_date: dayFromNow(10),
      plan_duration: 1,
      seats: 5,
    },
    plan: { uuid: PLAN.BIZ_PRO, name: "Business Professional", product_line: "BUSINESS", status: "A", cost_bought_at: 27.4 },
    next_bill: { plan_amount: 137, addons: [], addons_amount: 0, total: 137 },
    addons: [],
    pending_request: null,
    history: [{ at: stampFromNow(-2), admin: ADMIN.email, action: "status:SUSPENDED", detail: "Company suspended - Card declined twice" }],
    unread: [],
  },
};

/* =============================================================================
 * Fax lines (POST admin/fax/lines) - live, released with days left, gone
 * ========================================================================== */

export const FAX_INCLUDED_PAGES = 120;

const FAX_LINE_SEEDS: Json[] = [
  {
    uuid: "faxline-acme-1",
    did_number: "12125550141",
    company_uuid: COMPANY.ACME,
    company_name: "Acme Dental Group",
    user_uuid: "user-acme-priya",
    user_name: "Priya Raman",
    state: "live",
    added_on: dayFromNow(-40),
    released_at: null,
    release_on: null,
    days_left: null,
    /* Acme's plan includes fax: the licence is held at its list price and costs nothing. */
    licence: { status: "ACTIVE", unit_price: 7.25, ends_at: null, included: true },
    used: 37,
    remaining: 83,
    faxes: 9,
    charged_pages: 0,
    cost: 0,
    carrier_id_known: true,
    unread: [],
  },
  {
    uuid: "faxline-acme-2",
    did_number: "12125550142",
    company_uuid: COMPANY.ACME,
    company_name: "Acme Dental Group",
    user_uuid: null,
    user_name: null,
    state: "live",
    added_on: dayFromNow(-12),
    released_at: null,
    release_on: null,
    days_left: null,
    licence: { status: "CANCELLED", unit_price: 7.25, ends_at: dayFromNow(18), included: true },
    /* Every included page used, and eleven more charged from the rate card. */
    used: 120,
    remaining: 0,
    faxes: 22,
    charged_pages: 11,
    cost: 0.66,
    carrier_id_known: false,
    unread: [],
  },
  {
    uuid: "faxline-cedar-1",
    did_number: "13105550177",
    company_uuid: COMPANY.CEDAR,
    company_name: "Cedar Support Co",
    user_uuid: "user-cedar-tomas",
    user_name: "Tomas Vega",
    state: "live",
    added_on: dayFromNow(-9),
    released_at: null,
    release_on: null,
    days_left: null,
    /* The company holds no fax licence. */
    licence: null,
    /* The SMS service could not be asked: every figure null, not 0. */
    used: null,
    remaining: null,
    faxes: null,
    charged_pages: null,
    cost: null,
    carrier_id_known: true,
    unread: ["usage"],
  },
  {
    uuid: "faxline-bolt-1",
    did_number: "13125550163",
    company_uuid: COMPANY.BOLT,
    company_name: "Bolt Logistics",
    user_uuid: "user-bolt-ines",
    user_name: "Ines Marchetti",
    state: "released",
    added_on: dayFromNow(-210),
    released_at: stampFromNow(-19),
    release_on: dayFromNow(11),
    days_left: 11,
    licence: null,
    used: 0,
    remaining: null,
    faxes: 0,
    charged_pages: 0,
    cost: 0,
    carrier_id_known: true,
    unread: [],
  },
  {
    uuid: "faxline-dune-1",
    did_number: "14155550118",
    company_uuid: COMPANY.DUNE,
    company_name: "Dune Outbound",
    user_uuid: null,
    user_name: null,
    state: "gone",
    added_on: dayFromNow(-300),
    released_at: stampFromNow(-75),
    release_on: null,
    days_left: null,
    licence: null,
    used: null,
    remaining: null,
    faxes: null,
    charged_pages: null,
    cost: null,
    carrier_id_known: false,
    unread: ["usage"],
  },
];

const CARRIER_ANSWERS: Record<string, Json> = {
  "faxline-acme-1": { listed: true, status: "active", application: "fax-app-e2e-7731" },
  "faxline-acme-2": { listed: true, status: "port-pending", application: null },
  "faxline-cedar-1": { listed: true, status: "active", application: "fax-app-e2e-7731" },
  "faxline-bolt-1": { listed: true, status: "active", application: null },
  "faxline-dune-1": { listed: false, status: null, application: null },
};

/* =============================================================================
 * Number stock (GET admin/did/inventory/list and /levels)
 *
 * A row is what the stock list answers today (state / stage / status,
 * company_uuid, company_name) with the names the older screen reads beside
 * them (area_code, area_name, region_name, trunk_attached), plus the two the
 * admin API adds: is_fax_line and sold_to.
 * ========================================================================== */

const PLACES = [
  { region: "NY", city: "New York", area: "212" },
  { region: "NY", city: "Brooklyn", area: "718" },
  { region: "CA", city: "Los Angeles", area: "213" },
  { region: "CA", city: "San Francisco", area: "415" },
  { region: "TX", city: "Austin", area: "512" },
  { region: "FL", city: "Miami", area: "305" },
  { region: "IL", city: "Chicago", area: "312" },
];

type StockKind = "shelf" | "held" | "ordering" | "sold" | "sold-fax" | "unrouted" | "released" | "gone" | "failed";

/* Every state there is, a few times over in the first rows so one page shows
   them all, then mostly shelf stock - which is what a real shelf is. */
const KIND_CYCLE: StockKind[] = ["shelf", "sold", "held", "sold-fax", "released", "shelf", "failed", "unrouted", "ordering", "gone", "shelf", "sold"];

const SOLD_TO = [
  { company_uuid: COMPANY.ACME, company_name: "Acme Dental Group" },
  { company_uuid: COMPANY.BOLT, company_name: "Bolt Logistics" },
  { company_uuid: COMPANY.CEDAR, company_name: "Cedar Support Co" },
];

export const stockRows = (count: number): Json[] =>
  Array.from({ length: count }, (_, index) => {
    const tollfree = index % 9 === 8;
    const place = PLACES[index % PLACES.length];
    const kind: StockKind = index < 36 ? KIND_CYCLE[index % KIND_CYCLE.length] : index % 5 === 0 ? "sold" : index % 17 === 0 ? "released" : "shelf";
    const owner = SOLD_TO[index % SOLD_TO.length];
    const withOwner = ["sold", "sold-fax", "unrouted", "released", "gone"].includes(kind);
    const serial = String(1000 + index).padStart(4, "0");
    const number = tollfree ? `1833555${serial}` : `1${place.area}555${serial}`;
    const shape: Record<StockKind, { state: string; stage: string; status: string }> = {
      shelf: { state: "free", stage: "shelf", status: "free" },
      held: { state: "free", stage: "held", status: "free" },
      ordering: { state: "free", stage: "ordering", status: "free" },
      sold: { state: "assigned", stage: "live", status: "sold" },
      "sold-fax": { state: "assigned", stage: "live", status: "sold" },
      unrouted: { state: "free", stage: "live", status: "free" },
      released: { state: "released", stage: "grace", status: "released" },
      gone: { state: "released", stage: "archived", status: "released" },
      failed: { state: "expired", stage: "failed", status: "expired" },
    };
    const onAccount = ["sold", "sold-fax", "unrouted"].includes(kind);
    return {
      uuid: `stock-${String(index).padStart(4, "0")}`,
      did_number: number,
      did_type: tollfree ? "tollfree" : "local",
      country: "US",
      region: tollfree ? "national" : place.region,
      region_name: tollfree ? "national" : place.region,
      city: tollfree ? null : place.city,
      area_name: tollfree ? null : place.city,
      area_code: tollfree ? "833" : place.area,
      monthly_cost: tollfree ? 2.15 : 1.15,
      trunk_attached: index % 23 !== 7,
      ...shape[kind],
      company_uuid: withOwner ? owner.company_uuid : null,
      company_name: withOwner ? owner.company_name : null,
      ended_at: kind === "released" || kind === "gone" ? stampFromNow(-(3 + (index % 20))) : null,
      created_at: stampFromNow(-(30 + (index % 300))),
      /* the admin API's two */
      is_fax_line: kind === "sold-fax",
      sold_to: onAccount ? { ...owner } : null,
    };
  });
const STOCK_ADDITION_KEYS = ["is_fax_line", "sold_to"];

const stockLevels = (rows: Json[]): Json[] => {
  const buckets = new Map<string, Json>();
  for (const row of rows) {
    const key = `${row.did_type}|${row.region}`;
    const bucket =
      buckets.get(key) ||
      ({ country: "US", did_type: row.did_type, region: row.region, assigned: 0, sold: 0, free: 0, held: 0, expired: 0, failed: 0, released: 0, total: 0, monthly_cost: 0 } as Json);
    const add = (name: string) => (bucket[name] = Number(bucket[name]) + 1);
    add("total");
    bucket.monthly_cost = Math.round((Number(bucket.monthly_cost) + Number(row.monthly_cost)) * 100) / 100;
    if (row.stage === "held") add("held");
    else if (row.stage === "failed") add("failed");
    if (row.state === "assigned") {
      add("assigned");
      add("sold");
    } else if (row.state === "released") add("released");
    else if (row.state === "expired") add("expired");
    /* "free" is the state, as the list's own `states` counts it: on the shelf,
       held in a checkout, being ordered, or on an account and routed nowhere. */
    else if (row.state === "free") add("free");
    buckets.set(key, bucket);
  }
  return [...buckets.values()];
};

/* =============================================================================
 * Scenarios and the recorder
 * ========================================================================== */

export type Refusal = { status: number; body: Json };
export const refusal = (message: string, status = 422): Refusal => ({ status, body: { success: false, message } });

export type MockOptions = {
  /**
   * The server before the admin API's additions: plan rows carry no
   * companies_count / on_pricing_page / addons, add-on rows no
   * does_something, stock rows no is_fax_line / sold_to, and the three new
   * routes (company-ops/overview, fax/lines, fax/lines/carrier) answer 404
   * the way Express answers a path it does not have. The screens must still
   * work, saying less.
   */
  serverWithoutAdditions?: boolean;
  /** The plan list is held for this many milliseconds before it answers. */
  slowPlans?: number;
  /** Any path (suffix match) held for this many milliseconds. */
  slow?: Record<string, number>;
  /** Every list answers with no rows; a company's overview holds nothing. */
  empty?: boolean;
  /**
   * `true`: every read answers 500. A list of path suffixes: only those do.
   * (Saves are refused with `refuse`.)
   */
  fails?: boolean | string[];
  /** Paths (suffix match) that must be refused, and with what. */
  refuse?: Record<string, Refusal>;
  /** How many numbers the stock holds (default 64; the smoothness run uses 500). */
  stockRows?: number;
  /** Replace the plans, add-ons or companies whole. */
  plans?: Json[];
  addons?: Json[];
  companies?: Json[];
  /** Laid over a company's overview answer, by company uuid. */
  overview?: Record<string, Json | null>;
  /** Replace the fax lines whole. */
  faxLines?: Json[];
  /**
   * Parts the server could not READ (it answers null for them and, where the
   * answer has one, names them in `unread`) - which is not the same as there
   * being none:
   *   "plan.companies"      companies_count / companies_active_count null on every plan
   *   "plan.addons"         addons null on every plan
   *   "fax.included_pages"  included_pages null, named in the fax answer's `unread`
   *   "stock.fax"           is_fax_line null on every stock number
   */
  couldNotRead?: ("plan.companies" | "plan.addons" | "fax.included_pages" | "stock.fax")[];
  /**
   * What POST admin/dashboard answers (e2e/support/dashboard-mock.ts):
   * "full" (the default) - every series, calls as the server's stand-in of
   * noughts; "calls" - calls read for real too; "nothing" - empty lists.
   */
  dashboard?: DashboardScenario;
  /** "real": the company list's `logs` keyed as the server keys them (total, active_plan, ...). */
  companyLogs?: "real";
  /** Replace a company's users (POST admin/company/member/list), by company uuid. */
  members?: Record<string, Json[]>;
  /** What "Check with Telnyx" finds (e2e/support/org-settings-mock.ts). Default: everything matches. */
  telnyxCheck?: TelnyxCheckScenario;
  /** The server has no TELNYX_PUBLIC_KEY of its own. */
  noServerTelnyxKey?: boolean;
  /** Stripe test / live (e2e/support/org-settings-mock.ts): companies with a payment in progress, live keys already saved. */
  stripe?: StripeModeOptions;
  /** The companies list carries each company's Stripe mode, as the patched server's does. */
  stripeModeTags?: boolean;
  /** Decide a refusal request by request: answer one to refuse it. */
  refuseIf?: (call: { path: string; method: string; body: Json | null }) => Refusal | null | undefined;
};

export type Call = { path: string; method: string; body: Json | null; query: Record<string, string>; at: number };

export type Recorder = {
  /** Every API request the application made, in order. */
  calls: Call[];
  /** Requests nobody taught the mock - each was aborted. A test with one fails. */
  unmocked: { method: string; url: string }[];
  /** The last body sent to a path (suffix match). */
  lastBody(pathSuffix: string): Json | null;
  /** Every body sent to a path (suffix match), in order. */
  bodies(pathSuffix: string): (Json | null)[];
  /** How many requests went to a path (suffix match). */
  count(pathSuffix: string): number;
  /** The requests to a path (suffix match), in order. */
  to(pathSuffix: string): Call[];
};

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const without = (row: Json, keys: string[]): Json => Object.fromEntries(Object.entries(row).filter(([key]) => !keys.includes(key)));
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** What a list is asked for, read from a POST body or a GET query. */
const asked = (body: Json | null, query: Record<string, string>) => {
  const from = { ...query, ...(body || {}) } as Json;
  return {
    page: Math.max(1, Number(from.page) || 1),
    limit: Math.max(1, Number(from.limit) || 25),
    search: String(from.search || "").trim().toLowerCase(),
    from,
  };
};
const paged = <T>(rows: T[], page: number, limit: number): T[] => rows.slice((page - 1) * limit, page * limit);

/**
 * Install the mock. Returns a recorder so a test can assert what was SENT, not
 * only what was drawn.
 */
export async function mockApi(page: Page, options: MockOptions = {}): Promise<Recorder> {
  const recorder: Recorder = {
    calls: [],
    unmocked: [],
    lastBody(suffix) {
      const hits = recorder.to(suffix);
      return hits.length ? hits[hits.length - 1].body : null;
    },
    bodies: (suffix) => recorder.to(suffix).map((call) => call.body),
    count: (suffix) => recorder.to(suffix).length,
    to: (suffix) => recorder.calls.filter((call) => call.path.endsWith(suffix) || call.path.includes(`${suffix}/`)),
  };

  /* The world this page talks to. Saves change it, so a list read after a
     save shows what was saved. */
  const world = {
    plans: clone(options.plans || PLAN_SEEDS),
    addons: clone(options.addons || ADDON_SEEDS),
    /* With each company's user count and address (company-mock.ts), as the server sends them. */
    companies: clone(options.companies || COMPANY_SEEDS).map((row) => ({ ...(COMPANY_EXTRAS[String(row.uuid)] || {}), ...row })),
    faxLines: clone(options.faxLines || FAX_LINE_SEEDS),
    stock: stockRows(options.stockRows ?? 64),
  };
  if (options.empty) {
    world.plans = [];
    world.addons = [];
    world.companies = [];
    world.faxLines = [];
    world.stock = [];
  }
  const bare = Boolean(options.serverWithoutAdditions);
  const orgSettings = orgSettingsMock({ bare, telnyxCheck: options.telnyxCheck, serverPublicKey: !options.noServerTelnyxKey, companies: () => world.companies, stripe: options.stripe });
  const unread = new Set<string>(options.couldNotRead || []);

  const planRow = (row: Json): Json => {
    if (bare) return without(row, PLAN_ADDITION_KEYS);
    const additions = PLAN_ADDITIONS[String(row.uuid)] || { companies_count: 0, companies_active_count: 0, on_pricing_page: { shown: row.status === "A" && Number(row.show_on_pricing) === 1, reason: row.status !== "A" ? "deactivated" : Number(row.show_on_pricing) === 1 ? null : "hidden" } };
    /* A plan whose status was changed in this test says so. */
    const shownNow = row.status === "A" && Number(row.show_on_pricing) === 1;
    const said = additions.on_pricing_page as Json;
    const onPricing = shownNow === said.shown ? said : { shown: shownNow, reason: shownNow ? null : row.status !== "A" ? "deactivated" : "hidden" };
    return {
      ...row,
      ...additions,
      ...(unread.has("plan.companies") ? { companies_count: null, companies_active_count: null } : {}),
      on_pricing_page: onPricing,
      addons: unread.has("plan.addons") ? null : addonCellsFor(String(row.uuid)),
    };
  };
  /* The cell the public plan list carries - figures as numbers, `purchasable`
     a boolean - with the stored setting beside it. */
  const addonCellsFor = (planUuid: string): Json[] =>
    world.addons
      .filter((addon) => addon.status === "A")
      .map((addon) => {
        const stored = ((addon.plan_overrides as Json[]) || []).find((entry) => entry.plan_uuid === planUuid) || null;
        const state = (stored?.state as string) || "ADD_ON";
        const ownPrice = stored && stored.override_price !== null && stored.override_price !== undefined ? Number(stored.override_price) : null;
        return {
          id: addon.addon_key,
          name: addon.name,
          per: addon.per,
          state,
          price: state === "INCLUDED" ? 0 : state === "ADD_ON" && ownPrice !== null ? ownPrice : Number(addon.price),
          setup_fee: state === "INCLUDED" ? 0 : Number(addon.setup_fee),
          purchasable: Number(addon.purchasable) === 1,
          reason: addon.reason || null,
          override: stored ? stored.state : null,
          override_price: stored && stored.state === "ADD_ON" ? ownPrice : null,
        };
      });
  const addonRow = (row: Json): Json => (bare ? without(row, ADDON_ADDITION_KEYS) : row);
  const stockRow = (row: Json): Json => (bare ? without(row, STOCK_ADDITION_KEYS) : unread.has("stock.fax") ? { ...row, is_fax_line: null } : row);

  const failing = (path: string): boolean => {
    if (options.fails === true) return true;
    if (Array.isArray(options.fails)) return options.fails.some((suffix) => path.endsWith(suffix) || path.includes(`${suffix}/`));
    return false;
  };

  await page.route(
    "**/*",
    async (route: Route) => {
      const request = route.request();
      const url = new URL(request.url());

      /* The locally served build itself: the page, its script, its fonts. */
      if (url.hostname === "localhost" || url.hostname === "127.0.0.1") return route.continue();
      if (url.protocol === "data:" || url.protocol === "blob:") return route.continue();

      /* The organisation's logo, served by the API host as a file. */
      if (url.origin === API_ORIGIN && request.method() === "GET" && /^\/uploads\/.+\.(png|jpg|jpeg|svg|webp)$/.test(url.pathname)) {
        return route.fulfill({ status: 200, contentType: "image/png", body: ONE_PIXEL_PNG });
      }

      /* Anything that is not the made-up API is not answered by anybody. */
      if (url.origin !== API_ORIGIN || !url.pathname.startsWith("/api/")) {
        recorder.unmocked.push({ method: request.method(), url: request.url() });
        return route.abort("blockedbyclient");
      }

      const path = url.pathname.replace(/^\/api\//, "");
      const method = request.method();
      let body: Json | null = null;
      try {
        body = request.postDataJSON() as Json;
      } catch {
        body = null;
      }
      const query = Object.fromEntries(url.searchParams.entries());

      /* The browser asks permission before it sends a JSON body to another
         origin. That question is not a request of the application's. */
      const cors = {
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "*",
        "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
      };
      if (method === "OPTIONS") return route.fulfill({ status: 204, headers: cors });

      recorder.calls.push({ path, method, body, query, at: Date.now() });

      const json = (payload: unknown, status = 200) =>
        route.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(payload) }).catch(() => undefined);
      /* A path this server does not have, the way Express says it. */
      const notFound = () =>
        route
          .fulfill({
            status: 404,
            headers: cors,
            contentType: "text/html; charset=utf-8",
            body: `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>Error</title>\n</head>\n<body>\n<pre>Cannot ${method} /api/${path}</pre>\n</body>\n</html>\n`,
          })
          .catch(() => undefined);
      const is = (verb: string, suffix: string) => method === verb && path === suffix;
      const under = (verb: string, prefix: string) => method === verb && path.startsWith(`${prefix}/`);
      const tail = (prefix: string) => path.slice(prefix.length + 1).split("/");

      for (const [suffix, ms] of Object.entries(options.slow || {})) {
        if (path.endsWith(suffix)) await wait(ms);
      }
      for (const [suffix, answer] of Object.entries(options.refuse || {})) {
        if (path.endsWith(suffix) || path.includes(`${suffix}/`)) return json(answer.body, answer.status);
      }
      const decided = options.refuseIf ? options.refuseIf({ path, method, body }) : null;
      if (decided) return json(decided.body, decided.status);
      const reads = method === "GET" || /\/(list|levels|overview|lines|carrier|info|history|dashboard)(\/|$)/.test(`/${path}`);
      if (reads && failing(path)) return json({ success: false, message: "Something broke on the server (made up by the test)." }, 500);

      /* ---------------------------------------------------------------- plans */
      if (is("POST", "admin/plan/list")) {
        if (options.slowPlans) await wait(options.slowPlans);
        const { search, from } = asked(body, query);
        let rows = world.plans;
        if (search) rows = rows.filter((row) => String(row.plan_name).toLowerCase().includes(search));
        for (const filter of (from.filter as Json[]) || []) {
          if (filter?.key === "status" && filter.value) rows = rows.filter((row) => row.status === filter.value);
          if (filter?.key === "is_default" && filter.value !== undefined && filter.value !== "") rows = rows.filter((row) => String(row.is_default) === String(filter.value));
        }
        return json(listOf(rows.map(planRow)));
      }
      if (under("PUT", "admin/plan/change-status")) {
        const [uuid, status] = tail("admin/plan/change-status");
        const row = world.plans.find((entry) => entry.uuid === uuid);
        if (!row) return json({ success: false, message: "Plan not found." }, 404);
        row.status = status;
        return json({ success: true, message: "Plan status updated successfully" });
      }
      if (under("DELETE", "admin/plan/delete")) {
        const [uuid] = tail("admin/plan/delete");
        world.plans = world.plans.filter((entry) => entry.uuid !== uuid);
        return json({ success: true, message: "Plan deleted successfully" });
      }
      if (is("POST", "admin/plan/create") || is("PUT", "admin/plan/update") || is("POST", "admin/plan/upsert")) {
        const sent = body || {};
        const existing = world.plans.find((entry) => entry.uuid === sent.uuid);
        if (existing) Object.assign(existing, sent);
        else world.plans.push(plan({ ...(sent as PlanSeed), uuid: `plan-new-${world.plans.length + 1}` }));
        return json({ success: true, data: { message: existing ? "Plan updated successfully" : "Plan created successfully", result: {} } });
      }
      if (is("POST", "admin/plan/role-features")) return json({ success: true, data: { message: "Role access saved", result: {} } });
      if (is("POST", "admin/plan/get-rate")) return json(resultOf({ rows: [] }));
      if (under("GET", "admin/plan/info")) {
        const [uuid] = tail("admin/plan/info");
        const row = world.plans.find((entry) => entry.uuid === uuid);
        return json({ success: true, data: row ? planRow(row) : null });
      }
      if (is("POST", "admin/rate/list")) {
        const service = String(body?.service || (body?.rate_type ? "CALL" : "")).toUpperCase() as keyof typeof RATE_CARDS;
        return json(listOf(RATE_CARDS[service] || []));
      }
      if (is("GET", "did/country-list")) return json(listOf([{ uuid: "country-us", country_name: "United States", country_prefix: "1", iso_code: "US" }]));

      /* -------------------------------------------------------------- add-ons */
      if (is("POST", "admin/addon/list")) {
        const { search } = asked(body, query);
        let rows = world.addons;
        if (search) rows = rows.filter((row) => `${row.name} ${row.addon_key}`.toLowerCase().includes(search));
        return json(listOf(rows.map(addonRow)));
      }
      if (is("POST", "admin/addon/upsert")) {
        const sent = body || {};
        /* The server replaces the add-on's whole set of per-plan settings with what it is sent. */
        for (const [index, entry] of ((sent.plan_overrides as Json[]) || []).entries()) {
          if (!world.plans.some((row) => row.uuid === entry.plan_uuid)) {
            return json({ success: false, message: `"plan_overrides[${index}].plan_uuid" names a plan that does not exist` }, 422);
          }
        }
        const existing = world.addons.find((entry) => entry.uuid === sent.uuid);
        const stored = asStoredAddon({ ...(existing || { does_something: false, status: "A" }), ...sent });
        if (existing) Object.assign(existing, stored);
        else world.addons.push({ ...stored, uuid: `addon-new-${world.addons.length + 1}` });
        return json({ success: true, data: { message: existing ? "Add-on updated successfully" : "Add-on created successfully", result: {} } });
      }
      if (under("PUT", "admin/addon/change-status")) {
        const [uuid, status] = tail("admin/addon/change-status");
        const row = world.addons.find((entry) => entry.uuid === uuid);
        if (!row) return json({ success: false, message: "Add-on not found." }, 404);
        row.status = status;
        return json({ success: true, data: { message: "Add-on updated successfully" } });
      }
      if (under("DELETE", "admin/addon/delete")) {
        const [uuid] = tail("admin/addon/delete");
        const row = world.addons.find((entry) => entry.uuid === uuid);
        if (row) row.status = "D";
        return json({ success: true, data: { message: "Add-on deactivated successfully" } });
      }

      /* ------------------------------------------------------------ companies */
      if (is("POST", "admin/company/list")) {
        const { search, page: pageNo, limit } = asked(body, query);
        let rows = world.companies;
        if (search) rows = rows.filter((row) => String(row.name).toLowerCase().includes(search));
        if (options.stripeModeTags) rows = rows.map((row) => ({ ...row, stripe_mode: orgSettings.stripeModeOf(String(row.uuid)) }));
        return json(
          listOf(paged(rows, pageNo, limit), {
            total: rows.length,
            totalItems: rows.length,
            logs:
              options.companyLogs === "real"
                ? companyLogs()
                : [
                    { key: "total_companies", count: rows.length, date: null },
                    { key: "active_companies", count: rows.filter((row) => row.plan_status === "ACTIVE").length, date: null },
                  ],
            planBreakdown: [],
          }),
        );
      }
      if (under("GET", "admin/company/info")) {
        const [uuid] = tail("admin/company/info");
        const row = world.companies.find((entry) => entry.uuid === uuid);
        if (!row) return json({ success: false, message: "Company not found." }, 404);
        if (bare) return json(resultOf(row));
        /* The patched server answers the fields the screens read, by name, and nothing else. */
        const fields = ["uuid", "name", "address", "city", "state", "country", "postal_code", "plan_uuid", "plan_duration", "plan_start_date", "plan_expiration_date", "plan_status", "is_trial", "licenses", "amount", "extra_storage_space", "did_count", "members_count"];
        const plan = row.plan as Json | null;
        return json(
          resultOf({
            ...Object.fromEntries(fields.map((name) => [name, row[name] === undefined ? null : row[name]])),
            plan: plan ? { uuid: plan.uuid, plan_name: plan.plan_name, free_storage: plan.free_storage ?? null, per_gb_price: plan.per_gb_price ?? null } : null,
          }),
        );
      }
      if (is("POST", "admin/company/action")) {
        const row = world.companies.find((entry) => entry.uuid === body?.uuid);
        if (row && body?.action) row.plan_status = body.action;
        return json({ success: true, message: "Status updated successfully" });
      }
      if (is("POST", "admin/dashboard")) return json(dashboardAnswer(options.dashboard ?? "full"));

      /* A company's users: the Manage drawer asks for the earliest one. */
      if (is("POST", "admin/company/member/list")) {
        const uuid = String(body?.company_uuid || "");
        if (!uuid) return json({ success: false, message: '"company_uuid" is required' }, 422);
        const rows = options.members && uuid in options.members ? options.members[uuid] : options.empty ? [] : MEMBERS[uuid] || [];
        const { rows: shown, total } = memberPage(clone(rows), body);
        /* Ordered by id; the answer does not carry it (memberList's attributes). */
        return json(listOf(shown.map((row) => without(row, ["id"])), { total }));
      }

      /* The Manage drawer. */
      if (under("GET", "admin/company-ops/history")) {
        const [uuid] = tail("admin/company-ops/history");
        return json(opsOk(options.empty ? [] : HISTORY[uuid] || [], "History"));
      }
      if (is("POST", "admin/company-ops/plan")) {
        const row = world.companies.find((entry) => entry.uuid === (body?.uuid || body?.company_uuid));
        if (!row) return json({ success: false, message: "Company not found." }, 404);
        if (!String(body?.reason || "").trim()) return json({ success: false, message: "A reason is required." }, 422);
        const target = world.plans.find((entry) => entry.uuid === body?.plan_uuid);
        if (!target) return json({ success: false, message: "Plan not found." }, 404);
        if (target.status !== "A") return json({ success: false, message: "That plan is not active." }, 422);
        row.plan_uuid = target.uuid;
        row.plan = planBrief(String(target.uuid));
        if (body?.licenses) row.licenses = Number(body.licenses);
        return json(opsOk({ company: { plan_uuid: row.plan_uuid, plan: row.plan, licenses: row.licenses } }, `Plan changed to ${target.plan_name}.`));
      }
      if (is("POST", "admin/company-ops/status")) {
        const row = world.companies.find((entry) => entry.uuid === body?.uuid);
        if (row) row.plan_status = body?.status === "ACTIVE" ? "ACTIVE" : "INACTIVE";
        return json(opsOk({ company: { plan_status: row?.plan_status } }, "Status changed"));
      }
      if (is("POST", "admin/company-ops/validity")) {
        const row = world.companies.find((entry) => entry.uuid === body?.uuid);
        if (row && body?.expiration_date) row.plan_expiration_date = body.expiration_date;
        return json(opsOk({ company: { plan_expiration_date: row?.plan_expiration_date } }, "Validity changed"));
      }
      if (is("POST", "admin/company-ops/funds")) {
        const row = world.companies.find((entry) => entry.uuid === body?.uuid);
        const moved = Number(body?.amount) || 0;
        const balance = Math.round((Number(row?.amount || 0) + (body?.direction === "deduct" ? -moved : moved)) * 100) / 100;
        if (row) row.amount = balance;
        return json(opsOk({ balance }, "Funds changed"));
      }

      /* What the admin API adds for a company. */
      if (is("POST", "admin/company-ops/overview")) {
        if (bare) return notFound();
        const uuid = String(body?.company_uuid || "");
        if (!uuid) return json({ success: false, message: "Say which company: company_uuid." }, 422);
        if (options.overview && uuid in options.overview) {
          const laid = options.overview[uuid];
          return laid === null ? json({ success: false, message: "Company not found." }, 404) : json(opsOk({ ...clone(OVERVIEWS[uuid] || {}), ...laid }, "Overview"));
        }
        const company = world.companies.find((entry) => entry.uuid === uuid);
        const answer = OVERVIEWS[uuid];
        if (!company || !answer) return json({ success: false, message: "Company not found." }, 404);
        if (options.empty) return json(opsOk({ ...clone(answer), addons: [], history: [], pending_request: null, next_bill: { plan_amount: null, addons: [], addons_amount: null, total: null }, unread: [] }, "Overview"));
        return json(opsOk(clone(answer), "Overview"));
      }

      /* ----------------------------------------------------------- fax lines */
      if (is("POST", "admin/fax/lines")) {
        if (bare) return notFound();
        const { search, page: pageNo, limit } = asked(body, {});
        if (body?.state && !["live", "released", "gone"].includes(String(body.state))) {
          return json({ success: false, message: "The state must be live, released or gone." }, 422);
        }
        if (Number(body?.limit) > 200) return json({ success: false, message: "The page and the limit must be whole numbers of 1 or more." }, 422);
        let rows = world.faxLines;
        if (body?.company_uuid) rows = rows.filter((row) => row.company_uuid === body.company_uuid);
        if (body?.state) rows = rows.filter((row) => row.state === body.state);
        if (search) {
          const digits = search.replace(/\D/g, "");
          rows = rows.filter(
            (row) =>
              String(row.company_name || "").toLowerCase().includes(search) ||
              String(row.user_name || "").toLowerCase().includes(search) ||
              (digits.length >= 2 && String(row.did_number).includes(digits)),
          );
        }
        const notRead = unread.has("fax.included_pages");
        return json(resultOf({ total: rows.length, page: pageNo, limit, included_pages: notRead ? null : FAX_INCLUDED_PAGES, rows: paged(rows, pageNo, limit), unread: notRead ? ["included_pages"] : [] }));
      }
      if (is("POST", "admin/fax/lines/carrier")) {
        if (bare) return notFound();
        if (!body?.uuid) return json({ success: false, message: "Say which fax line: uuid." }, 422);
        const answer = CARRIER_ANSWERS[String(body.uuid)];
        if (!answer) return json({ success: false, message: "That fax line was not found." }, 404);
        return json(resultOf(answer));
      }

      /* -------------------------------------------------------- number stock */
      if (is("GET", "admin/did/inventory/levels")) return json(resultOf(stockLevels(world.stock)));
      if (is("GET", "admin/did/inventory/list")) {
        const { search, page: pageNo, limit, from } = asked(null, query);
        let rows = world.stock;
        const wantedState = String(from.status || from.state || "").toLowerCase();
        if (wantedState) {
          rows = rows.filter((row) =>
            wantedState === "sold" ? row.state === "assigned" : wantedState === "held" || wantedState === "failed" ? row.stage === wantedState : row.state === wantedState,
          );
        }
        if ("region_name" in from) rows = rows.filter((row) => String(row.region || "") === String(from.region_name));
        if (from.type) rows = rows.filter((row) => row.did_type === from.type);
        if (search) {
          const digits = search.replace(/\D/g, "");
          rows = rows.filter((row) => (digits ? String(row.did_number).includes(digits) : false) || String(row.city || "").toLowerCase().includes(search) || String(row.company_name || "").toLowerCase().includes(search));
        }
        const states = { assigned: 0, free: 0, expired: 0, released: 0 } as Record<string, number>;
        for (const row of world.stock) states[String(row.state)] = (states[String(row.state)] || 0) + 1;
        return json(resultOf({ rows: paged(rows, pageNo, limit).map(stockRow), count: rows.length, total: rows.length, states, page: pageNo, limit }));
      }

      /* -------------------------------------------------------- organisations */
      const orgSetting = orgSettings(method, path, body);
      if (orgSetting === "not-found") return notFound();
      if (orgSetting) return json(orgSetting.body, orgSetting.status);
      if (is("POST", "admin/organisation/list")) return json(listOf(clone(ORGANISATIONS)));
      if (is("POST", "admin/organisation/add-stripe-details")) return json({ success: true, data: { message: "Stripe details added successfully." } });

      /* ------------------------- a company's own lists (company-pages-mock.ts) */
      const companyPage = companyPagesAnswer(method, path, body, { empty: options.empty, failing });
      if (companyPage) return json(companyPage.body, companyPage.status);

      /* -------------------------------------------------- nobody taught this */
      recorder.unmocked.push({ method, url: request.url() });
      return route.abort("blockedbyclient");
    },
  );

  return recorder;
}

/* What the specs name things by. */
export const PLANS = PLAN_SEEDS;
export const ADDONS = ADDON_SEEDS;
export const COMPANIES = COMPANY_SEEDS;
export const FAX_LINES = FAX_LINE_SEEDS;

/** One per-plan setting as the screens send it: the price a number, or null. */
export type Setting = { plan_uuid: string; state: "ADD_ON" | "INCLUDED" | "NOT_AVAILABLE"; override_price: number | null };

/** What the mock has stored for an add-on's per-plan settings, in the form a save sends them back. */
export const storedSettings = (addonUuid: string): Setting[] => {
  const row = ADDON_SEEDS.find((entry) => entry.uuid === addonUuid);
  return ((row?.plan_overrides as Json[]) || []).map((entry) => ({
    plan_uuid: String(entry.plan_uuid),
    state: entry.state as Setting["state"],
    override_price: entry.override_price === null ? null : Number(entry.override_price),
  }));
};

/** Settings in one order, so two sets can be held to each other. */
export const inOrder = (settings: Setting[]): Setting[] => settings.slice().sort((a, b) => a.plan_uuid.localeCompare(b.plan_uuid));
