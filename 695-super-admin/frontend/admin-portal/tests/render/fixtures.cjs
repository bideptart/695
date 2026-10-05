/* Stand-in data for the rendering run. NOT the provider's data: every name,
 * price and count here is made up so the screens have something to lay out,
 * and nothing in it is read by the app outside tests/render.
 *
 * Two servers are stood in for: one with the admin API's additions
 * (docs/BACK-OFFICE-PLANS.md) and one without, because the screens have to
 * work - saying less - against both.
 */
const cost = (monthly, yearly, yearlyDiscount) => [
  { type: "MONTHLY", original_price: monthly, discount_price: 0, discount: 0, discount_enabled: false },
  { type: "QUARTERLY", original_price: monthly === null ? null : monthly * 3, discount_price: 0, discount: 0, discount_enabled: false },
  { type: "SIX_MONTH", original_price: monthly === null ? null : monthly * 6, discount_price: 0, discount: 0, discount_enabled: false },
  { type: "YEARLY", original_price: yearly, discount_price: yearlyDiscount || 0, discount: 0, discount_enabled: !!yearlyDiscount },
];

/* As the live plans are stored: a row of 0 for the two cycles nobody priced. */
const costBare = (monthly, yearly) => [
  { type: "MONTHLY", original_price: monthly, discount_price: 0, discount: 0, discount_enabled: false },
  { type: "QUARTERLY", original_price: 0, discount_price: 0, discount: 0, discount_enabled: false },
  { type: "SIX_MONTH", original_price: "0.00", discount_price: 0, discount: 0, discount_enabled: false },
  { type: "YEARLY", original_price: yearly, discount_price: 0, discount: 0, discount_enabled: false },
];

/* Ids as the live ones are: most are GUIDs, and two plans carry seeded ids
   that are GUID-shaped with letters outside hex. To the screens an id is an
   opaque key either way (these two are made up). */
