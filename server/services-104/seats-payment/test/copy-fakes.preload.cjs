/* Loaded with `node -r` into the COPY INSTANCE only (run-copy-gate.sh), never
 * into live: the copy has no Stripe account, so the few helpers that would ask
 * Stripe answer from here instead. Everything after them - the add-member
 * payment check, the audit row, the transaction - runs as shipped.
 */
"use strict";
const Module = require("module");
const origLoad = Module._load;
let patchedCommon = false;
let patchedStripe = false;

Module._load = function (request, parent, isMain) {
    const loaded = origLoad.apply(this, arguments);
    let file = "";
    try { file = Module._resolveFilename(request, parent, isMain); } catch (e) { return loaded; }
    if (!patchedCommon && /\/dist\/helpers\/CommonHelper\.js$/.test(file) && loaded && loaded.default) {
        patchedCommon = true;
        const H = loaded.default;
        H.isBreachedPassword = async () => false;
        H.getCalculatedTaxDetail = async (tax_calculation_id, actual_cost, licenses) => {
            const sub = Number(actual_cost) * Number(licenses);
            const tax = Number((sub * 0.1).toFixed(2));
            const total_cost = Number((sub + tax).toFixed(2));
            return { total_cost, taxResponse: { tax_calculation_id, tax_amount: tax, tax_percentage: 10, total_amount: total_cost } };
        };
        H.saveCard = async () => ({ success: true, customer_id: "cus_gate" });
    }
    if (!patchedStripe && /\/dist\/helpers\/stripeHelper\.js$/.test(file) && loaded) {
        patchedStripe = true;
        loaded.retrievePaymentIntent = async (id) => { throw new Error(`No such payment_intent: '${id}'`); };
        loaded.createPaymentIntent = async () => ({ success: false, message: "the copy has no Stripe" });
    }
    return loaded;
};
