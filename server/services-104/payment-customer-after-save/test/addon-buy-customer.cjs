// Drives CompanyAddonController.buy for a company that has NO Stripe customer
// yet, paying with a new card, and records which customer it charges.
//
//   node addon-buy-customer.cjs <dist>              exits 0 when the customer saveCard created is charged
//   node addon-buy-customer.cjs <dist> --expect-bug exits 0 when the charge goes out with an empty customer
//
// Every module the controller requires is a fake: no database, Stripe or network.
const path = require("path");
const Module = require("module");

const dist = path.resolve(process.argv[2] || "");
const expectBug = process.argv.includes("--expect-bug");
const target = path.join(dist, "controllers/CompanyAddonController.js");

const seen = { charged: undefined, errors: [], saveCardCalls: 0 };
const company = { uuid: "co-1", stripe_token: null, is_trial: "N", plan_uuid: "plan-1", plan_expiration_date: "2099-01-01" };
const fakes = {
  "../helpers/responseHelper": {
    sendError: (res, message) => { seen.errors.push(message); return res; },
    sendSuccess: (res) => res,
  },
  "./BaseController": { __esModule: true, default: class {} },
  "../models/Company": { __esModule: true, default: { findOne: async () => company } },
  "../models/Card": { __esModule: true, default: { findOne: async () => null } },
  "../models/CompanyAddon": { __esModule: true, default: { count: async () => 0 } },
  "../helpers/CommonHelper": { __esModule: true, default: {
    calculateRemainingAndPlanDays: async () => ({ remainingDays: 20, planDays: 30 }),
    saveCard: async () => {
      seen.saveCardCalls += 1;
      if (process.env.SAVE_FAILS) return { success: false, message: "This payment method is already attached to a different customer." };
      company.stripe_token = "cus_new";
      return { success: true, customer_id: "cus_new", message: "Card saved successfully." };
    },
    getCalculatedTaxDetail: async () => ({ total_cost: 4.4, taxResponse: {} }),
  } },
  "../helpers/stripeHelper": {
    createPaymentIntent: async (cents, currency, customer) => { seen.charged = customer; return { success: false, message: "stopped by the test" }; },
  },
  "../helpers/faxLicenceStore": {
    quoteForCompany: async () => ({ ok: true, addon: { id: 7, name: "Test add-on", price: 6, max_qty: 5, entitlement_key: "" },
      quote: { free: false, actual_cost: 4.4, qty: 1, sub_total: 4.4, monthly_total: 6, setup_fee: 0 } }),
  },
};
const inert = new Proxy(function () {}, { get: (_t, k) => (k === "then" ? undefined : k === "__esModule" ? true : inert), apply: () => inert, construct: () => inert });

const realLoad = Module._load;
Module._load = function (request, parent) {
  if (parent && parent.filename === target) {
    if (request in fakes) return fakes[request];
    if (["crypto", "path", "util", "fs"].includes(request)) return realLoad.apply(this, arguments);
    return inert;
  }
  return realLoad.apply(this, arguments);
};

const Controller = require(target).default;
const c = new Controller();
const req = { auth: { uuid: "u-1", company_uuid: "co-1", first_name: "T", plan_uuid: "plan-1" },
  body: { addon_id: 7, qty: 1, payment: { type: "new-card", payment_method_id: "pm_test", tax_calculation_id: "taxcalc_1" } } };

(async () => {
  await c.buy(req, {});
  const how = seen.charged === undefined ? `never charged (errors: ${seen.errors.join(" | ") || "none"})` : `charged customer ${JSON.stringify(seen.charged)}`;
  console.log(`   add-on purchase, company with no Stripe customer, new card: saveCard ran ${seen.saveCardCalls}x, ${how}`);
  if (process.env.SAVE_FAILS) {
    const stopped = seen.charged === undefined && seen.errors.some((m) => /already attached/.test(m));
    console.log(stopped ? "   a card that could not be saved stops the purchase with its reason" : "   a card that could not be saved was NOT stopped");
    process.exit(stopped ? 0 : 1);
  }
  const good = seen.charged === "cus_new";
  if (expectBug) process.exit(!good && (seen.charged === null || seen.charged === "" || seen.charged === undefined) && seen.saveCardCalls === 1 ? 0 : 1);
  process.exit(good ? 0 : 1);
})().catch((e) => { console.log("   threw:", e.message); process.exit(1); });
