"use strict";
/* Which Stripe mode the work in progress belongs to, when it is not the
 * company's own: while a webhook event is handled, every Stripe call made for
 * it must use the event's mode (a test payment that completes after its company
 * moved to live is still a test payment).
 *
 *   run(mode, fn)   runs fn - and everything it awaits - in that mode
 *   current()       the mode set by the nearest run(), or null
 *
 * One AsyncLocalStorage for the whole process, even if this file is loaded
 * twice under different paths. Marker: MCM_STRIPE_MODES_V2.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const { AsyncLocalStorage } = require("async_hooks");

const KEY = Symbol.for("mcm.stripeModeContext.v2");
const storage = global[KEY] || (global[KEY] = new AsyncLocalStorage());

const run = (mode, fn) => {
    const m = String(mode || "").trim().toLowerCase();
    if (m !== "test" && m !== "live")
        return fn();
    return storage.run({ stripeMode: m }, fn);
};

const current = () => {
    const store = storage.getStore();
    return store && store.stripeMode ? store.stripeMode : null;
};

module.exports = { run, current };
