/* A generic write hook for the configuration-change log.
 *
 * AuditLogService.record exists, and one feature (retention policies) calls
 * it by hand with a proper before/after diff. Everything else an administrator
 * does - editing a person, changing a role, assigning a number, adding a desk
 * phone, playing a recording - was written nowhere. This middleware closes
 * that gap without touching every handler: mounted once per router, it waits
 * for the response to finish and, for a successful state-changing request
 * that matches one of the router's rules, records who did what to which
 * entity, with the request body as the "after" (secrets removed, values
 * clipped). It cannot know the "before" - a hand-written call still beats it
 * where the exact field diff matters - and the log row says so by leaving
 * `from` null, which the screen shows as "not recorded".
 *
 * Nothing here can fail the request: the listener runs after the response is
 * on the wire, and AuditLogService.record never throws.
 *
 * Section 1 work order, item 9 (audit row 9.10). 14 Sep 2026.
 */
import { NextFunction, Response } from "express";
import { IRequest } from "@/interfaces/IRequest";
import AuditLogService from "@/services/AuditLogService";
import CommonHelper from "@/helpers/CommonHelper";
/*MCM_AUDIT_OUTCOME_V1*/
import { auditDecision } from "@/helpers/auditOutcome";

export interface AuditRule {
    /** HTTP method(s) the rule applies to. */
    method: string | string[];
    /** Matched against the Express route path (e.g. "/update/:uuid?"), not the URL. */
    path: RegExp | string;
    /** Dotted action key, e.g. "people.update". */
    action: string;
    /** What kind of thing was changed. */
    entity_type?: string;
    /** Where the entity id is: a param name, a body field, or a function. */
    entity?: string | ((req: IRequest) => string | null | undefined);
    /** One line for the list; may read the request. */
    summary?: string | ((req: IRequest) => string);
    /** Extra condition, judged when the response is done (params are parsed by then). */
    when?: (req: IRequest) => boolean;
    /*MCM_AUDIT_OUTCOME_V1*/
    /** Record ordinary 4xx refusals (a validation rejection, a not-found) as
     *  well. Off by default: on most routes that is noise, on a few it is
     *  evidence. 401 and 403 are always recorded and do not need this. */
    record_rejections?: boolean;
}

const SECRET_KEY = /pass|secret|token|otp|pin\b|cvv|card|stripe|authorization|cookie|signature/i;
const MAX_VALUE = 200;
const MAX_FIELDS = 40;

/* The request body as it will be kept: top-level fields only, secrets gone,
   long values clipped, objects and arrays as compact JSON. */
export const redactBody = (body: unknown): Record<string, unknown> => {
    if (!body || typeof body !== "object" || Array.isArray(body)) return {};
    const out: Record<string, unknown> = {};
    let count = 0;
    for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
        if (count >= MAX_FIELDS) break;
        if (SECRET_KEY.test(key)) {
            out[key] = "[hidden]";
            count += 1;
            continue;
        }
        if (value === undefined) continue;
        if (value === null || typeof value === "boolean" || typeof value === "number") {
            out[key] = value;
        } else if (typeof value === "string") {
            out[key] = value.length > MAX_VALUE ? `${value.slice(0, MAX_VALUE - 1)}…` : value;
        } else {
            let text = "";
            try {
                text = JSON.stringify(value);
            } catch {
                text = String(value);
            }
            out[key] = text.length > MAX_VALUE ? `${text.slice(0, MAX_VALUE - 1)}…` : text;
        }
        count += 1;
    }
    return out;
};

/*MCM_AUDIT_REASON_REDACT_V1: a validator's message can carry the value it
  rejected. Joi's pattern rule answers, verbatim:

      "password" with value "hunter2-secret" fails to match the required
      pattern: /^[A-Z]{12}$/

  and src/middlewares/validator.ts returns error.details[0].message straight
  through. No audited route has such a rule today -- a search for
  (password|pin|otp|cvv|card|secret)...\.(pattern|regex)\( over src/validators/
  finds nothing, against a control of four files that do contain pattern rules
  -- but `changes` is redacted and `summary` was not, and the hazard is one
  line of future code away. Three rules, in order:

    1. any `with value "..."` fragment loses its value, always. The rule that
       failed is the evidence; the value never is.
    2. a message naming a secret-ish field is reduced to the field and the
       fact that it was refused, and nothing else.
    3. a message that contains any value submitted under a secret-ish key is
       dropped entirely. That is the backstop for a message shaped in a way
       rules 1 and 2 do not recognise.

  N7 (21 Sep 2026 re-audit): rule 3 walked only the TOP level of the body, so
  `{ user: { pin: "4821" } }` with the message "Code 4821 is not valid for this
  account" - which neither quotes the field nor says "with value" - came
  through verbatim. It now walks nested objects and arrays, depth- and
  node-bounded so a large body cannot turn one audit row into a long scan. */
