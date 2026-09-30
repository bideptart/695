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
// @ts-nocheck — mirror of dist/routers/scimRoute.js (People module stage 2, 11 Sep 2026); the dist copy is the proven one.
/* SCIM 2.0 endpoints (People module stage 2, 11 Sep 2026). Mounted at
   /scim/v2 and /api/scim/v2. ServiceProviderConfig, ResourceTypes and Schemas
   are public (the standard says so); everything else needs the company's
   bearer token from Admin › People › Authentication. */
const express_1 = require("express");
const S = require("../services/ScimService");
const M = require("../services/scimMapping");
const scimRoute = (0, express_1.Router)();
scimRoute.use(require("express").json({ type: ["application/json", "application/scim+json"], limit: "1mb" }));
const base = (req) => `${req.protocol}://${req.get("host")}${req.baseUrl}`;
const scimJson = (res, status, body) => res.status(status).type("application/scim+json").json(body);
const fail = (res, status, detail, scimType) => scimJson(res, status, M.errorBody(status, detail, scimType));
const wrap = (fn) => (req, res) => __awaiter(void 0, void 0, void 0, function* () { try {
    yield fn(req, res);
}
catch (e) {
    const status = e && e.scimStatus ? e.scimStatus : 500;
    if (status >= 500)
        console.error("scim:", e && e.stack ? e.stack : e);
    return fail(res, status, (e && e.message) || "Server error", e && e.scimType);
} });
scimRoute.get("/ServiceProviderConfig", (req, res) => scimJson(res, 200, {
    schemas: ["urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig"],
    documentationUri: "https://help.mycountrymobile.com/provisioning",
    patch: { supported: true }, bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 }, filter: { supported: true, maxResults: 200 },
    changePassword: { supported: false }, sort: { supported: false }, etag: { supported: false },
    authenticationSchemes: [{ type: "oauthbearertoken", name: "Bearer token", description: "The company's provisioning token from Admin › People › Authentication", primary: true }],
    meta: { resourceType: "ServiceProviderConfig", location: `${base(req)}/ServiceProviderConfig` },
}));
scimRoute.get("/ResourceTypes", (req, res) => scimJson(res, 200, { schemas: [M.SCIM_LIST_SCHEMA], totalResults: 1, Resources: [{ schemas: ["urn:ietf:params:scim:schemas:core:2.0:ResourceType"], id: "User", name: "User", endpoint: "/Users", schema: M.SCIM_USER_SCHEMA, meta: { resourceType: "ResourceType", location: `${base(req)}/ResourceTypes/User` } }] }));
scimRoute.get("/Schemas", (req, res) => scimJson(res, 200, { schemas: [M.SCIM_LIST_SCHEMA], totalResults: 1, Resources: [{ id: M.SCIM_USER_SCHEMA, name: "User", description: "A person in the company", attributes: [
                { name: "userName", type: "string", required: true, uniqueness: "server", description: "The e-mail address" },
                { name: "name", type: "complex", subAttributes: [{ name: "givenName", type: "string" }, { name: "familyName", type: "string" }] },
                { name: "emails", type: "complex", multiValued: true }, { name: "active", type: "boolean" }, { name: "externalId", type: "string" }, { name: "roles", type: "complex", multiValued: true }
            ] }] }));
scimRoute.use((req, res, next) => __awaiter(void 0, void 0, void 0, function* () {
    const m = /^Bearer\s+(.+)$/i.exec(req.get("authorization") || "");
    const auth = m ? yield S.authenticateToken(m[1]) : null;
    if (!auth)
        return fail(res, 401, "Invalid or missing bearer token");
    req.auth = auth;
    next();
}));
scimRoute.get("/Users", wrap((req, res) => __awaiter(void 0, void 0, void 0, function* () { return scimJson(res, 200, yield S.listUsers(req.auth, { filter: req.query.filter, startIndex: req.query.startIndex, count: req.query.count, baseUrl: base(req) })); })));
scimRoute.post("/Users", wrap((req, res) => __awaiter(void 0, void 0, void 0, function* () { return scimJson(res, 201, yield S.createUser(req.auth, req.body, base(req))); })));
scimRoute.get("/Users/:id", wrap((req, res) => __awaiter(void 0, void 0, void 0, function* () { return scimJson(res, 200, M.toScimUser(yield S.getUser(req.auth, req.params.id), base(req))); })));
scimRoute.put("/Users/:id", wrap((req, res) => __awaiter(void 0, void 0, void 0, function* () { return scimJson(res, 200, yield S.replaceUser(req.auth, req.params.id, req.body, base(req))); })));
scimRoute.patch("/Users/:id", wrap((req, res) => __awaiter(void 0, void 0, void 0, function* () { return scimJson(res, 200, yield S.patchUser(req.auth, req.params.id, req.body && req.body.Operations, base(req))); })));
scimRoute.delete("/Users/:id", wrap((req, res) => __awaiter(void 0, void 0, void 0, function* () { yield S.deleteUser(req.auth, req.params.id); res.status(204).end(); })));
scimRoute.all("*", (req, res) => fail(res, 404, "Not found"));
exports.default = scimRoute;
// makes this a module for importers; the CommonJS body above is unchanged
exports.default = scimRoute;
