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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.MEDIA_RULES = exports.DESK_PHONE_RULES = exports.SITE_RULES = exports.NUMBER_RELEASE_RULES = exports.NUMBER_RULES = exports.ROLE_RULES = exports.PEOPLE_RULES = exports.AuditTrail = exports.entityOf = exports.findRule = exports.redactBody = void 0;
const AuditLogService_1 = __importDefault(require("../services/AuditLogService"));
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));
/*MCM_AUDIT_OUTCOME_V1*/
const auditOutcome_1 = require("../helpers/auditOutcome");
const SECRET_KEY = /pass|secret|token|otp|pin\b|cvv|card|stripe|authorization|cookie|signature/i;
const MAX_VALUE = 200;
const MAX_FIELDS = 40;
/* The request body as it will be kept: top-level fields only, secrets gone,
   long values clipped, objects and arrays as compact JSON. */
const redactBody = (body) => {
    if (!body || typeof body !== "object" || Array.isArray(body))
        return {};
    const out = {};
    let count = 0;
    for (const [key, value] of Object.entries(body)) {
        if (count >= MAX_FIELDS)
            break;
        if (SECRET_KEY.test(key)) {
            out[key] = "[hidden]";
            count += 1;
            continue;
        }
        if (value === undefined)
            continue;
        if (value === null || typeof value === "boolean" || typeof value === "number") {
            out[key] = value;
        }
        else if (typeof value === "string") {
            out[key] = value.length > MAX_VALUE ? `${value.slice(0, MAX_VALUE - 1)}…` : value;
        }
        else {
            let text = "";
            try {
                text = JSON.stringify(value);
            }
            catch (_a) {
                text = String(value);
            }
            out[key] = text.length > MAX_VALUE ? `${text.slice(0, MAX_VALUE - 1)}…` : text;
        }
        count += 1;
    }
    return out;
};
exports.redactBody = redactBody;
const methodMatches = (rule, method) => {
    const wanted = Array.isArray(rule.method) ? rule.method : [rule.method];
    return wanted.map((m) => m.toUpperCase()).includes(method.toUpperCase());
};
const pathMatches = (rule, routePath) => typeof rule.path === "string" ? rule.path === routePath : rule.path.test(routePath);
const findRule = (rules, method, routePath) => rules.find((rule) => methodMatches(rule, method) && pathMatches(rule, routePath)) || null;
exports.findRule = findRule;
const entityOf = (rule, req) => {
    var _a, _b, _c;
    if (typeof rule.entity === "function") {
        const v = rule.entity(req);
        return v ? String(v) : null;
    }
    const key = rule.entity || "uuid";
    const fromParams = (_a = req.params) === null || _a === void 0 ? void 0 : _a[key];
    const fromBody = (_b = req.body) === null || _b === void 0 ? void 0 : _b[key];
    const v = (_c = fromParams !== null && fromParams !== void 0 ? fromParams : fromBody) !== null && _c !== void 0 ? _c : null;
    return v ? String(v) : null;
};
exports.entityOf = entityOf;
/** Mount on a router: `userRoute.use(AuditTrail(PEOPLE_RULES))`. Mount it
 *  BEFORE the routes so the finish listener is attached for every request;
 *  it decides what to record only when the response is done. */
