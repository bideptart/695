"use strict";
// @ts-nocheck — mirror of dist/services/scimMapping.js (People module stage 2, 11 Sep 2026); the dist copy is the proven one.
/* Pure SCIM 2.0 mapping for the People module (no models, no I/O), so it can
   be unit-tested. The service and the router import from here. */
const SCIM_USER_SCHEMA = "urn:ietf:params:scim:schemas:core:2.0:User";
const SCIM_LIST_SCHEMA = "urn:ietf:params:scim:api:messages:2.0:ListResponse";
const SCIM_PATCH_SCHEMA = "urn:ietf:params:scim:api:messages:2.0:PatchOp";
const SCIM_ERROR_SCHEMA = "urn:ietf:params:scim:api:messages:2.0:Error";
const SYSTEM_ROLES = ["AGENT", "SUPERVISOR", "SUB-ADMIN", "MANAGER"];
function text(v) { return v === null || v === undefined ? "" : String(v).trim(); }
/** users.status → SCIM active. Suspended and expired are inactive; invited (PENDING) counts as active, as the references do. */
function activeOf(status) { const s = text(status).toUpperCase(); return !(s === "SUSPENDED" || s === "EXPIRED" || s === "INACTIVE"); }
function toScimUser(row, baseUrl) {
    const id = text(row && row.uuid);
    const first = text(row && row.first_name), last = text(row && row.last_name);
    const email = text(row && row.email);
    const out = {
        schemas: [SCIM_USER_SCHEMA],
        id,
        userName: email,
        name: { givenName: first, familyName: last, formatted: `${first} ${last}`.trim() },
        displayName: `${first} ${last}`.trim() || email,
        emails: email ? [{ value: email, type: "work", primary: true }] : [],
        active: activeOf(row && row.status),
        roles: [{ value: text(row && row.role) || "AGENT", primary: true }],
        meta: {
            resourceType: "User",
            created: row && row.created_at ? new Date(row.created_at).toISOString() : undefined,
            lastModified: row && row.updated_at ? new Date(row.updated_at).toISOString() : undefined,
            location: baseUrl ? `${baseUrl}/Users/${id}` : undefined,
        },
    };
    const ext = text(row && row.extension);
    if (ext)
        out.phoneNumbers = [{ value: ext, type: "extension" }];
    const externalId = row && row.settings && typeof row.settings === "object" ? text(row.settings.scim_external_id) : "";
    if (externalId)
        out.externalId = externalId;
    return out;
}
/** Only the filters identity providers actually send: userName / emails.value / externalId eq "x". */
function parseFilter(filter) {
    const m = /^\s*(userName|emails(?:\.value)?|externalId)\s+eq\s+"([^"]*)"\s*$/i.exec(text(filter));
    if (!m)
        return null;
    const attr = m[1].toLowerCase();
    return { attr: attr === "externalid" ? "externalId" : "email", value: m[2].trim() };
}
/** What a SCIM user body means for our row: names, e-mail, active flag, role, externalId. Missing parts stay undefined. */
function fromScimUser(body) {
    const b = body && typeof body === "object" ? body : {};
    const name = b.name && typeof b.name === "object" ? b.name : {};
    const emails = Array.isArray(b.emails) ? b.emails : [];
    const primary = emails.find((e) => e && e.primary) || emails[0];
    const email = text(b.userName) || text(primary && primary.value);
    let first = text(name.givenName), last = text(name.familyName);
    if (!first && !last && text(name.formatted)) {
        const parts = text(name.formatted).split(/\s+/);
        first = parts[0];
        last = parts.slice(1).join(" ");
    }
    if (!first && !last && text(b.displayName)) {
        const parts = text(b.displayName).split(/\s+/);
        first = parts[0];
        last = parts.slice(1).join(" ");
    }
    if (!first && email)
        first = email.split("@")[0];
    const roleValue = Array.isArray(b.roles) && b.roles[0] ? text(b.roles[0].value || b.roles[0]).toUpperCase() : "";
    const role = SYSTEM_ROLES.includes(roleValue) ? roleValue : undefined;
    return defined({
        email: email ? email.toLowerCase() : undefined,
        first_name: first || undefined,
        last_name: last || undefined,
        active: typeof b.active === "boolean" ? b.active : (typeof b.active === "string" ? b.active.toLowerCase() === "true" : undefined),
        role,
        externalId: text(b.externalId) || undefined,
    });
}
/** Drop the keys that carry nothing, so "not sent" and "sent as empty" stay distinct. */
function defined(obj) { const out = {}; for (const k of Object.keys(obj))
    if (obj[k] !== undefined)
        out[k] = obj[k]; return out; }
/** RFC 7644 PatchOp → the same shape as fromScimUser. Handles "replace"/"add"
    with a value object, and path forms like active, name.givenName, userName,
    emails[type eq "work"].value. "remove" is ignored (nothing here is removable). */
function applyPatchOps(ops) {
    const merged = {};
    const list = Array.isArray(ops) ? ops : [];
    for (const raw of list) {
        const op = raw && typeof raw === "object" ? raw : {};
        const kind = text(op.op).toLowerCase();
        if (kind !== "replace" && kind !== "add")
            continue;
        const path = text(op.path);
        if (!path) {
            Object.assign(merged, fromScimUser(op.value));
            continue;
        }
        const p = path.toLowerCase().replace(/^urn:ietf:params:scim:schemas:core:2\.0:user:/, "");
        const v = op.value;
        if (p === "active")
            merged.active = typeof v === "boolean" ? v : text(v).toLowerCase() === "true";
        else if (p === "name.givenname")
            merged.first_name = text(v) || undefined;
        else if (p === "name.familyname")
            merged.last_name = text(v) || undefined;
        else if (p === "username" || /^emails(\[.*\])?(\.value)?$/.test(p)) {
            const s = typeof v === "object" && v ? text(v.value) : text(v);
            if (s)
                merged.email = s.toLowerCase();
        }
        else if (p === "externalid")
            merged.externalId = text(v) || undefined;
        else if (p === "name")
            Object.assign(merged, fromScimUser({ name: v }));
    }
    return defined(merged);
}
function listResponse(rows, total, startIndex, baseUrl) {
    return { schemas: [SCIM_LIST_SCHEMA], totalResults: total, startIndex, itemsPerPage: rows.length, Resources: rows.map((r) => toScimUser(r, baseUrl)) };
}
function errorBody(status, detail, scimType) {
    const body = { schemas: [SCIM_ERROR_SCHEMA], status: String(status), detail };
    if (scimType)
        body.scimType = scimType;
    return body;
}
/** Bearer token = <company uuid>.<secret>. The secret's sha256 is what the company stores. */
function parseToken(bearer) {
    const m = /^([0-9a-fA-F-]{36})\.([A-Za-z0-9_-]{24,})$/.exec(text(bearer));
    return m ? { companyUuid: m[1].toLowerCase(), secret: m[2] } : null;
}
module.exports = { SCIM_USER_SCHEMA, SCIM_LIST_SCHEMA, SCIM_PATCH_SCHEMA, SCIM_ERROR_SCHEMA, SYSTEM_ROLES, toScimUser, fromScimUser, applyPatchOps, parseFilter, listResponse, errorBody, parseToken, activeOf };
