import { Response, NextFunction } from "express";

// GET /api/plan/list must stay public: the pricing, sign-up, get-started and payment pages read it with no token.
// So it is narrowed, not gated. A caller without a valid token loses the internal-only fields below.
// Each hidden field was checked against both frontends: the five rate-card ids are read only on an
// authenticated billing screen, the other seven are referenced nowhere at all.
export const PUBLIC_PLAN_HIDDEN_FIELDS: readonly string[] = [
    "inbound_ratecard_uuid",
    "outbound_ratecard_uuid",
    "sms_rate_card_uuid",
    "mms_rate_card_uuid",
    "fax_rate_card_uuid",
    "fax_countries",
    "sms_countries",
    "free_outbound_fax",
    "free_outbound_mms",
    "number_of_agents",
    "tollfree_did_count",
    "tollfree_rates",
];

// Signature only. A plan list is public, so this never refuses - it decides which shape to answer with.
// jsonwebtoken is required lazily so the field list and the stripper can be tested without it.
export const hasValidSession = (req: any, env: NodeJS.ProcessEnv = process.env): boolean => {
    const header = req?.headers?.authorization;
    if (!header) return false;
    const parts = String(header).split(" ");
    if (parts.length !== 2 || parts[0] !== "Bearer") return false;
    const secret = env.JWT_SECRET;
    if (!secret) return false;
    try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const jwt = require("jsonwebtoken");
        jwt.verify(parts[1], secret as string);
        return true;
    } catch {
        return false;
    }
};

const stripRow = (row: any): any => {
    if (!row || typeof row !== "object" || Array.isArray(row)) return row;
    const out: any = {};
    for (const key of Object.keys(row)) {
        if (!PUBLIC_PLAN_HIDDEN_FIELDS.includes(key)) out[key] = row[key];
    }
    return out;
};

// Rewrites only the plan rows, wherever they sit, and leaves every other key of the envelope alone.
export const stripPlanPayload = (body: any): any => {
    if (Array.isArray(body)) return body.map(stripRow);
    if (!body || typeof body !== "object") return body;
    const out: any = Array.isArray(body) ? [] : { ...body };
    for (const key of Object.keys(out)) {
        const value = out[key];
        if (Array.isArray(value)) out[key] = value.map(stripRow);
        else if (value && typeof value === "object") out[key] = stripPlanPayload(value);
    }
    return out;
};

// isSignedIn is injectable so a test can exercise both halves of the pair without a real token.
export const PublicPlanFields = (options: { isSignedIn?: (req: any) => boolean } = {}) => {
    const isSignedIn = options.isSignedIn || ((req: any) => hasValidSession(req));
    return (req: any, res: Response, next: NextFunction): void => {
        if (isSignedIn(req)) return next();
        const original = res.json.bind(res);
        (res as any).json = (body: any) => original(stripPlanPayload(body));
        next();
    };
};

export default PublicPlanFields;