const WITH_VALUE = /\bwith value\s+(?:"[^"]*"|'[^']*'|“[^”]*”|\S+)/gi;

const MAX_BODY_DEPTH = 6;
const MAX_BODY_NODES = 500;

/* Every value submitted under a secret-ish key, at any depth. A key that is
   itself secret-ish hides everything beneath it, not only its own scalars. */
export const submittedSecrets = (body: unknown): string[] => {
    const found: string[] = [];
    let budget = MAX_BODY_NODES;
    const walk = (value: unknown, depth: number, underSecret: boolean): void => {
        if (budget <= 0 || depth > MAX_BODY_DEPTH || value === undefined || value === null) return;
        budget -= 1;
        if (typeof value !== "object") {
            if (underSecret) found.push(String(value));
            return;
        }
        if (Array.isArray(value)) {
            for (const item of value) walk(item, depth + 1, underSecret);
            return;
        }
        for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
            walk(inner, depth + 1, underSecret || SECRET_KEY.test(key));
        }
    };
    walk(body, 0, false);
    return found;
};

const redactReason = (message: string, body: unknown): string => {
    if (!message) return "";
    let out = message.replace(WITH_VALUE, "with value [hidden]");

    const named = out.match(/"([^"]{1,64})"|'([^']{1,64})'/g) || [];
    for (const quoted of named) {
        const field = quoted.slice(1, -1);
        if (SECRET_KEY.test(field)) {
            return `"${field}" was refused. The reason is not recorded, because it names a protected field.`;
        }
    }

    for (const submitted of submittedSecrets(body)) {
        if (submitted.length >= 3 && out.includes(submitted)) {
            return "Refused. The reason is not recorded, because it repeated a protected value.";
        }
    }
    return out;
};

const methodMatches = (rule: AuditRule, method: string): boolean => {
    const wanted = Array.isArray(rule.method) ? rule.method : [rule.method];
    return wanted.map((m) => m.toUpperCase()).includes(method.toUpperCase());
};

const pathMatches = (rule: AuditRule, routePath: string): boolean =>
    typeof rule.path === "string" ? rule.path === routePath : rule.path.test(routePath);

export const findRule = (rules: AuditRule[], method: string, routePath: string): AuditRule | null =>
    rules.find((rule) => methodMatches(rule, method) && pathMatches(rule, routePath)) || null;

export const entityOf = (rule: AuditRule, req: IRequest): string | null => {
    if (typeof rule.entity === "function") {
        const v = rule.entity(req);
        return v ? String(v) : null;
    }
    const key = rule.entity || "uuid";
    const fromParams = (req.params as any)?.[key];
    const fromBody = (req.body as any)?.[key];
    const v = fromParams ?? fromBody ?? null;
    return v ? String(v) : null;
};

/** Mount on a router: `userRoute.use(AuditTrail(PEOPLE_RULES))`. Mount it
 *  BEFORE the routes so the finish listener is attached for every request;
 *  it decides what to record only when the response is done. */
