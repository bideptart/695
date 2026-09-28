// @ts-nocheck — mirror of dist/services/ScimService.js (People module stage 2, 11 Sep 2026); the dist copy is the proven one.
/* People module stage 2 (11 Sep 2026): SCIM 2.0 provisioning and the company
   security reads the gateway needs on the request path.

   - securityFor(auth)     the company_security section, through the folded
                           policy read (30 s cache, fails open to {}).
   - idleSecondsFor(auth)  company_security.idle_timeout → seconds or 0.
   - allowedDomainsFor()   company_security.allowed_domains, lower-cased.
   - authenticateToken()   Bearer <company uuid>.<secret> → the company owner's
                           auth context, when provisioning.scim is enabled and
                           sha256(secret) matches the stored hash.
   - create / patch / delete reuse the very same controller paths a person
     clicking Admin › People goes through (breached-password check, duplicate
     e-mail, seat count, routing clean-up), so provisioning can never do what
     an administrator could not. */
const crypto = require("crypto");
const User_1 = require("../models/User");
const Company_1 = require("../models/Company");
const CompanyPolicyService_1 = require("../services/CompanyPolicyService");
const PersonStateService_1 = require("../services/PersonStateService");
const UserController_1 = require("../controllers/UserController");
const M = require("../services/scimMapping");

function sha256(text) { return crypto.createHash("sha256").update(String(text)).digest("hex"); }
function domainOf(dbName) { return String(dbName || "").replace("mcm_", "").concat(process.env.DOMAIN_SUFFIX || "").replace("@", "."); }
function scimError(status, detail, scimType) { const e = new Error(detail); e.scimStatus = status; e.scimType = scimType; return e; }
function fakeRes() { return { statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; }, send(b) { this.body = b; return this; }, setHeader() { return this; } }; }

