"use strict";
/* Every route under /api/admin, with exactly one permission key and the place
   its target is read from. Build plan contract 3.3; pack section 3.1. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.COARSE_ROUTES = exports.PUBLIC_ROUTES = exports.ROUTE_PERMISSIONS = void 0;
exports.lookupRoute = lookupRoute;
exports.registryProblems = registryProblems;
const permissions_1 = require("./vendor/src/permissions");
const company = (key, where = "body") => ({
    type: "company",
    id: { in: where, key },
    company: { in: where, key },
});
const org = (key, where = "params") => ({
    type: "organisation",
    id: { in: where, key },
    organisation: { in: where, key },
});
/** A platform-wide act: no company and no organisation, so only an `all` grant reaches it. */
const PLATFORM = { type: "platform" };
exports.ROUTE_PERMISSIONS = Object.freeze([
    /* --- the admin router's own two routes --- */
    { method: "POST", path: "/login", permission: null, isPublic: true },
    {
        method: "GET", path: "/login-with-token/:uuid", permission: "impersonate.start",
        target: { type: "user", id: { in: "params", key: "uuid" } },
    },
    /* --- add-ons (live only; no source twin in this checkout) --- */
    { method: "POST", path: "/addon/list", permission: "addon.view", target: PLATFORM, liveOnly: true },
    { method: "POST", path: "/addon/upsert", permission: "addon.edit", target: PLATFORM, liveOnly: true },
    { method: "PUT", path: "/addon/change-status/:uuid/:status", permission: "addon.edit", target: { type: "addon", id: { in: "params", key: "uuid" } }, liveOnly: true },
    { method: "DELETE", path: "/addon/delete/:uuid", permission: "addon.edit", target: { type: "addon", id: { in: "params", key: "uuid" } }, liveOnly: true },
    /* --- AI --- */
    { method: "POST", path: "/ai/active-agents-list", permission: "ai.view", target: company("company_uuid") },
    { method: "POST", path: "/ai/company-usages", permission: "ai.view", target: company("company_uuid") },
    { method: "POST", path: "/ai/update-chat-prompt", permission: "ai.edit", target: company("company_uuid") },
    { method: "POST", path: "/ai/update-voice-prompt", permission: "ai.edit", target: company("company_uuid") },
    { method: "POST", path: "/ai/update-welcome-greeting", permission: "ai.edit", target: company("company_uuid") },
    { method: "POST", path: "/ai/voice-enabled", permission: "ai.edit", target: company("company_uuid") },
    { method: "POST", path: "/ai/voice-list", permission: "ai.view", target: PLATFORM },
    { method: "POST", path: "/ai/voice-preview", permission: "ai.view", target: PLATFORM },
    /* --- alerts --- */
    { method: "POST", path: "/alerts/list", permission: "alert.view", target: company("company_uuid") },
    { method: "GET", path: "/alerts/recipients", permission: "alert.view", target: PLATFORM },
    { method: "PUT", path: "/alerts/recipients", permission: "alert.edit", target: PLATFORM },
    { method: "GET", path: "/alerts/rules", permission: "alert.view", target: PLATFORM },
    { method: "PUT", path: "/alerts/rules", permission: "alert.edit", target: PLATFORM },
    { method: "GET", path: "/alerts/:uuid", permission: "alert.view", target: { type: "alert", id: { in: "params", key: "uuid" } } },
    { method: "POST", path: "/alerts/:uuid/acknowledge", permission: "alert.edit", target: { type: "alert", id: { in: "params", key: "uuid" } } },
    { method: "POST", path: "/alerts/:uuid/release-block", permission: "alert.edit", target: { type: "alert", id: { in: "params", key: "uuid" } } },
    { method: "POST", path: "/alerts/:uuid/resolve", permission: "alert.edit", target: { type: "alert", id: { in: "params", key: "uuid" } } },
    /* --- billing --- */
    { method: "POST", path: "/billing/list", permission: "billing.view", target: company("company_uuid") },
    /* --- campaign do-not-call --- */
    { method: "POST", path: "/campaign/dnc/add", permission: "dnc.edit", target: company("company_uuid") },
    { method: "POST", path: "/campaign/dnc/list", permission: "dnc.view", target: company("company_uuid") },
    { method: "DELETE", path: "/campaign/dnc/remove", permission: "dnc.edit", target: company("company_uuid") },
    { method: "POST", path: "/campaign/dnc/upload", permission: "dnc.edit", target: company("company_uuid") },
    /* --- carriers --- */
    { method: "POST", path: "/carrier/list", permission: "carrier.view", target: PLATFORM },
    /* --- companies --- */
    { method: "POST", path: "/company/action", permission: "company.suspend", target: company("uuid") },
    { method: "POST", path: "/company/billing", permission: "billing.view", target: company("company_uuid") },
    { method: "POST", path: "/company/call-history", permission: "call.view", target: company("company_uuid") },
    { method: "POST", path: "/company/create", permission: "company.create", target: PLATFORM },
    { method: "GET", path: "/company/info/:uuid", permission: "company.view", target: company("uuid", "params") },
    { method: "POST", path: "/company/list", permission: "company.view", target: PLATFORM },
    { method: "GET", path: "/company/list-sms", permission: "sms.view", target: company("company_uuid", "query") },
    { method: "GET", path: "/company/list-tenant", permission: "company.view", target: PLATFORM },
    { method: "GET", path: "/company/list-video", permission: "meeting.view", target: company("company_uuid", "query") },
    { method: "POST", path: "/company/member/list", permission: "company.view", target: company("company_uuid") },
    /* plan.migrate is conditional two-person on whether the move raises the price.
       raisesPrice is deliberately NOT extracted: only the caller could supply it,
       and a caller who can say "this costs no more" can skip the second approver.
       Left unset, decide() fails closed and every plan move answers 202 pending
       until platform-api can price the move itself. */
    { method: "POST", path: "/company/plan-update", permission: "plan.migrate", target: company("company_uuid") },
    { method: "POST", path: "/company/settings", permission: "company.edit", target: company("company_uuid") },
    /* D-PA2-10. companyRoute.js:33 mounts the same siteRoute router that
       index.js:47 mounts at /site, so these three reach the identical
       handlers as their /site/... twins below and carry the same keys. Live
       since 3 September; the fixture generator only caught it once it built
       the fixture from a real Router() instead of parsing source one level
       into .use() mounts - see tests/platformGate/fixtures/build_live_fixture.ts. */
    { method: "POST", path: "/company/site-list", permission: "company.view", target: company("company_uuid") },
    {
        method: "DELETE", path: "/company/site/delete/:uuid", permission: "company.edit",
        target: { type: "site", id: { in: "params", key: "uuid" } },
    },
    { method: "POST", path: "/company/site/upsert/:uuid?", permission: "company.edit", target: company("company_uuid") },
    { method: "POST", path: "/company/upsert", permission: "company.edit", target: company("uuid") },
    { method: "POST", path: "/company/verify-payment", permission: "payment.retry", target: company("company_uuid") },
    /* --- customers: the tenant account owners --- */
    { method: "POST", path: "/customer/list", permission: "company.view", target: PLATFORM },
    { method: "GET", path: "/customer/info/:uuid", permission: "company.view", target: { type: "user", id: { in: "params", key: "uuid" } } },
    { method: "POST", path: "/customer/upsert", permission: "company.edit", target: company("company_uuid") },
    { method: "POST", path: "/customer/invited", permission: "company.view", target: PLATFORM },
    {
        method: "DELETE", path: "/customer/delete/:uuid", permission: "company.edit",
        target: { type: "user", id: { in: "params", key: "uuid" } },
    },
    {
        method: "DELETE", path: "/customer/delete/invited/:uuid", permission: "company.edit",
        target: { type: "temp_user", id: { in: "params", key: "uuid" } },
    },
    /* --- dashboard --- */
    { method: "POST", path: "/dashboard", permission: "dashboard.view", target: PLATFORM },
    /* --- numbers --- */
    { method: "POST", path: "/did/action/:uuid", permission: "did.edit", target: { type: "did", id: { in: "params", key: "uuid" } } },
    /* Live only since 28 Sep - D0 redo. Un-commented on the host (it existed,
       dead, in the router file before); adds a number straight to one
       company, so it is company-scoped like /did/list, not PLATFORM like its
       add-did-country/package/* siblings. */
    { method: "POST", path: "/did/add", permission: "did.edit", target: company("company_uuid"), liveOnly: true },
    { method: "POST", path: "/did/add-did-country", permission: "did.edit", target: PLATFORM },
    { method: "POST", path: "/did/countries/list", permission: "did.view", target: PLATFORM },
    { method: "POST", path: "/did/country-list-V2", permission: "did.view", target: PLATFORM },
    { method: "DELETE", path: "/did/country/remove/:uuid", permission: "did.edit", target: { type: "did_country", id: { in: "params", key: "uuid" } } },
    { method: "DELETE", path: "/did/delete/:uuid", permission: "did.release", target: { type: "did", id: { in: "params", key: "uuid" } } },
    { method: "GET", path: "/did/inventory/levels", permission: "did.view", target: PLATFORM, liveOnly: true },
    { method: "GET", path: "/did/inventory/list", permission: "did.view", target: PLATFORM, liveOnly: true },
    { method: "POST", path: "/did/list", permission: "did.view", target: company("company_uuid") },
    { method: "GET", path: "/did/list/:company_uuid", permission: "did.view", target: company("company_uuid", "params") },
    { method: "POST", path: "/did/package/add", permission: "did.edit", target: PLATFORM },
    { method: "POST", path: "/did/package/is_exists", permission: "did.view", target: PLATFORM },
    { method: "POST", path: "/did/package/list", permission: "did.view", target: PLATFORM },
    { method: "PUT", path: "/did/package/status/:uuid", permission: "did.edit", target: { type: "did_package", id: { in: "params", key: "uuid" } } },
    { method: "PUT", path: "/did/package/update/:uuid", permission: "did.edit", target: { type: "did_package", id: { in: "params", key: "uuid" } } },
    { method: "POST", path: "/did/released-number-list", permission: "did.view", target: PLATFORM },
    { method: "POST", path: "/did/unassigned/list", permission: "did.view", target: PLATFORM },
    { method: "POST", path: "/did/update-did-country", permission: "did.edit", target: PLATFORM },
    /* --- meetings --- */
    { method: "GET", path: "/meeting/dashboard", permission: "meeting.view", target: company("company_uuid", "query") },
    { method: "POST", path: "/meeting/listing", permission: "meeting.view", target: company("company_uuid") },
    /* --- notifications --- */
    { method: "POST", path: "/notifications/create", permission: "notification.edit", target: PLATFORM },
    { method: "POST", path: "/notifications/list", permission: "notification.view", target: PLATFORM },
    { method: "POST", path: "/notifications/update", permission: "notification.edit", target: PLATFORM },
    /* --- organisations --- */
    { method: "POST", path: "/organisation/get-meta-data", permission: null, isPublic: true },
    { method: "POST", path: "/organisation/list", permission: "organisation.view", target: PLATFORM },
    { method: "GET", path: "/organisation/get/:uuid", permission: "organisation.view", target: org("uuid") },
    { method: "POST", path: "/organisation/add-domain-source", permission: "organisation.edit", target: PLATFORM },
    { method: "PUT", path: "/organisation/update-domain-source/:uuid", permission: "organisation.edit", target: org("uuid") },
    { method: "PUT", path: "/organisation/update/:uuid", permission: "organisation.edit", target: org("uuid") },
    { method: "PUT", path: "/organisation/add-email-preferences/:uuid", permission: "organisation.edit", target: org("uuid") },
    { method: "POST", path: "/organisation/toggle-status", permission: "organisation.edit", target: { type: "organisation", id: { in: "body", key: "uuid" }, organisation: { in: "body", key: "uuid" } } },
    { method: "POST", path: "/organisation/add-stripe-details", permission: "organisation.edit", target: PLATFORM },
    { method: "POST", path: "/organisation/add-ai-details", permission: "organisation.edit", target: PLATFORM },
    { method: "POST", path: "/organisation/add-omni-details", permission: "organisation.edit", target: PLATFORM },
    { method: "POST", path: "/organisation/add-google-details", permission: "organisation.edit", target: PLATFORM },
    { method: "POST", path: "/organisation/add-azure-details", permission: "organisation.edit", target: PLATFORM },
    { method: "POST", path: "/organisation/add-telnyx-details", permission: "organisation.edit", target: PLATFORM },
    { method: "POST", path: "/organisation/add-hubspot-details", permission: "organisation.edit", target: PLATFORM },
    { method: "POST", path: "/organisation/add-zoho-details", permission: "organisation.edit", target: PLATFORM },
    { method: "POST", path: "/organisation/add-monday-details", permission: "organisation.edit", target: PLATFORM },
    { method: "POST", path: "/organisation/add-pipedrive-details", permission: "organisation.edit", target: PLATFORM },
    { method: "POST", path: "/organisation/add-zenddesk-details", permission: "organisation.edit", target: PLATFORM },
    { method: "POST", path: "/organisation/add-salesforce-details", permission: "organisation.edit", target: PLATFORM },
    /* --- one-time passcodes and portal access --- */
    { method: "GET", path: "/otp/countries", permission: "otp.master", target: PLATFORM },
    { method: "PUT", path: "/otp/countries", permission: "otp.master", target: PLATFORM },
    { method: "GET", path: "/otp/master", permission: "otp.master", target: PLATFORM, liveOnly: true },
    { method: "PUT", path: "/otp/master", permission: "otp.master", target: PLATFORM, liveOnly: true },
    { method: "GET", path: "/otp/portal-access", permission: "security.allowlist.view", target: PLATFORM, liveOnly: true },
    { method: "PUT", path: "/otp/portal-access", permission: "security.allowlist.edit", target: PLATFORM, liveOnly: true },
    /* --- plans --- */
    { method: "POST", path: "/plan/calculate-tax", permission: "plan.view", target: PLATFORM },
    { method: "PUT", path: "/plan/change-status/:uuid/:status", permission: "plan.edit", target: { type: "plan", id: { in: "params", key: "uuid" } } },
    { method: "POST", path: "/plan/create", permission: "plan.edit", target: PLATFORM },
    { method: "POST", path: "/plan/customize-plan", permission: "plan.edit", target: company("company_uuid") },
    { method: "POST", path: "/plan/customize-plan-reply", permission: "plan.edit", target: company("company_uuid") },
    { method: "GET", path: "/plan/customize-plan-view", permission: "plan.view", target: PLATFORM },
    { method: "DELETE", path: "/plan/delete/:uuid", permission: "plan.edit", target: { type: "plan", id: { in: "params", key: "uuid" } } },
    { method: "POST", path: "/plan/get-rate", permission: "rate.view", target: PLATFORM },
    { method: "GET", path: "/plan/info/:uuid", permission: "plan.view", target: { type: "plan", id: { in: "params", key: "uuid" } } },
    { method: "POST", path: "/plan/list", permission: "plan.view", target: PLATFORM },
    { method: "GET", path: "/plan/role-features", permission: "plan.view", target: PLATFORM },
    { method: "POST", path: "/plan/role-features", permission: "plan.edit", target: PLATFORM },
    /* --- rates --- */
    { method: "GET", path: "/rate/call-detail/:prefix", permission: "rate.view", target: PLATFORM },
    { method: "DELETE", path: "/rate/call-rate/delete/:uuid", permission: "rate.edit", target: { type: "call_rate", id: { in: "params", key: "uuid" } } },
    { method: "POST", path: "/rate/call-rate/increase-decrease", permission: "rate.edit", target: PLATFORM },
    { method: "POST", path: "/rate/call-rate/list", permission: "rate.view", target: PLATFORM },
    { method: "POST", path: "/rate/call-rate/upsert", permission: "rate.edit", target: PLATFORM },
    { method: "DELETE", path: "/rate/delete/:uuid", permission: "rate.edit", target: { type: "ratecard", id: { in: "params", key: "uuid" } } },
    { method: "POST", path: "/rate/insert", permission: "rate.edit", target: PLATFORM },
    { method: "POST", path: "/rate/list", permission: "rate.view", target: PLATFORM },
    { method: "POST", path: "/rate/update/:uuid", permission: "rate.edit", target: { type: "ratecard", id: { in: "params", key: "uuid" } } },
    /* --- sites --- */
    { method: "POST", path: "/site/site-list", permission: "company.view", target: company("company_uuid") },
    { method: "POST", path: "/site/site/upsert/:uuid?", permission: "company.edit", target: company("company_uuid") },
    {
        method: "DELETE", path: "/site/site/delete/:uuid", permission: "company.edit",
        target: { type: "site", id: { in: "params", key: "uuid" } },
    },
    /* --- messages --- */
    { method: "POST", path: "/sms/list", permission: "sms.view", target: company("company_uuid") },
    /* --- SMPP gateways (live only; added 23 Sep 07:47 by the "inbox" hand-patch,
       no source twin in this checkout). Platform-wide SMS carrier/trunk config,
       proxied straight to inbox-api - same shape as carrier/list, so it carries
       the existing carrier.* keys rather than a new one. */
    { method: "POST", path: "/smpp-gateway/list", permission: "carrier.view", target: PLATFORM, liveOnly: true },
    { method: "POST", path: "/smpp-gateway/create", permission: "carrier.edit", target: PLATFORM, liveOnly: true },
    { method: "PUT", path: "/smpp-gateway/update/:id", permission: "carrier.edit", target: { type: "smpp_gateway", id: { in: "params", key: "id" } }, liveOnly: true },
    { method: "DELETE", path: "/smpp-gateway/delete/:id", permission: "carrier.edit", target: { type: "smpp_gateway", id: { in: "params", key: "id" } }, liveOnly: true },
    { method: "POST", path: "/smpp-gateway/test", permission: "carrier.edit", target: PLATFORM, liveOnly: true },
    { method: "GET", path: "/smpp-gateway/status", permission: "carrier.view", target: PLATFORM, liveOnly: true },
    /* --- SMS compliance (live only; same 23 Sep patch). The Super Admin review
       queue for 10DLC-style entity/sender-ID/template registration - the same
       act registry.view/registry.edit already name for the 10DLC and
       STIR/SHAKEN registry, so no new key is needed. */
    { method: "POST", path: "/sms-compliance/entities/list", permission: "registry.view", target: PLATFORM, liveOnly: true },
    { method: "POST", path: "/sms-compliance/entities/:id/approve", permission: "registry.edit", target: { type: "sms_compliance_entity", id: { in: "params", key: "id" } }, liveOnly: true },
    { method: "POST", path: "/sms-compliance/entities/:id/reject", permission: "registry.edit", target: { type: "sms_compliance_entity", id: { in: "params", key: "id" } }, liveOnly: true },
    { method: "GET", path: "/sms-compliance/entities/:id/documents/:documentId", permission: "registry.document.read", target: { type: "sms_compliance_entity", id: { in: "params", key: "id" } }, liveOnly: true },
    { method: "POST", path: "/sms-compliance/senders/list", permission: "registry.view", target: PLATFORM, liveOnly: true },
    { method: "POST", path: "/sms-compliance/senders/:id/approve", permission: "registry.edit", target: { type: "sms_sender_id", id: { in: "params", key: "id" } }, liveOnly: true },
    { method: "POST", path: "/sms-compliance/senders/:id/reject", permission: "registry.edit", target: { type: "sms_sender_id", id: { in: "params", key: "id" } }, liveOnly: true },
    { method: "POST", path: "/sms-compliance/templates/list", permission: "registry.view", target: PLATFORM, liveOnly: true },
    { method: "POST", path: "/sms-compliance/templates/:id/approve", permission: "registry.edit", target: { type: "sms_template", id: { in: "params", key: "id" } }, liveOnly: true },
    { method: "POST", path: "/sms-compliance/templates/:id/reject", permission: "registry.edit", target: { type: "sms_template", id: { in: "params", key: "id" } }, liveOnly: true },
    /* --- RCS compliance (live only; same 23 Sep patch). Same review-queue shape
       as SMS compliance, one resource kind (senders), same registry.* keys. */
    { method: "POST", path: "/rcs-compliance/senders/list", permission: "registry.view", target: PLATFORM, liveOnly: true },
    { method: "POST", path: "/rcs-compliance/senders/:id/approve", permission: "registry.edit", target: { type: "rcs_sender", id: { in: "params", key: "id" } }, liveOnly: true },
    { method: "POST", path: "/rcs-compliance/senders/:id/reject", permission: "registry.edit", target: { type: "rcs_sender", id: { in: "params", key: "id" } }, liveOnly: true },
    /* --- company ops (live only; added 28 Sep by "admin-company-ops-104-131",
       no source twin in this checkout - D0 redo). Status/plan/validity/funds
       act directly on one company, so they take the existing per-company
       keys. `validity` and `funds` have no exact catalogue match (see
       COARSE_ROUTES / docs/ADMIN-ROUTE-PERMISSIONS.md): validity only moves
       plan_expiration_date (and, as a side effect, status), which company.edit
       already covers as the general "amend a company" key; funds moves the
       company wallet either direction and the nearest named act is
       credit.issue (issuing wallet credit) - coarse because it also covers
       deducting, which credit.issue does not name. */
    { method: "POST", path: "/company-ops/status", permission: "company.suspend", target: company("uuid"), liveOnly: true },
    { method: "POST", path: "/company-ops/plan", permission: "plan.migrate", target: company("uuid"), liveOnly: true },
    {
        method: "POST", path: "/company-ops/validity", permission: "company.edit", target: company("uuid"), liveOnly: true,
        coarse: "no catalogue key names 'extend or shorten a company's plan validity'; company.edit is the general amend-a-company act",
    },
    {
        method: "POST", path: "/company-ops/funds", permission: "credit.issue", target: company("uuid"), liveOnly: true,
        coarse: "credit.issue names issuing wallet credit; this route also deducts, which no catalogue key names",
    },
    { method: "GET", path: "/company-ops/history/:uuid", permission: "company.view", target: company("uuid", "params"), liveOnly: true },
    /* --- number purchase (live only; added 28 Sep by "number-purchase-otp-
       104-131", no source twin in this checkout - D0 redo). Every route here
       is ALSO gated super-admin-only at the Express layer
       (NumberPurchaseController.superAdminOnly, ahead of this gate) - the key
       below is this gate's own, independent check, not a substitute for it.
       The whole family is one OTP-gated ordering workflow (request numbers,
       resend the code, verify it, or cancel before it completes), so all
       four write routes take number.order; list is a plain read. */
    { method: "GET", path: "/number-purchase/list", permission: "did.view", target: PLATFORM, liveOnly: true },
    { method: "POST", path: "/number-purchase/request", permission: "number.order", target: PLATFORM, liveOnly: true },
    {
        method: "POST", path: "/number-purchase/resend", permission: "number.order", target: PLATFORM, liveOnly: true,
        coarse: "no catalogue key names 'resend an order's OTP'; grouped under the same order workflow as request/verify/cancel",
    },
    {
        method: "POST", path: "/number-purchase/verify", permission: "number.order", target: PLATFORM, liveOnly: true,
        coarse: "no catalogue key names 'verify an order's OTP'; grouped under the same order workflow as request/resend/cancel",
    },
    {
        method: "POST", path: "/number-purchase/cancel", permission: "number.order", target: PLATFORM, liveOnly: true,
        coarse: "no catalogue key names 'cancel a pending order'; nearer to abandoning an order than to number.release (which frees an already-assigned number)",
    },
    /* --- users inside a company --- */
    {
        method: "POST", path: "/user/add-member/:company_uuid", permission: "company.edit",
        target: company("company_uuid", "params"),
    },
    { method: "POST", path: "/user/assign-did", permission: "number.assign", target: company("company_uuid") },
    { method: "POST", path: "/user/role-list", permission: "company.view", target: company("company_uuid") },
]);
const keyOf = (method, path) => `${method.toUpperCase()} ${path}`;
const BY_KEY = new Map(exports.ROUTE_PERMISSIONS.map((r) => [keyOf(r.method, r.path), r]));
function lookupRoute(method, path) {
    var _a;
    return (_a = BY_KEY.get(keyOf(method, path))) !== null && _a !== void 0 ? _a : null;
}
exports.PUBLIC_ROUTES = Object.freeze(exports.ROUTE_PERMISSIONS.filter((r) => r.isPublic === true));
exports.COARSE_ROUTES = Object.freeze(exports.ROUTE_PERMISSIONS.filter((r) => typeof r.coarse === "string"));
/** Registry self-check: one key per route, and every key known to the catalogue. */
function registryProblems() {
    const problems = [];
    const seen = new Set();
    for (const r of exports.ROUTE_PERMISSIONS) {
        const k = keyOf(r.method, r.path);
        if (seen.has(k))
            problems.push(`duplicate route in the registry: ${k}`);
        seen.add(k);
        if (r.isPublic) {
            if (r.permission !== null)
                problems.push(`${k} is public and also names a permission key`);
            continue;
        }
        if (r.permission === null)
            problems.push(`${k} names no permission key and is not declared public`);
        else if (!(0, permissions_1.isKnownPermission)(r.permission))
            problems.push(`${k} names an unknown permission key: ${r.permission}`);
    }
    return problems;
}
