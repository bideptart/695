// Calls the four payment handlers the way Express does - detached from the
// controller, as routers/paymentRoute.js passes them (Main.renewPlanPayment) -
// and records what `this` is when the handler answers through sendError.
//
//   node bound-handlers.cjs <dist>            exits 0 when all four answer with the controller as `this`
//   node bound-handlers.cjs <dist> --expect-bug   exits 0 when they do NOT (reproduces the fault)
//
// Every module the controller requires is replaced by an inert stub, so no
// database, Stripe, Redis or network is touched. Nothing is written.
const path = require("path");
const Module = require("module");

const dist = path.resolve(process.argv[2] || "");
const expectBug = process.argv.includes("--expect-bug");
const target = path.join(dist, "controllers/Stripe/PaymentController.js");

const answers = [];
class FakeBaseController {
  sendError(res, message) { answers.push({ self: this, message }); return res; }
  sendSuccess(res, message) { answers.push({ self: this, message }); return res; }
}

const stub = new Proxy(function () {}, {
  get(_t, key) {
    if (key === "then") return undefined;            // never a promise
    if (key === "__esModule") return true;
    if (key === Symbol.toPrimitive) return () => "";
    if (key === Symbol.iterator) return undefined;
    return stub;
  },
  apply() { return stub; },
  construct() { return stub; },
});

const realLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (parent && parent.filename === target) {
    if (/BaseController$/.test(request)) return { __esModule: true, default: FakeBaseController };
    if (request === "crypto" || request === "path" || request === "util") return realLoad.apply(this, arguments);
    return stub;
  }
  return realLoad.apply(this, arguments);
};

const PaymentController = require(target).default;
const Main = new PaymentController();
/* The handlers reach the alert through `this`; with `this` bound it is this
   instance, so the alert is recorded here instead of sent. */
const alerts = [];
Main.ingestPaymentFailureAlert = (params) => { alerts.push(params); };
const silence = console.error;
console.error = () => {};

const withTimeout = (p) => Promise.race([Promise.resolve(p).catch((e) => ({ thrown: e })), new Promise((r) => setTimeout(() => r({ timeout: true }), 2000))]);

(async () => {
  let ok = 0;
  for (const name of ["charge", "addFundV2", "upgradeTrialPlan", "renewPlanPayment"]) {
    answers.length = 0;
    alerts.length = 0;
    const handler = Main[name];                        // exactly what Express is given
    const req = { auth: { uuid: "u", company_uuid: "c", email: "e" }, body: {}, headers: {}, ip: "127.0.0.1" };
    const result = await withTimeout(handler(req, {}));
    const first = answers[0];
    const bound = Boolean(first) && first.self === Main;
    const how = (first ? `answered "${String(first.message).slice(0, 50)}" with this ${first.self === Main ? "= the controller" : "UNDEFINED"}`
      : result && result.thrown ? `threw: ${String(result.thrown.message).slice(0, 80)}` : "did not answer")
      + (alerts.length ? `; failure alert raised (${alerts[0].paymentType})` : "");
    console.log(`   ${name.padEnd(18)} ${how}`);
    if (bound) ok += 1;
  }
  console.error = silence;
  if (expectBug) {
    if (ok === 0) { console.log("   reproduced: none of the four sees its controller"); process.exit(0); }
    console.log(`   NOT reproduced: ${ok} of 4 already see their controller`); process.exit(1);
  }
  if (ok === 4) { console.log("   all four see their controller"); process.exit(0); }
  console.log(`   only ${ok} of 4 see their controller`); process.exit(1);
})();