export const AuditTrail = (rules: AuditRule[]) => (req: IRequest, res: Response, next: NextFunction): void => {
    if (!["POST", "PUT", "PATCH", "DELETE", "GET"].includes(req.method)) return next();
    /*MCM_AUDIT_REASON_V1: the reason the guard gave, kept for the log.
      "Refused" without a reason tells an administrator that something was
      stopped and nothing about why, which is half an audit trail. Only the
      server's own message is read - `{ message }` or `{ error: { message } }`,
      which is what sendError and the guards answer with - never the request
      body, and only on a 4xx or 5xx. Clipped, because summary is VARCHAR(255). */
    let refusalReason: string | null = null;
    const captureReason = (body: unknown): void => {
        if (refusalReason !== null || res.statusCode < 400) return;
        if (!body || typeof body !== "object") return;
        const found = (body as any).message ?? (body as any).error?.message;
        const text = redactReason(String(found ?? "").trim(), req.body);
        if (text) refusalReason = text.length > 160 ? `${text.slice(0, 159)}…` : text;
    };
    /* Guarded, because a test double for a response is not Express's. */
    if (typeof res.json === "function") {
        const originalJson = res.json.bind(res);
        res.json = ((body: any) => { captureReason(body); return originalJson(body); }) as typeof res.json;
    }
    if (typeof res.send === "function") {
        const originalSend = res.send.bind(res);
        res.send = ((body: any) => { captureReason(body); return originalSend(body); }) as typeof res.send;
    }
    res.on("finish", () => {
        try {
            /*MCM_AUDIT_OUTCOME_V1: the status is judged further down, after the
               rule is found, because a rule may opt in to recording ordinary
               rejections. What used to be here was
               `if (res.statusCode < 200 || res.statusCode >= 300) return;`,
               which kept successes and nothing else - so a 302, which is how
               this product hands over a call recording, was never recorded
               once. See helpers/auditOutcome.ts. */
            const auth: any = req.auth;
            /* An unauthenticated 401 still leaves nothing to record HERE:
               company_audit_logs.company_uuid is NOT NULL and there is no
               authenticated company on the request. Taking the company from the
               URL instead would let anyone who knows a company uuid write rows
               into that company's audit log. A refused sign-in belongs in
               company_security_audit_logs, which is the sign-in-decision log.
               A 403 IS recorded: the caller is authenticated, so the company is
               known. */
            if (!auth || !auth.company_uuid) return;
            const routePath = String((req as any).route?.path || "");
            if (!routePath) return;
            const rule = findRule(rules, req.method, routePath);
            if (!rule) return;
            if (rule.when && !rule.when(req)) return;
            /*MCM_AUDIT_OUTCOME_V1*/
            const decision = auditDecision(res.statusCode, {
                recordRejections: rule.record_rejections === true,
            });
            if (!decision.record) return;
            const entityUuid = entityOf(rule, req);
            const attempted =
                typeof rule.summary === "function"
                    ? rule.summary(req)
                    : rule.summary || `${req.method} ${(req as any).baseUrl || ""}${routePath}`;
            /*MCM_AUDIT_REASON_V1: what was attempted, and why it was refused.
              The attempted action is kept in full and the reason follows it, so
              a refused row reads as one sentence. */
            const summary =
                decision.outcome === "succeeded" || !refusalReason
                    ? attempted
                    : `${attempted} — refused: ${refusalReason}`;
            const body = req.method === "GET" ? {} : redactBody(req.body);
            const changes: Record<string, { from: unknown; to: unknown }> = {};
            for (const [key, value] of Object.entries(body)) changes[key] = { from: null, to: value };
            void (async () => {
                let clientIp: string | null = null;
                try {
                    clientIp = await CommonHelper.getClientIp(req);
                } catch {
                    clientIp = null;
                }
                await AuditLogService.record(
                    {
                        company_uuid: auth.company_uuid,
                        actor_uuid: auth.uuid ?? null,
                        actor_role: auth.role ?? null,
                        acting_for_uuid: null,
                        client_ip: clientIp,
                    },
                    {
                        action: rule.action,
                        entity_type: rule.entity_type ?? null,
                        entity_uuid: entityUuid,
                        summary: String(summary).slice(0, 255),
                        changes: Object.keys(changes).length ? changes : null,
                        /*MCM_AUDIT_OUTCOME_V1*/
                        outcome: decision.outcome,
                        status_code: res.statusCode,
                    },
                );
            })();
        } catch (error: any) {
            console.error(`[AUDIT] trail listener failed: ${error?.message ?? error}`);
        }
    });
    next();
};

/* ---- the rules, per router. Kept here so the whole surface is one list. */