const ODD_IDS = { 2: "k3m9q2z8-w4x7-1234-p5r6-9876543210uv", 3: "a7b0c1d2-e3f4-5678-g9h0-12345678wxyz" };
const uuid = (n) => ODD_IDS[n] || `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const basePlan = (n, over) => ({
  uuid: uuid(n),
  plan_name: `Plan ${n}`,
  description: "Stand-in plan",
  tier: "",
  tier_rank: 0,
  sort_order: 0,
  product_line: "BUSINESS",
  billing_model: "PER_SEAT",
  status: "A",
  show_on_pricing: 1,
  is_popular: 0,
  sales_led: 0,
  is_default: 0,
  is_trial: 0,
  trial_period: 0,
  licenses: 50,
  min_seats: 1,
  cost: cost(18, 216),
  fax_rate_card_uuid: uuid(900),
  sms_rate_card_uuid: uuid(901),
  mms_rate_card_uuid: uuid(902),
  outbound_ratecard_uuid: uuid(903),
  free_calls: null,
  free_sms: null,
  free_outbound_mms: 0,
  did_count: 1,
  did_countries: [{ country_name: "United States", country_prefix: "1" }],
  did_number_type: ["Local"],
  free_storage: 10,
  per_gb_price: 0.5,
  tollfree_rates: 0.05,
  credits: 0,
  features: { plan_features: {} },
  ...over,
});

const PLANS_OLD_SERVER = [
  basePlan(1, { plan_name: "Business phone Basic", tier: "Basic", tier_rank: 1, cost: cost(0, 0), licenses: 0, fax_rate_card_uuid: null }),
  basePlan(2, { plan_name: "Business phone Starter", tier: "Starter", tier_rank: 2, trial_period: 14, free_calls: 500, free_sms: 250 }),
  basePlan(3, { plan_name: "Business phone Professional", tier: "Professional", tier_rank: 3, cost: cost(25, 300, 240), is_popular: 1, licenses: 200, min_seats: 3 }),
  basePlan(4, { plan_name: "Business phone Enterprise with a very long name that has to wrap somewhere sensible", tier: "Enterprise", tier_rank: 4, billing_model: "QUOTE", cost: cost(0, 0), licenses: null }),
  basePlan(5, { plan_name: "Business phone Legacy 2024", tier: "Legacy", tier_rank: 2, status: "D" }),
  basePlan(6, { plan_name: "Business phone Partner", tier: "Partner", tier_rank: 5, show_on_pricing: 0, cost: costBare(12, 144) }),
  basePlan(7, { plan_name: "Sell Essentials", tier: "Essentials", tier_rank: 1, product_line: "SELL", cost: cost(49, 588) }),
  basePlan(8, { plan_name: "Sell Advanced", tier: "Advanced", tier_rank: 2, product_line: "SELL", cost: cost(79, 948), sales_led: 1 }),
  basePlan(9, { plan_name: "Support Essentials", tier: "Essentials", tier_rank: 1, product_line: "CX", cost: cost(39, 468) }),
  basePlan(10, { plan_name: "Support Advanced", tier: "Advanced", tier_rank: 2, product_line: "CX", cost: cost(69, 828), sales_led: 1, fax_rate_card_uuid: "" }),
  basePlan(11, { plan_name: "Contact centre Essentials", tier: "Essentials", tier_rank: 1, product_line: "SUPPORT", cost: cost(59, 708) }),
  basePlan(12, { plan_name: "AI agent pool", tier: "Essentials", tier_rank: 1, product_line: "AI", billing_model: "POOL", pool_size: 2000, cost: cost(400, 4800) }),
  basePlan(13, { plan_name: "Custom plan for Northwind", tier: "", tier_rank: 9, show_on_pricing: 1, cost: cost(null, null), licenses: null, is_default: 0 }),
  basePlan(14, { plan_name: "Trial", tier: "Trial", tier_rank: 0, is_default: 1, cost: cost(0, 0), trial_period: 7 }),
];

const ADDON_DEFS = [
  { id: "fax", name: "Fax line", per: "number", price: 9, setup_fee: 5 },
  { id: "international", name: "International calling pool", per: "seat", price: 20, setup_fee: 0 },
  { id: "ai-copilot", name: "AI Copilot", per: "seat", price: 10, setup_fee: 0 },
  { id: "screen-capture", name: "Agent screen capture", per: "seat", price: 6, setup_fee: 0 },
  { id: "toll-free", name: "Toll-free number", per: "number", price: 12, setup_fee: 0, purchasable: false, reason: "Bought on the Numbers page, where the number itself is chosen." },
];

/* How plan n sells each add-on, for the server with the additions. */
const addonsFor = (plan, n) =>
  ADDON_DEFS.map((addon, i) => {
    const pick = (n + i) % 5;
    let state = "ADD_ON";
    let override = null;
    let override_price = null;
    let price = addon.price;
    if (pick === 0) {
      state = "INCLUDED";
      override = "INCLUDED";
      price = 0;
    } else if (pick === 1) {
      override = "ADD_ON";
      override_price = addon.price - 2;
      price = override_price;
    } else if (pick === 2) {
      state = "NOT_AVAILABLE";
      override = "NOT_AVAILABLE";
    }
    if (addon.id === "fax" && !plan.fax_rate_card_uuid) state = "NOT_AVAILABLE";
    return {
      id: addon.id,
      name: addon.name,
      per: addon.per,
      state,
      price: state === "INCLUDED" ? 0 : price,
      setup_fee: state === "INCLUDED" ? 0 : addon.setup_fee,
      purchasable: addon.purchasable !== false && state !== "NOT_AVAILABLE",
      reason: addon.reason || (state === "NOT_AVAILABLE" ? "Not available on your plan." : null),
      override,
      override_price,
    };
  });

const PLANS_NEW_SERVER = PLANS_OLD_SERVER.map((plan, index) => {
  const n = index + 1;
  const shown = plan.status === "A" && Number(plan.show_on_pricing) === 1 && !(plan.cost[0].original_price === null);
  return {
    ...plan,
    companies_count: [0, 41, 128, 3, 17, 2, 9, 0, 12, 1, 6, 4, 1, null][index],
    companies_active_count: [0, 38, 120, 3, 11, 2, 9, 0, 12, 1, 5, 4, 1, null][index],
    /* A quoted plan is on the page with no price: its card says "Let's talk". */
    on_pricing_page:
      plan.billing_model === "QUOTE" && shown
        ? { shown: true, reason: "no price" }
        : { shown, reason: shown ? null : plan.status !== "A" ? "deactivated" : Number(plan.show_on_pricing) !== 1 ? "hidden" : "no price" },
    addons: n === 13 ? null : addonsFor(plan, n),
  };
});

const overrides = (rows) => rows.map(([planIndex, state, price], i) => ({ uuid: uuid(700 + i), plan_uuid: uuid(planIndex), state, override_price: price === undefined ? null : price }));

const overridesLater = (rows, from) => rows.map(([planIndex, state, price], i) => ({ uuid: uuid(from + i), plan_uuid: uuid(planIndex), state, override_price: price === undefined ? null : price }));

const ADDONS_OLD_SERVER = [
  {
    uuid: uuid(501), addon_key: "fax", name: "Fax line", price: "9.0000", setup_fee: "5.00", per: "number", max_qty: 20, purchasable: 1, reason: null,
    entitlement_key: "messages.access.FAX_LINE", grants: { fax_included_pages: 50, fax_max_pages_per_fax: 30 }, status: "A", sort_order: 1,
    plan_overrides: overrides([[3, "INCLUDED"], [2, "ADD_ON", "8.0000"], [1, "NOT_AVAILABLE"], [7, "ADD_ON", "7.5000"], [5, "INCLUDED"], [99, "INCLUDED"]]),
  },
  {
    uuid: uuid(502), addon_key: "international", name: "International calling pool", price: "20.0000", setup_fee: "0.00", per: "seat", max_qty: 500, purchasable: 1, reason: null,
    entitlement_key: null, grants: { intl_pool_minutes: 2000 }, status: "A", sort_order: 2, plan_overrides: [],
  },
  {
    uuid: uuid(503), addon_key: "ai-copilot", name: "AI Copilot", price: "10.00", setup_fee: "0.00", per: "seat", max_qty: 500, purchasable: 1, reason: null,
    entitlement_key: "advance_call_management.access.TRANSCRIPTION", grants: null, status: "A", sort_order: 3, plan_overrides: overrides([[4, "INCLUDED"]]),
  },
  {
    uuid: uuid(504), addon_key: "screen-capture", name: "Agent screen capture", price: "6.00", setup_fee: "0.00", per: "seat", max_qty: 500, purchasable: 1, reason: null,
    entitlement_key: null, grants: null, status: "A", sort_order: 4, plan_overrides: [],
  },
  {
    uuid: uuid(505), addon_key: "toll-free", name: "Toll-free number", price: "12.00", setup_fee: "0.00", per: "number", max_qty: 0, purchasable: 0,
    reason: "Bought on the Numbers page, where the number itself is chosen.", entitlement_key: null, grants: null, status: "A", sort_order: 5, plan_overrides: [],
  },
  {
    uuid: uuid(506), addon_key: "room-device", name: "Room and desk devices", price: "0.00", setup_fee: "0.00", per: "device", max_qty: 200, purchasable: 1, reason: null,
    entitlement_key: null, grants: null, status: "D", sort_order: 6, plan_overrides: [],
  },
];

/* As the admin API reports today: only the fax licence and the copilot are
   read by anything. */
const ADDONS_NEW_SERVER = ADDONS_OLD_SERVER.map((addon) => ({ ...addon, does_something: ["fax", "ai-copilot"].includes(addon.addon_key) }));

/* A provider's real catalogue is longer than the stand-in one above: 24 plans
   and 18 add-ons, for measuring how many rows a list shows without scrolling. */
const MORE_PLANS = [
  ["Sell Premium", "Premium", 3, "SELL", 119],
  ["Support Premium", "Premium", 3, "CX", 99],
  ["Contact centre Advanced", "Advanced", 2, "SUPPORT", 89],
  ["Contact centre Premium", "Premium", 3, "SUPPORT", 129],
  ["AI agent pool Advanced", "Advanced", 2, "AI", 900],
  ["Business phone Team", "Team", 3, "BUSINESS", 21],
  ["Business phone Nonprofit", "Nonprofit", 6, "BUSINESS", 9],
  ["Sell Starter", "Starter", 0, "SELL", 29],
  ["Support Starter", "Starter", 0, "CX", 19],
  ["Business phone Reseller", "Reseller", 7, "BUSINESS", 14],
].map(([plan_name, tier, tier_rank, product_line, monthly], i) =>
  basePlan(15 + i, { plan_name, tier, tier_rank, product_line, cost: cost(monthly, monthly * 12), ...(product_line === "AI" ? { billing_model: "POOL", pool_size: 5000 } : {}), ...(i === 6 ? { status: "D" } : {}), ...(i === 9 ? { show_on_pricing: 0 } : {}) }),
);
const PLANS_MANY = [...PLANS_OLD_SERVER, ...MORE_PLANS].map((plan, index) => {
  const n = index + 1;
  const shown = plan.status === "A" && Number(plan.show_on_pricing) === 1 && !(plan.cost[0].original_price === null);
  return {
    ...plan,
    companies_count: (n * 7) % 40,
    companies_active_count: (n * 5) % 25 > (n * 7) % 40 ? (n * 7) % 40 : (n * 5) % 25,
    on_pricing_page:
      plan.billing_model === "QUOTE" && shown
        ? { shown: true, reason: "no price" }
        : { shown, reason: shown ? null : plan.status !== "A" ? "deactivated" : Number(plan.show_on_pricing) !== 1 ? "hidden" : "no price" },
    addons: addonsFor(plan, n),
  };
});
const MORE_ADDONS = [
  ["call-recording", "Call recording", "seat", 4],
  ["voicemail-transcription", "Voicemail transcription", "seat", 2],
  ["extra-storage", "Extra storage, 50 GB", "company", 15],
  ["sms-pack", "Text message pack, 1,000", "company", 12],
  ["mms-pack", "Picture message pack, 500", "company", 14],
  ["analytics", "Advanced analytics", "seat", 8],
  ["sso", "Single sign-on", "company", 49],
  ["crm-sync", "CRM sync", "seat", 5],
  ["conference-room", "Conference room licence", "device", 18],
  ["power-dialer", "Power dialer", "seat", 25],
  ["ai-summaries", "AI call summaries", "seat", 7],
  ["number-masking", "Number masking", "number", 3],
].map(([addon_key, name, per, price], i) => ({
  uuid: uuid(507 + i), addon_key, name, price: `${price}.0000`, setup_fee: "0.00", per, max_qty: 500, purchasable: i === 4 ? 0 : 1, reason: i === 4 ? "Sold with the text message pack." : null,
  entitlement_key: null, grants: null, status: i === 9 ? "D" : "A", sort_order: 7 + i, plan_overrides: i % 3 === 0 ? overridesLater([[3, "INCLUDED"], [7, "ADD_ON", `${price - 1}.0000`]], 800 + i * 4) : [], does_something: i % 4 !== 1,
}));

const COMPANIES = [
  {
    uuid: uuid(301), name: "Northwind Traders Ltd", email: "owner@northwind.invalid", plan_uuid: uuid(2), plan_status: "ACTIVE", plan_start_date: "2026-09-02",
    plan_expiration_date: "2026-11-02", plan_duration: 1, licenses: 5, amount: "42.50", is_trial: "N", plan: { uuid: uuid(2), plan_name: "Business phone Starter" },
  },
  {
    uuid: uuid(302), name: "Contoso Health and a long company name", email: "it@contoso.invalid", plan_uuid: uuid(3), plan_status: "ACTIVE", plan_start_date: "2026-01-15",
    plan_expiration_date: "2027-01-15", plan_duration: 12, licenses: 40, amount: "0.00", is_trial: "N", plan: { uuid: uuid(3), plan_name: "Business phone Professional" },
  },
];

const page = (rows) => ({ success: true, data: { message: "Success", result: { page: 1, limit: 200, total: rows.length, totalPages: 1, rows } } });
const RATE_CARDS = page([
  { uuid: uuid(900), name: "Fax US" },
  { uuid: uuid(901), name: "SMS US" },
  { uuid: uuid(902), name: "MMS US" },
  { uuid: uuid(903), name: "Calls US" },
]);

const ADDONS_MANY = [...ADDONS_NEW_SERVER, ...MORE_ADDONS];

module.exports = { PLANS_OLD_SERVER, PLANS_NEW_SERVER, PLANS_MANY, ADDONS_OLD_SERVER, ADDONS_NEW_SERVER, ADDONS_MANY, COMPANIES, RATE_CARDS, ODD_IDS, page, uuid };
