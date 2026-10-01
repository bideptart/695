"use strict";
// Permission catalogue. Contract 3.3 plus the keys the existing admin routes need.
// Zero dependencies: this file must not import anything outside packages/authz.
Object.defineProperty(exports, "__esModule", { value: true });
exports.REAUTH_FUTURE_SKEW_MS = exports.REAUTH_WINDOW_MS = exports.ALL_PERMISSION_KEYS = exports.PERMISSION_CATALOGUE = exports.CREDIT_TWO_PERSON_BOUND_MICROS = void 0;
exports.getPermission = getPermission;
exports.isKnownPermission = isKnownPermission;
exports.requiresTwoPerson = requiresTwoPerson;
exports.requiresReauth = requiresReauth;
/** Credit above this value needs a second approver (the "L2 bound", contract 3.3). */
exports.CREDIT_TWO_PERSON_BOUND_MICROS = 50000000;
function p(key, description, opts = {}) {
    var _a, _b, _c, _d;
    return {
        key,
        description,
        reauth: (_a = opts.reauth) !== null && _a !== void 0 ? _a : false,
        twoPerson: (_b = opts.twoPerson) !== null && _b !== void 0 ? _b : false,
        topLevelOnly: (_c = opts.topLevelOnly) !== null && _c !== void 0 ? _c : false,
        auditAsRead: (_d = opts.auditAsRead) !== null && _d !== void 0 ? _d : false,
    };
}
exports.PERMISSION_CATALOGUE = Object.freeze([
    // Companies
    p('company.view', 'Read a company record'),
    p('company.create', 'Create a company'),
    p('company.edit', 'Amend or delete a company, its sites and its people'),
    p('company.suspend', 'Change a company service state: restrict, suspend, reactivate, cancel'),
    p('company.purge', 'Request the destruction of a cancelled company and its database', {
        twoPerson: true,
    }),
    // Plans
    p('plan.view', 'Read plans and entitlements'),
    p('plan.edit', 'Create or amend a draft plan'),
    p('plan.publish', 'Publish an immutable plan version', { twoPerson: true }),
    // Conditional: a migration that raises a price needs a second administrator.
    // One that lowers or holds it does not. The route's target says which.
    p('plan.migrate', 'Move companies between plan versions', { twoPerson: 'conditional' }),
    // Rates
    p('rate.view', 'Read rate cards'),
    p('rate.edit', 'Create or amend a draft rate card'),
    p('rate.publish', 'Publish an immutable rate card version', { twoPerson: true }),
    // Cost and margin
    p('cost.view', 'Read carrier and vendor cost', { topLevelOnly: true }),
    p('cost.edit', 'Amend the cost price book', { topLevelOnly: true }),
    p('margin.view', 'Read margin figures', { topLevelOnly: true }),
    // Money in
    p('invoice.view', 'Read invoices', { topLevelOnly: true }),
    p('invoice.issue', 'Issue an invoice', { topLevelOnly: true }),
    p('invoice.void', 'Void an issued invoice', { twoPerson: true, topLevelOnly: true }),
    p('credit.issue', 'Issue a credit note or wallet credit', { twoPerson: 'conditional' }),
    p('payment.retry', 'Retry a failed payment'),
    p('dunning.override', 'Override a dunning step'),
    p('charging.enable', 'Turn real charging on for a company', { twoPerson: true }),
    p('billing.view', 'Read the billing screens'),
    // Numbers and carriers
    p('number.order', 'Order a number from a carrier'),
    p('number.assign', 'Assign a number to a company'),
    p('number.release', 'Release a number'),
    p('carrier.view', 'Read carrier configuration'),
    p('carrier.edit', 'Amend carrier configuration'),
    p('did.view', 'Read number inventory'),
    p('did.edit', 'Amend number inventory'),
    p('did.import', 'Import numbers into inventory'),
    p('did.release', 'Release a number from inventory'),
    // Recordings and personal data
    p('recording.play', 'Listen to a call recording', { reauth: true, auditAsRead: true }),
    p('recording.export', 'Download a call recording', { reauth: true, auditAsRead: true }),
    p('report.view', 'Read reports'),
    p('report.export.pii', 'Export a report containing personal data', {
        reauth: true,
        auditAsRead: true,
    }),
    p('dashboard.view', 'Read the platform dashboard'),
    p('call.view', 'Read call records', { auditAsRead: true }),
    p('sms.view', 'Read message records', { auditAsRead: true }),
    p('meeting.view', 'Read meeting records', { auditAsRead: true }),
    // Impersonation
    p('impersonate.start', 'Start a governed impersonation session', { reauth: true }),
    p('impersonate.stop', 'End an impersonation session'),
    p('impersonate.view', 'Read impersonation sessions'),
    // Platform administration
    p('admin.view', 'Read platform administrators'),
    p('admin.invite', 'Invite a platform administrator'),
    p('admin.disable', 'Disable a platform administrator'),
    p('admin.grant', 'Grant or revoke a role', { twoPerson: 'conditional', topLevelOnly: true }),
    p('admin.role.edit', 'Create or amend a custom role', { reauth: true, topLevelOnly: true }),
    p('audit.view', 'Read the audit log', { topLevelOnly: true }),
    p('approval.view', 'Read approval requests'),
    p('approval.decide', 'Approve or reject an approval request'),
    p('security.allowlist.view', 'Read the staff IP allow list', { topLevelOnly: true }),
    p('security.allowlist.edit', 'Amend the staff IP allow list', { topLevelOnly: true }),
    p('otp.master', 'Use the master one-time passcode setting', { reauth: true }),
    // Fraud, spend caps and provisioning (lane PA-8)
    p('fraud.view', 'Read fraud alerts, rules and the high-cost destination list'),
    p('fraud.act', 'Acknowledge or resolve a fraud alert, amend rules, caps and the high-cost list'),
    p('provisioning.view', 'Read provisioning jobs and tenant database observations'),
    p('provisioning.retry', 'Resume, retry, stop or roll back a provisioning job'),
    // The nightly roll-up collector. Lane PA-8 borrowed the two provisioning keys
    // for it and asked for its own; these are they. A collection run is not a
    // customer provisioning job and should not need the key that resumes one.
    p('rollup.view', 'Read roll-up collection runs, their steps and the kill switch', {
        topLevelOnly: true,
    }),
    p('rollup.run', 'Start, resume or stop a roll-up collection, and set the kill switch', {
        topLevelOnly: true,
    }),
    // Retention, legal hold, registries and data-subject requests (lane PA-8)
    p('retention.view', 'Read retention policies and legal holds'),
    p('retention.edit', 'Amend a retention policy'),
    p('legalhold.edit', 'Place or lift a legal hold'),
    p('dsr.export', 'Build a data-subject export manifest', { reauth: true, auditAsRead: true }),
    p('dsr.erase', 'Request erasure of a data subject', { twoPerson: true, topLevelOnly: true }),
    p('registry.view', 'Read the 10DLC and STIR/SHAKEN registry'),
    p('registry.edit', 'Record or amend a registry entry'),
    // PA-GAP-1: registry.view also covers four list routes (sms-compliance
    // entities/senders/templates, rcs-compliance senders) that a review queue
    // polls often; auditAsRead on registry.view would log every poll. The one
    // route that actually opens a person's document - the compliance document
    // download - gets its own key instead, so only that read is logged. Held by
    // support_l2, network_ops and compliance (they run or support the review
    // queue), but deliberately NOT by read_only: it is the default for a new
    // hire and for auditors, and unlike registry.view (a list) this key opens
    // an identity document (business registration papers), which read_only
    // should not get just by inheriting registry.view. See roles.ts.
    p('registry.document.read', 'Download a compliance registry document (e.g. a business registration paper)', {
        auditAsRead: true,
    }),
    p('support.trace', 'Trace one call across every source that holds part of it', {
        auditAsRead: true,
    }),
    // Organisation, add-ons and the rest of the existing admin surface
    p('organisation.view', 'Read organisation settings'),
    p('organisation.edit', 'Amend organisation settings'),
    p('addon.view', 'Read the add-on catalogue'),
    p('addon.edit', 'Amend the add-on catalogue'),
    p('ai.view', 'Read AI configuration and usage'),
    p('ai.edit', 'Amend AI configuration'),
    p('alert.view', 'Read alerts'),
    p('alert.edit', 'Amend alert rules'),
    p('notification.view', 'Read notification templates and history'),
    p('notification.edit', 'Create or amend a notification template or rule'),
    p('notification.send', 'Send or re-send a notification'),
    p('dnc.view', 'Read do-not-call lists'),
    p('dnc.edit', 'Amend do-not-call lists'),
]);
const BY_KEY = new Map(exports.PERMISSION_CATALOGUE.map((d) => [d.key, d]));
exports.ALL_PERMISSION_KEYS = Object.freeze(exports.PERMISSION_CATALOGUE.map((d) => d.key));
function getPermission(key) {
    var _a;
    return (_a = BY_KEY.get(key)) !== null && _a !== void 0 ? _a : null;
}
function isKnownPermission(key) {
    return BY_KEY.has(key);
}
/** Resolves the conditional two-person keys against the target of this request. */
function requiresTwoPerson(key, target) {
    const def = BY_KEY.get(key);
    if (!def)
        return true; // fail closed
    if (def.twoPerson === true)
        return true;
    if (def.twoPerson !== 'conditional')
        return false;
    if (key === 'credit.issue') {
        const amount = target === null || target === void 0 ? void 0 : target.amountMicros;
        if (amount === null || amount === undefined)
            return true; // fail closed
        return amount > exports.CREDIT_TWO_PERSON_BOUND_MICROS;
    }
    if (key === 'admin.grant') {
        return (target === null || target === void 0 ? void 0 : target.roleKey) === 'platform_owner';
    }
    if (key === 'plan.migrate') {
        const raises = target === null || target === void 0 ? void 0 : target.raisesPrice;
        if (raises === null || raises === undefined)
            return true; // fail closed
        return raises;
    }
    return true;
}
function requiresReauth(key) {
    const def = BY_KEY.get(key);
    if (!def)
        return true; // fail closed
    return def.reauth;
}
/** Re-authentication is fresh for ten minutes (contract 3.2). */
exports.REAUTH_WINDOW_MS = 10 * 60 * 1000;
/**
 * A re-auth stamped slightly ahead of us is a clock difference, not a forgery:
 * a DATETIME column rounds to the nearest second, and the database's clock is
 * not the application's. Beyond this, treat it as not fresh.
 */
exports.REAUTH_FUTURE_SKEW_MS = 60 * 1000;
