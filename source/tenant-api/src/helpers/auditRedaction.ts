// Shared protection for both request logging and direct AuditLogService callers.
// Redact before serializing or clipping so nested/JSON-encoded secrets never
// become a short, readable prefix in the log. No database or request dependency.
const SECRET_KEY = /pass|secret|token|otp|pin|cvv|cvc|card|stripe|authorization|cookie|signature|credential|api[_-]?key|private[_-]?key|recovery[_-]?code/i;
const MAX_TEXT = 200;
const MAX_DEPTH = 10;
const MAX_NODES = 1000;
const clip = (value: string): string => (value.length > MAX_TEXT ? `${value.slice(0, MAX_TEXT - 1)}…` : value);

export function redactAuditValue(value: any): any {
    let nodes = 0;
    const ancestors = new WeakSet<object>();
    const visit = (input: any, depth: number): any => {
        if (++nodes > MAX_NODES || depth > MAX_DEPTH) return "[omitted]";
        if (input === null || typeof input === "boolean" || typeof input === "number") return input;
        if (typeof input === "string") {
            const trimmed = input.trim();
            if (/^[\[{]/.test(trimmed)) {
                if (trimmed.length > 64000) return "[structured value omitted]";
                try { return clip(JSON.stringify(visit(JSON.parse(trimmed), depth + 1))); }
                catch (_) { return "[unparsed structured value]"; }
            }
            return clip(input);
        }
        if (!input || typeof input !== "object") return "[unsupported]";
        if (ancestors.has(input)) return "[circular]";
        ancestors.add(input);
        let result: any;
        if (Array.isArray(input)) {
            result = input.slice(0, 40).map((item) => visit(item, depth + 1));
        } else {
            result = {};
            for (const key of Object.keys(input).slice(0, 40)) {
                if (["__proto__", "constructor", "prototype"].includes(key)) continue;
                if (input[key] === undefined) continue;
                // Retain the before/after shape used by the audit viewer.
                const v = input[key];
                result[key] = SECRET_KEY.test(key)
                    ? v && typeof v === "object" && !Array.isArray(v) && ("from" in v || "to" in v)
                        ? { from: "[hidden]", to: "[hidden]" } : "[hidden]"
                    : visit(v, depth + 1);
            }
        }
        ancestors.delete(input);
        return result;
    };
    return visit(value, 0);
}

export function redactBody(body: any): Record<string, any> {
    if (!body || typeof body !== "object" || Array.isArray(body)) return {};
    const safe = redactAuditValue(body);
    const out: Record<string, any> = {};
    for (const [key, value] of Object.entries(safe)) {
        out[key] = value && typeof value === "object" ? clip(JSON.stringify(value)) : value;
    }
    return out;
}