const AuditTrail = (rules) => (req, res, next) => {
    if (!["POST", "PUT", "PATCH", "DELETE", "GET"].includes(req.method))
        return next();
    res.on("finish", () => {
        var _a, _b;
        try {
            /*MCM_AUDIT_OUTCOME_V1: the status is judged further down, after the
               rule is found, because a rule may opt in to recording ordinary
               rejections. What used to be here was
               `if (res.statusCode < 200 || res.statusCode >= 300) return;`,
               which kept successes and nothing else - so a 302, which is how
               this product hands over a call recording, was never recorded
               once. See helpers/auditOutcome.ts. */
            const auth = req.auth;
            /* An unauthenticated 401 still leaves nothing to record HERE:
               company_audit_logs.company_uuid is NOT NULL and there is no
               authenticated company on the request. Taking the company from the
               URL instead would let anyone who knows a company uuid write rows
               into that company's audit log. A refused sign-in belongs in
               company_security_audit_logs, which is the sign-in-decision log.
               A 403 IS recorded: the caller is authenticated, so the company is
               known. */
            if (!auth || !auth.company_uuid)
                return;
            const routePath = String(((_a = req.route) === null || _a === void 0 ? void 0 : _a.path) || "");
            if (!routePath)
                return;
            const rule = (0, exports.findRule)(rules, req.method, routePath);
            if (!rule)
                return;
            if (rule.when && !rule.when(req))
                return;
            /*MCM_AUDIT_OUTCOME_V1*/
            const decision = (0, auditOutcome_1.auditDecision)(res.statusCode, {
                recordRejections: rule.record_rejections === true,
            });
            if (!decision.record)
                return;
            const entityUuid = (0, exports.entityOf)(rule, req);
            const summary = typeof rule.summary === "function"
                ? rule.summary(req)
                : rule.summary || `${req.method} ${req.baseUrl || ""}${routePath}`;
            const body = req.method === "GET" ? {} : (0, exports.redactBody)(req.body);
            const changes = {};
            for (const [key, value] of Object.entries(body))
                changes[key] = { from: null, to: value };
            void (() => __awaiter(void 0, void 0, void 0, function* () {
                var _a, _b, _c;
                let clientIp = null;
                try {
                    clientIp = yield CommonHelper_1.default.getClientIp(req);
                }
                catch (_d) {
                    clientIp = null;
                }
                yield AuditLogService_1.default.record({
                    company_uuid: auth.company_uuid,
                    actor_uuid: (_a = auth.uuid) !== null && _a !== void 0 ? _a : null,
                    actor_role: (_b = auth.role) !== null && _b !== void 0 ? _b : null,
                    acting_for_uuid: null,
                    client_ip: clientIp,
                }, {
                    action: rule.action,
                    entity_type: (_c = rule.entity_type) !== null && _c !== void 0 ? _c : null,
                    entity_uuid: entityUuid,
                    summary: String(summary).slice(0, 255),
                    changes: Object.keys(changes).length ? changes : null,
                    /*MCM_AUDIT_OUTCOME_V1*/
                    outcome: decision.outcome,
                    status_code: res.statusCode,
                });
            }))();
        }
        catch (error) {
            console.error(`[AUDIT] trail listener failed: ${(_b = error === null || error === void 0 ? void 0 : error.message) !== null && _b !== void 0 ? _b : error}`);
        }
    });
    next();
};
exports.AuditTrail = AuditTrail;
/* ---- the rules, per router. Kept here so the whole surface is one list. */
const P = (s) => new RegExp(`^${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
exports.PEOPLE_RULES = [
    { method: "POST", path: P("/add-member"), action: "people.add", entity_type: "person", entity: (r) => { var _a; return (_a = r.body) === null || _a === void 0 ? void 0 : _a.email; }, summary: (r) => { var _a; return `Added ${((_a = r.body) === null || _a === void 0 ? void 0 : _a.email) || "a person"}`; } },
    { method: "POST", path: P("/update/:uuid?"), action: "people.update", entity_type: "person", entity: (r) => { var _a, _b; return ((_a = r.params) === null || _a === void 0 ? void 0 : _a.uuid) || ((_b = r.auth) === null || _b === void 0 ? void 0 : _b.uuid); }, summary: "Edited a person" },
    { method: "DELETE", path: P("/delete/:uuid"), action: "people.remove", entity_type: "person", summary: "Removed a person (restorable 72 h)" },
    { method: "POST", path: P("/restore/:uuid"), action: "people.restore", entity_type: "person", summary: "Restored a person" },
    { method: "POST", path: P("/assign-role-bulk-users"), action: "people.role.bulk", entity_type: "person", entity: (r) => { var _a; return (_a = r.body) === null || _a === void 0 ? void 0 : _a.role_uuid; }, summary: (r) => { var _a; return `Changed the role of ${Array.isArray((_a = r.body) === null || _a === void 0 ? void 0 : _a.users) ? r.body.users.length : "some"} people`; } },
    { method: "POST", path: P("/sign-out/:uuid"), action: "people.sign-out", entity_type: "person", summary: "Signed a person out everywhere" },
    { method: "POST", path: P("/update-caller-id"), action: "people.caller-id", entity_type: "person", summary: "Changed a caller ID" },
    { method: "POST", path: P("/revoke-license"), action: "people.license.revoke", entity_type: "license", summary: "Revoked a licence" },
    { method: "POST", path: P("/buy-license"), action: "people.license.buy", entity_type: "license", summary: "Bought licences" },
];
exports.ROLE_RULES = [
    { method: "POST", path: P("/upsert/:uuid?"), action: "roles.upsert", entity_type: "role", summary: (r) => { var _a; return `Saved role ${((_a = r.body) === null || _a === void 0 ? void 0 : _a.name) || ""}`.trim(); } },
    { method: "DELETE", path: P("/delete/:uuid"), action: "roles.delete", entity_type: "role", summary: "Deleted a role" },
    { method: "POST", path: P("/custom/upsert"), action: "roles.custom.upsert", entity_type: "role", summary: (r) => { var _a; return `Saved custom role ${((_a = r.body) === null || _a === void 0 ? void 0 : _a.name) || ""}`.trim(); } },
    { method: "DELETE", path: P("/custom/remove/:uuid"), action: "roles.custom.delete", entity_type: "role", summary: "Deleted a custom role" },
];
exports.NUMBER_RULES = [
    { method: "POST", path: P("/create-order"), action: "numbers.buy", entity_type: "number", summary: "Bought numbers" },
    { method: "POST", path: P("/buy-virtual-did"), action: "numbers.buy", entity_type: "number", summary: "Bought a number" },
    { method: "POST", path: P("/buy-trial"), action: "numbers.buy.trial", entity_type: "number", summary: "Took a trial number" },
    { method: "POST", path: P("/complete-did-process"), action: "numbers.buy.complete", entity_type: "number", summary: "Completed a number purchase" },
    { method: "DELETE", path: P("/delete-did/:did_number"), action: "numbers.delete", entity_type: "number", entity: "did_number", summary: "Deleted a number" },
    { method: "POST", path: P("/assign-number"), action: "numbers.assign", entity_type: "number", summary: "Assigned a number" },
    { method: "POST", path: P("/assign-did/:uuid"), action: "numbers.assign", entity_type: "number", summary: "Assigned a number to a person" },
    { method: "POST", path: P("/remove-assign-did"), action: "numbers.unassign", entity_type: "number", summary: "Took a number off a person" },
    { method: "POST", path: P("/remove-forward-call-actions"), action: "numbers.forwarding.remove", entity_type: "number", summary: "Removed a number's forwarding" },
    { method: "POST", path: P("/set-default-did"), action: "numbers.default", entity_type: "number", summary: "Set a default number" },
    { method: "POST", path: P("/assign-to-ivr"), action: "numbers.assign.menu", entity_type: "number", summary: "Pointed a number at a menu" },
    { method: "POST", path: P("/call-forwarding"), action: "numbers.forwarding", entity_type: "number", summary: "Changed a number's forwarding" },
    { method: "GET", path: P("/release-forwarding/:did_number"), action: "numbers.forwarding.release", entity_type: "number", entity: "did_number", summary: "Released a number's forwarding" },
    { method: "POST", path: P("/undo-release/:uuid"), action: "numbers.release.undo", entity_type: "number", summary: "Brought a released number back" },
    { method: "PATCH", path: P("/:uuid"), action: "numbers.label", entity_type: "number", summary: (r) => { var _a; return `Labelled a number "${((_a = r.body) === null || _a === void 0 ? void 0 : _a.did_name) || ""}"`; } },
];
exports.NUMBER_RELEASE_RULES = [
    { method: "GET", path: P("/release/:uuid"), action: "numbers.release", entity_type: "number", summary: "Released a number to the pool" },
];
exports.SITE_RULES = [
    { method: "POST", path: P("/upsert/:uuid?"), action: "sites.upsert", entity_type: "site", summary: (r) => { var _a; return `Saved location ${((_a = r.body) === null || _a === void 0 ? void 0 : _a.name) || ""}`.trim(); } },
    { method: "DELETE", path: P("/delete/:uuid"), action: "sites.delete", entity_type: "site", summary: "Deleted a location" },
];
exports.DESK_PHONE_RULES = [
    { method: "POST", path: P("/add"), action: "desk-phones.add", entity_type: "desk_phone", entity: "mac_address", summary: "Added a desk phone" },
    { method: "POST", path: P("/mine/add"), action: "desk-phones.add.self", entity_type: "desk_phone", entity: "mac_address", summary: "Added their own desk phone" },
    { method: "POST", path: P("/bulk-add"), action: "desk-phones.add.bulk", entity_type: "desk_phone", summary: "Added desk phones from a file" },
    { method: "POST", path: P("/update"), action: "desk-phones.update", entity_type: "desk_phone", summary: "Edited a desk phone" },
    { method: "POST", path: P("/rotate-secret"), action: "desk-phones.rotate-secret", entity_type: "desk_phone", summary: "Rotated a desk phone's secret" },
    { method: "POST", path: P("/remove"), action: "desk-phones.remove", entity_type: "desk_phone", summary: "Removed a desk phone" },
];
/* Recording access: a read, but one that must be recorded (audit row 9.10,
   "recording access"). Only the recording kind is logged; greetings and
   hold music are not sensitive. */
exports.MEDIA_RULES = [
    {
        method: "GET",
        path: P("/:uuid/:type/:file_name"),
        when: (r) => { var _a, _b; return String((_b = (_a = r.params) === null || _a === void 0 ? void 0 : _a.type) !== null && _b !== void 0 ? _b : "").trim().toLowerCase() === "recording"; },
        action: "recordings.play",
        entity_type: "recording",
        entity: (r) => { var _a; return (_a = r.params) === null || _a === void 0 ? void 0 : _a.file_name; },
        summary: (r) => { var _a; return `Opened recording ${((_a = r.params) === null || _a === void 0 ? void 0 : _a.file_name) || ""}`.trim(); },
    },
];