const P = (s: string) => new RegExp(`^${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);

/*MCM_AUDIT_REJECTIONS_V1: record ordinary 4xx on these rules too.
 *
 * 401 and 403 were already always recorded. 422 was not, and 422 is what the
 * guards this platform actually refuses with answer: decideRoleChange,
 * decidePersonDelete, the admin-scope check, the plan ceiling and the reserved
 * role names all return 422 through sendError. A trail that misses them misses
 * most of the refusals an administrator ever sees.
 *
 * It is switched on for the routes where an administrator CHANGES a
 * configuration and off for the ones where an ordinary 4xx is noise - buying
 * numbers and licences (a payment flow rejects a lot and none of it is an
 * access decision) and opening a recording (a 404 on a file name is not a
 * refusal; its 401 and 403 are recorded without this). */
const NOISY_ACTIONS = ["numbers.buy", "numbers.buy.trial", "numbers.buy.complete", "people.license.buy"];

const recordingRejections = (rules: AuditRule[]): AuditRule[] =>
    rules.map((rule) => (NOISY_ACTIONS.includes(rule.action) ? rule : { ...rule, record_rejections: true }));

const PEOPLE_RULES_RAW: AuditRule[] = [
    { method: "POST", path: P("/add-member"), action: "people.add", entity_type: "person", entity: (r) => (r.body as any)?.email, summary: (r) => `Added ${(r.body as any)?.email || "a person"}` },
    { method: "POST", path: P("/update/:uuid?"), action: "people.update", entity_type: "person", entity: (r) => (r.params as any)?.uuid || (r.auth as any)?.uuid, summary: "Edited a person" },
    { method: "DELETE", path: P("/delete/:uuid"), action: "people.remove", entity_type: "person", summary: "Removed a person (restorable 72 h)" },
    { method: "POST", path: P("/restore/:uuid"), action: "people.restore", entity_type: "person", summary: "Restored a person" },
    { method: "POST", path: P("/assign-role-bulk-users"), action: "people.role.bulk", entity_type: "person", entity: (r) => (r.body as any)?.role_uuid, summary: (r) => `Changed the role of ${Array.isArray((r.body as any)?.users) ? (r.body as any).users.length : "some"} people` },
    { method: "POST", path: P("/sign-out/:uuid"), action: "people.sign-out", entity_type: "person", summary: "Signed a person out everywhere" },
    { method: "POST", path: P("/update-caller-id"), action: "people.caller-id", entity_type: "person", summary: "Changed a caller ID" },
    { method: "POST", path: P("/revoke-license"), action: "people.license.revoke", entity_type: "license", summary: "Revoked a licence" },
    { method: "POST", path: P("/buy-license"), action: "people.license.buy", entity_type: "license", summary: "Bought licences" },
];

export const PEOPLE_RULES: AuditRule[] = recordingRejections(PEOPLE_RULES_RAW);

const ROLE_RULES_RAW: AuditRule[] = [
    { method: "POST", path: P("/upsert/:uuid?"), action: "roles.upsert", entity_type: "role", summary: (r) => `Saved role ${(r.body as any)?.name || ""}`.trim() },
    { method: "DELETE", path: P("/delete/:uuid"), action: "roles.delete", entity_type: "role", summary: "Deleted a role" },
    { method: "POST", path: P("/custom/upsert"), action: "roles.custom.upsert", entity_type: "role", summary: (r) => `Saved custom role ${(r.body as any)?.name || ""}`.trim() },
    { method: "DELETE", path: P("/custom/remove/:uuid"), action: "roles.custom.delete", entity_type: "role", summary: "Deleted a custom role" },
];

export const ROLE_RULES: AuditRule[] = recordingRejections(ROLE_RULES_RAW);

const NUMBER_RULES_RAW: AuditRule[] = [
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
    { method: "PATCH", path: P("/:uuid"), action: "numbers.label", entity_type: "number", summary: (r) => `Labelled a number "${(r.body as any)?.did_name || ""}"` },
];

export const NUMBER_RULES: AuditRule[] = recordingRejections(NUMBER_RULES_RAW);

const NUMBER_RELEASE_RULES_RAW: AuditRule[] = [
    { method: "GET", path: P("/release/:uuid"), action: "numbers.release", entity_type: "number", summary: "Released a number to the pool" },
];

export const NUMBER_RELEASE_RULES: AuditRule[] = recordingRejections(NUMBER_RELEASE_RULES_RAW);

const SITE_RULES_RAW: AuditRule[] = [
    { method: "POST", path: P("/upsert/:uuid?"), action: "sites.upsert", entity_type: "site", summary: (r) => `Saved location ${(r.body as any)?.name || ""}`.trim() },
    { method: "DELETE", path: P("/delete/:uuid"), action: "sites.delete", entity_type: "site", summary: "Deleted a location" },
];

export const SITE_RULES: AuditRule[] = recordingRejections(SITE_RULES_RAW);

const DESK_PHONE_RULES_RAW: AuditRule[] = [
    { method: "POST", path: P("/add"), action: "desk-phones.add", entity_type: "desk_phone", entity: "mac_address", summary: "Added a desk phone" },
    { method: "POST", path: P("/mine/add"), action: "desk-phones.add.self", entity_type: "desk_phone", entity: "mac_address", summary: "Added their own desk phone" },
    { method: "POST", path: P("/bulk-add"), action: "desk-phones.add.bulk", entity_type: "desk_phone", summary: "Added desk phones from a file" },
    { method: "POST", path: P("/update"), action: "desk-phones.update", entity_type: "desk_phone", summary: "Edited a desk phone" },
    { method: "POST", path: P("/rotate-secret"), action: "desk-phones.rotate-secret", entity_type: "desk_phone", summary: "Rotated a desk phone's secret" },
    { method: "POST", path: P("/remove"), action: "desk-phones.remove", entity_type: "desk_phone", summary: "Removed a desk phone" },
];

export const DESK_PHONE_RULES: AuditRule[] = recordingRejections(DESK_PHONE_RULES_RAW);

/* Recording access: a read, but one that must be recorded (audit row 9.10,
   "recording access"). Only the recording kind is logged; greetings and
   hold music are not sensitive. */
export const MEDIA_RULES: AuditRule[] = [
    {
        method: "GET",
        path: P("/:uuid/:type/:file_name"),
        when: (r) => String((r.params as any)?.type ?? "").trim().toLowerCase() === "recording",
        action: "recordings.play",
        entity_type: "recording",
        entity: (r) => (r.params as any)?.file_name,
        summary: (r) => `Opened recording ${(r.params as any)?.file_name || ""}`.trim(),
    },
];
