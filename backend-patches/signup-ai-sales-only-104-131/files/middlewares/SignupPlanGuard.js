"use strict";
/* signup-phone-check-104-131: which plans the public sign-up may create an account on.
 *
 * The same rule the website uses to offer a plan to a new account, enforced by the server so a
 * hand-made request cannot get round it - and run at the details step (/validator/account, when
 * a plan is named) as well as at /signup and /signup-on-trial, so a customer hears "no" before
 * the payment screen, never after it.
 *
 * A plan is open to a new account when it exists, is active (status A), is shown on the pricing
 * page, is on one of the four public lines (BUSINESS, SELL, CX, AI - not the legacy SUPPORT
 * contact-centre line, kept only for the companies already on it), and is sold self-serve
 * (not sales_led, not billing_model QUOTE: those are "Talk to sales").
 * The AI agents line is sales-only as a whole (owner's call, 25 Sep 2026): the pricing page sells it
 * on a quote, so no AI plan is self-serve here, whatever its own sales_led flag says.
 * Companies already on any plan are untouched: this reads only the plan a NEW sign-up names.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.signupPlanGuardOptional = exports.signupPlanGuard = exports.checkSignupPlan = void 0;
const PUBLIC_LINES = new Set(["BUSINESS", "SELL", "CX", "AI"]);
const SALES_ONLY_LINES = new Set(["AI"]); // signup-ai-sales-only-104-131
const loadPlan = (uuid) => require("../models/Plan").default.findOne({
    where: { uuid },
    attributes: ["uuid", "status", "show_on_pricing", "product_line", "sales_led", "billing_model"],
    raw: true,
});
const checkSignupPlan = async (planUuid, deps = {}) => {
    const uuid = String(planUuid || "").trim();
    if (!uuid) return { ok: false, status: 422, code: "PLAN_REQUIRED", message: "Please choose a plan." };
    const plan = await (deps.loadPlan || loadPlan)(uuid);
    if (!plan || String(plan.status || "A") !== "A" || Number(plan.show_on_pricing) !== 1) {
        return { ok: false, status: 422, code: "PLAN_UNAVAILABLE", message: "This plan is not available. Please choose another plan." };
    }
    if (!PUBLIC_LINES.has(String(plan.product_line || "BUSINESS").toUpperCase())) {
        return { ok: false, status: 422, code: "PLAN_CLOSED_TO_NEW_ACCOUNTS", message: "This plan is no longer offered to new accounts. Please choose another plan." };
    }
    if (Number(plan.sales_led) === 1 || String(plan.billing_model || "").toUpperCase() === "QUOTE" || SALES_ONLY_LINES.has(String(plan.product_line || "").toUpperCase())) {
        return { ok: false, status: 403, code: "PLAN_SALES_LED", message: "This plan is set up with our sales team. Talk to sales to get started." };
    }
    return { ok: true };
};
exports.checkSignupPlan = checkSignupPlan;
const answer = (response, v) => response.status(v.status).send({ success: false, message: v.message, error: { code: v.code, message: v.message } });
/* /signup and /signup-on-trial: a plan is required. A database problem refuses (503); it must
   not wave an unchecked plan through on the path that creates an account. */
const signupPlanGuard = async (request, response, next) => {
    try {
        const v = await (0, exports.checkSignupPlan)(request.body && request.body.plan_uuid);
        return v.ok ? next() : answer(response, v);
    }
    catch (error) {
        console.error("SignupPlanGuard ~ check failed:", error && error.message);
        return response.status(503).send({ success: false, message: "Signup validation is temporarily unavailable.", error: { code: "SIGNUP_VALIDATION_UNAVAILABLE", message: "Signup validation is temporarily unavailable." } });
    }
};
exports.signupPlanGuard = signupPlanGuard;
/* /validator/account: checked only when the body names a plan (the email-first pop-up does not). */
const signupPlanGuardOptional = (request, response, next) => {
    const uuid = request.body && request.body.plan_uuid;
    if (uuid === undefined || uuid === null || String(uuid).trim() === "") return next();
    return (0, exports.signupPlanGuard)(request, response, next);
};
exports.signupPlanGuardOptional = signupPlanGuardOptional;