async function securityFor(auth) {
    try {
        const policy = await CompanyPolicyService_1.default.readPolicy(auth);
        const sec = policy && policy.settings && policy.settings.company_security;
        return sec && typeof sec === "object" ? sec : {};
    } catch (e) { return {}; }
}
async function idleSecondsFor(auth) {
    const idle = (await securityFor(auth)).idle_timeout || {};
    const n = Number(idle.seconds);
    return idle.enabled === true && Number.isFinite(n) && n >= 60 ? Math.floor(n) : 0;
}
async function allowedDomainsFor(auth) {
    const list = (await securityFor(auth)).allowed_domains;
    return (Array.isArray(list) ? list : []).map((d) => String(d || "").trim().toLowerCase().replace(/^@/, "")).filter(Boolean);
}
async function ownerAuthFor(companyUuid) {
    const company = await Company_1.default.findOne({ where: { uuid: companyUuid }, raw: true });
    if (!company || !company.db_name) return null;
    const owner = await User_1.default.findOne({ where: { company_uuid: companyUuid, role: "ADMIN" }, raw: true });
    if (!owner) return null;
    return Object.assign({}, owner, { db_name: company.db_name, domain: domainOf(company.db_name), company_info: company, company });
}
async function authenticateToken(bearer) {
    const parsed = M.parseToken(bearer);
    if (!parsed) return null;
    const auth = await ownerAuthFor(parsed.companyUuid);
    if (!auth) return null;
    const scim = ((await securityFor(auth)).provisioning || {}).scim || {};
    if (scim.enabled !== true || !scim.token_hash) return null;
    const a = Buffer.from(sha256(parsed.secret)), b = Buffer.from(String(scim.token_hash));
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    return auth;
}
async function findFreeExtension(company_uuid) {
    const rows = await User_1.default.findAll({ where: { company_uuid }, attributes: ["extension"], paranoid: false, raw: true });
    const used = new Set(rows.map((r) => Number(r.extension)));
    for (let e = 1000; e <= 9999; e++) if (!used.has(e)) return e;
    throw scimError(409, "No free extension in 1000-9999");
}
async function listUsers(auth, { filter, startIndex, count, baseUrl }) {
    const where = { company_uuid: auth.company_uuid };
    const parsed = M.parseFilter(filter);
    if (parsed && parsed.attr === "email") where.email = parsed.value.toLowerCase();
    const start = Math.max(1, Number(startIndex) || 1), limit = Math.min(200, Math.max(1, Number(count) || 100));
    const { rows, count: total } = await User_1.default.findAndCountAll({ where, order: [["created_at", "ASC"]], offset: start - 1, limit, raw: true });
    const filtered = parsed && parsed.attr === "externalId" ? rows.filter((r) => r.settings && typeof r.settings === "object" && String(r.settings.scim_external_id || "") === parsed.value) : rows;
    return M.listResponse(filtered, parsed && parsed.attr === "externalId" ? filtered.length : total, start, baseUrl);
}
async function getUser(auth, uuid) {
    const row = await User_1.default.findOne({ where: { uuid, company_uuid: auth.company_uuid }, raw: true });
    if (!row) throw scimError(404, "User not found");
    return row;
}
async function createUser(auth, body, baseUrl) {
    const u = M.fromScimUser(body);
    if (!u.email) throw scimError(400, "userName (the e-mail address) is required", "invalidValue");
    const existing = await User_1.default.findOne({ where: { email: u.email }, attributes: ["uuid", "company_uuid"], raw: true });
    if (existing) throw scimError(409, existing.company_uuid === auth.company_uuid ? "A person with this userName already exists" : "This userName cannot be used", "uniqueness");
    const extension = await findFreeExtension(auth.company_uuid);
    const req = { auth, body: { users: [{ first_name: u.first_name || u.email.split("@")[0], last_name: u.last_name || "", email: u.email, extension, role: u.role || "AGENT", phone: "" }], site_uuid: auth.site_uuid, send_invite: true, payment: null }, params: {}, headers: {}, query: {} };
    const res = fakeRes();
    await new UserController_1.default().addMember(req, res);
    const okBody = res.body && res.body.success !== false && res.statusCode < 400;
    const rowErrors = res.body && res.body.data && res.body.data.errors;
    if (!okBody || (Array.isArray(rowErrors) && rowErrors.length)) {
        const detail = (Array.isArray(rowErrors) && rowErrors[0] && rowErrors[0].error) || (res.body && (res.body.message || (res.body.error && res.body.error.message))) || "Could not create the person";
        throw scimError(res.statusCode >= 400 ? res.statusCode : 400, String(detail));
    }
    const row = await User_1.default.findOne({ where: { company_uuid: auth.company_uuid, email: u.email }, raw: true });
    if (!row) throw scimError(500, "The person was not created");
    if (u.externalId) await setExternalId(auth, row.uuid, u.externalId);
    if (u.active === false) await setActive(auth, row.uuid, false);
    return M.toScimUser(await getUser(auth, row.uuid), baseUrl);
}
async function setExternalId(auth, uuid, externalId) {
    const row = await User_1.default.findOne({ where: { uuid, company_uuid: auth.company_uuid }, attributes: ["settings"], raw: true });
    const settings = row && row.settings && typeof row.settings === "object" ? Object.assign({}, row.settings) : {};
    settings.scim_external_id = String(externalId);
    await User_1.default.update({ settings }, { where: { uuid, company_uuid: auth.company_uuid }, hooks: false });
}
async function setActive(auth, uuid, active) {
    const result = active ? await PersonStateService_1.default.reactivate(auth, uuid) : await PersonStateService_1.default.suspend(auth, uuid);
    if (!result.ok) throw scimError(result.status || 400, result.message || "State change refused");
}
async function applyChanges(auth, uuid, changes, baseUrl) {
    const row = await getUser(auth, uuid);
    const fields = {};
    if (changes.first_name !== undefined) fields.first_name = changes.first_name;
    if (changes.last_name !== undefined) fields.last_name = changes.last_name;
    if (changes.email !== undefined && changes.email !== String(row.email).toLowerCase()) {
        const clash = await User_1.default.findOne({ where: { email: changes.email }, attributes: ["uuid"], paranoid: false, raw: true });
        if (clash) throw scimError(409, "This userName cannot be used", "uniqueness");
        fields.email = changes.email;
    }
    if (Object.keys(fields).length) await User_1.default.update(fields, { where: { uuid, company_uuid: auth.company_uuid }, hooks: false });
    if (changes.externalId !== undefined) await setExternalId(auth, uuid, changes.externalId);
    if (typeof changes.active === "boolean" && changes.active !== M.activeOf(row.status)) await setActive(auth, uuid, changes.active);
    return M.toScimUser(await getUser(auth, uuid), baseUrl);
}
async function replaceUser(auth, uuid, body, baseUrl) { return applyChanges(auth, uuid, M.fromScimUser(body), baseUrl); }
async function patchUser(auth, uuid, ops, baseUrl) { return applyChanges(auth, uuid, M.applyPatchOps(ops), baseUrl); }
async function deleteUser(auth, uuid) {
    await getUser(auth, uuid);
    const req = { auth, params: { uuid }, body: {}, headers: {}, query: {} };
    const res = fakeRes();
    await new UserController_1.default().delete(req, res);
    if (res.statusCode >= 400 || (res.body && res.body.success === false)) throw scimError(res.statusCode >= 400 ? res.statusCode : 400, (res.body && (res.body.message || (res.body.error && res.body.error.message))) || "Could not remove the person");
}
exports.sha256 = sha256; exports.securityFor = securityFor; exports.idleSecondsFor = idleSecondsFor; exports.allowedDomainsFor = allowedDomainsFor;
exports.authenticateToken = authenticateToken; exports.listUsers = listUsers; exports.getUser = getUser; exports.createUser = createUser;
exports.replaceUser = replaceUser; exports.patchUser = patchUser; exports.deleteUser = deleteUser; exports.findFreeExtension = findFreeExtension;
exports.default = { securityFor, idleSecondsFor, allowedDomainsFor, authenticateToken, listUsers, getUser, createUser, replaceUser, patchUser, deleteUser };

// the two names reached by dynamic import elsewhere
export { idleSecondsFor, allowedDomainsFor };
