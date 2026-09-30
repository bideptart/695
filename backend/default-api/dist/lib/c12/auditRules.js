"use strict";
/* C12's audit rules, kept HERE and not in middlewares/AuditTrail.ts.
 *
 * The reason is the dist install. AuditTrail.ts is a live file, and every live
 * file a package edits is a file that can collide with another lane and a file
 * whose rollback has to be verified. C12's rules are C12's; the only thing they
 * need from AuditTrail is the `AuditTrail(rules)` factory, which is already
 * exported. So the package adds a module and edits nothing.
 *
 * Each of these changes who a call reaches - an extension moves whose phone
 * rings, a default office is what everything with no office of its own falls
 * back to, a caller-ID name is what the person being called sees.
 * `entity_type` matches the thing, not the route, so the entity filter on the
 * audit screen finds a site's changes whether they came from the site screen
 * or from here.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.C12_USER_RULES = exports.C12_RULES = void 0;
/** Anchored exact-path matcher, the same one AuditTrail.ts uses internally. */
const P = (s) => new RegExp(`^${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
exports.C12_RULES = [
    { method: "PUT", path: P("/extension/:user_uuid"), action: "c12.extension.set", entity_type: "user", summary: (r) => { var _a; return `Set an extension to ${((_a = r.body) === null || _a === void 0 ? void 0 : _a.extension) || ""}`.trim(); } },
    { method: "POST", path: P("/extension/pool"), action: "c12.extension.pool", entity_type: "company", summary: "Changed the company's extension range" },
    { method: "POST", path: P("/office/:site_uuid/extension-range"), action: "c12.office.range", entity_type: "site", summary: "Changed a location's extension range" },
    { method: "POST", path: P("/office/:site_uuid/make-default"), action: "c12.office.default", entity_type: "site", summary: "Made a location the default" },
    { method: "DELETE", path: P("/office/:site_uuid"), action: "c12.office.delete", entity_type: "site", summary: "Deleted a location" },
    { method: "POST", path: P("/company/caller-id-name"), action: "c12.caller_id_name.company", entity_type: "company", summary: (r) => { var _a; return `Set the company caller ID name to ${((_a = r.body) === null || _a === void 0 ? void 0 : _a.name) || "nothing"}`; } },
    { method: "POST", path: P("/number/:uuid/caller-id-name"), action: "c12.caller_id_name.number", entity_type: "did_number", summary: (r) => { var _a; return `Set a number's caller ID name to ${((_a = r.body) === null || _a === void 0 ? void 0 : _a.name) || "nothing"}`; } },
    { method: "POST", path: P("/contact-centre/check-roster"), action: "c12.licence.join", entity_type: "queue", summary: "Checked contact-centre licences for a roster" },
];
/** The manager verb sits on its own router under /api/user, so its rule does. */
exports.C12_USER_RULES = [
    { method: "PUT", path: P("/:uuid/manager"), action: "people.manager", entity_type: "user", summary: (r) => { var _a; return (((_a = r.body) === null || _a === void 0 ? void 0 : _a.manager_uuid) ? "Changed who somebody reports to" : "Cleared who somebody reports to"); } },
];
