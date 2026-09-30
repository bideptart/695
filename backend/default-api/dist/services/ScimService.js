"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.idleSecondsFor = idleSecondsFor;
exports.allowedDomainsFor = allowedDomainsFor;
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
function securityFor(auth) {
    return __awaiter(this, void 0, void 0, function* () {
        try {
            const policy = yield CompanyPolicyService_1.default.readPolicy(auth);
            const sec = policy && policy.settings && policy.settings.company_security;
            return sec && typeof sec === "object" ? sec : {};
        }
        catch (e) {
            return {};
        }
    });
}
function idleSecondsFor(auth) {
    return __awaiter(this, void 0, void 0, function* () {
        const idle = (yield securityFor(auth)).idle_timeout || {};
        const n = Number(idle.seconds);
        return idle.enabled === true && Number.isFinite(n) && n >= 60 ? Math.floor(n) : 0;
    });
}
function allowedDomainsFor(auth) {
    return __awaiter(this, void 0, void 0, function* () {
        const list = (yield securityFor(auth)).allowed_domains;
        return (Array.isArray(list) ? list : []).map((d) => String(d || "").trim().toLowerCase().replace(/^@/, "")).filter(Boolean);
    });
}
function ownerAuthFor(companyUuid) {
    return __awaiter(this, void 0, void 0, function* () {
        const company = yield Company_1.default.findOne({ where: { uuid: companyUuid }, raw: true });
        if (!company || !company.db_name)
            return null;
        const owner = yield User_1.default.findOne({ where: { company_uuid: companyUuid, role: "ADMIN" }, raw: true });
        if (!owner)
            return null;
        return Object.assign({}, owner, { db_name: company.db_name, domain: domainOf(company.db_name), company_info: company, company });
    });
}
function authenticateToken(bearer) {
    return __awaiter(this, void 0, void 0, function* () {
        const parsed = M.parseToken(bearer);
        if (!parsed)
            return null;
        const auth = yield ownerAuthFor(parsed.companyUuid);
        if (!auth)
            return null;
        const scim = ((yield securityFor(auth)).provisioning || {}).scim || {};
        if (scim.enabled !== true || !scim.token_hash)
            return null;
        const a = Buffer.from(sha256(parsed.secret)), b = Buffer.from(String(scim.token_hash));
        if (a.length !== b.length || !crypto.timingSafeEqual(a, b))
            return null;
        return auth;
    });
}
function findFreeExtension(company_uuid) {
    return __awaiter(this, void 0, void 0, function* () {
        const rows = yield User_1.default.findAll({ where: { company_uuid }, attributes: ["extension"], paranoid: false, raw: true });
        const used = new Set(rows.map((r) => Number(r.extension)));
        for (let e = 1000; e <= 9999; e++)
            if (!used.has(e))
                return e;
        throw scimError(409, "No free extension in 1000-9999");
    });
}
function listUsers(auth_1, _a) {
    return __awaiter(this, arguments, void 0, function* (auth, { filter, startIndex, count, baseUrl }) {
        const where = { company_uuid: auth.company_uuid };
        const parsed = M.parseFilter(filter);
        if (parsed && parsed.attr === "email")
            where.email = parsed.value.toLowerCase();
        const start = Math.max(1, Number(startIndex) || 1), limit = Math.min(200, Math.max(1, Number(count) || 100));
        const { rows, count: total } = yield User_1.default.findAndCountAll({ where, order: [["created_at", "ASC"]], offset: start - 1, limit, raw: true });
        const filtered = parsed && parsed.attr === "externalId" ? rows.filter((r) => r.settings && typeof r.settings === "object" && String(r.settings.scim_external_id || "") === parsed.value) : rows;
        return M.listResponse(filtered, parsed && parsed.attr === "externalId" ? filtered.length : total, start, baseUrl);
    });
}
function getUser(auth, uuid) {
    return __awaiter(this, void 0, void 0, function* () {
        const row = yield User_1.default.findOne({ where: { uuid, company_uuid: auth.company_uuid }, raw: true });
        if (!row)
            throw scimError(404, "User not found");
        return row;
    });
}
function createUser(auth, body, baseUrl) {
    return __awaiter(this, void 0, void 0, function* () {
        const u = M.fromScimUser(body);
        if (!u.email)
            throw scimError(400, "userName (the e-mail address) is required", "invalidValue");
        const existing = yield User_1.default.findOne({ where: { email: u.email }, attributes: ["uuid", "company_uuid"], raw: true });
        if (existing)
            throw scimError(409, existing.company_uuid === auth.company_uuid ? "A person with this userName already exists" : "This userName cannot be used", "uniqueness");
        const extension = yield findFreeExtension(auth.company_uuid);
        const req = { auth, body: { users: [{ first_name: u.first_name || u.email.split("@")[0], last_name: u.last_name || "", email: u.email, extension, role: u.role || "AGENT", phone: "" }], site_uuid: auth.site_uuid, send_invite: true, payment: null }, params: {}, headers: {}, query: {} };
        const res = fakeRes();
        yield new UserController_1.default().addMember(req, res);
        const okBody = res.body && res.body.success !== false && res.statusCode < 400;
        const rowErrors = res.body && res.body.data && res.body.data.errors;
        if (!okBody || (Array.isArray(rowErrors) && rowErrors.length)) {
            const detail = (Array.isArray(rowErrors) && rowErrors[0] && rowErrors[0].error) || (res.body && (res.body.message || (res.body.error && res.body.error.message))) || "Could not create the person";
            throw scimError(res.statusCode >= 400 ? res.statusCode : 400, String(detail));
        }
        const row = yield User_1.default.findOne({ where: { company_uuid: auth.company_uuid, email: u.email }, raw: true });
        if (!row)
            throw scimError(500, "The person was not created");
        if (u.externalId)
            yield setExternalId(auth, row.uuid, u.externalId);
        if (u.active === false)
            yield setActive(auth, row.uuid, false);
        return M.toScimUser(yield getUser(auth, row.uuid), baseUrl);
    });
}
function setExternalId(auth, uuid, externalId) {
    return __awaiter(this, void 0, void 0, function* () {
        const row = yield User_1.default.findOne({ where: { uuid, company_uuid: auth.company_uuid }, attributes: ["settings"], raw: true });
        const settings = row && row.settings && typeof row.settings === "object" ? Object.assign({}, row.settings) : {};
        settings.scim_external_id = String(externalId);
        yield User_1.default.update({ settings }, { where: { uuid, company_uuid: auth.company_uuid }, hooks: false });
    });
}
function setActive(auth, uuid, active) {
    return __awaiter(this, void 0, void 0, function* () {
        const result = active ? yield PersonStateService_1.default.reactivate(auth, uuid) : yield PersonStateService_1.default.suspend(auth, uuid);
        if (!result.ok)
            throw scimError(result.status || 400, result.message || "State change refused");
    });
}
function applyChanges(auth, uuid, changes, baseUrl) {
    return __awaiter(this, void 0, void 0, function* () {
        const row = yield getUser(auth, uuid);
        const fields = {};
        if (changes.first_name !== undefined)
            fields.first_name = changes.first_name;
        if (changes.last_name !== undefined)
            fields.last_name = changes.last_name;
        if (changes.email !== undefined && changes.email !== String(row.email).toLowerCase()) {
            const clash = yield User_1.default.findOne({ where: { email: changes.email }, attributes: ["uuid"], paranoid: false, raw: true });
            if (clash)
                throw scimError(409, "This userName cannot be used", "uniqueness");
            fields.email = changes.email;
        }
        if (Object.keys(fields).length)
            yield User_1.default.update(fields, { where: { uuid, company_uuid: auth.company_uuid }, hooks: false });
        if (changes.externalId !== undefined)
            yield setExternalId(auth, uuid, changes.externalId);
        if (typeof changes.active === "boolean" && changes.active !== M.activeOf(row.status))
            yield setActive(auth, uuid, changes.active);
        return M.toScimUser(yield getUser(auth, uuid), baseUrl);
    });
}
function replaceUser(auth, uuid, body, baseUrl) {
    return __awaiter(this, void 0, void 0, function* () { return applyChanges(auth, uuid, M.fromScimUser(body), baseUrl); });
}
function patchUser(auth, uuid, ops, baseUrl) {
    return __awaiter(this, void 0, void 0, function* () { return applyChanges(auth, uuid, M.applyPatchOps(ops), baseUrl); });
}
function deleteUser(auth, uuid) {
    return __awaiter(this, void 0, void 0, function* () {
        yield getUser(auth, uuid);
        const req = { auth, params: { uuid }, body: {}, headers: {}, query: {} };
        const res = fakeRes();
        yield new UserController_1.default().delete(req, res);
        if (res.statusCode >= 400 || (res.body && res.body.success === false))
            throw scimError(res.statusCode >= 400 ? res.statusCode : 400, (res.body && (res.body.message || (res.body.error && res.body.error.message))) || "Could not remove the person");
    });
}
exports.sha256 = sha256;
exports.securityFor = securityFor;
exports.idleSecondsFor = idleSecondsFor;
exports.allowedDomainsFor = allowedDomainsFor;
exports.authenticateToken = authenticateToken;
exports.listUsers = listUsers;
exports.getUser = getUser;
exports.createUser = createUser;
exports.replaceUser = replaceUser;
exports.patchUser = patchUser;
exports.deleteUser = deleteUser;
exports.findFreeExtension = findFreeExtension;
exports.default = { securityFor, idleSecondsFor, allowedDomainsFor, authenticateToken, listUsers, getUser, createUser, replaceUser, patchUser, deleteUser };
