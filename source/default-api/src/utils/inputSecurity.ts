const HTML_MARKUP_PATTERN = /<\s*(?:\/\s*)?(?:[a-z][^>]*|!--|!doctype\b)[^>]*>/i;
const SQL_INJECTION_PATTERN = /(?:['"`]\s*;\s*(?:drop|alter|truncate|delete|update|insert|select|create)\b|;\s*(?:drop|alter|truncate|delete|update|insert|select|create)\s+\w+\s*(?:;|--|\/\*|$)|\bunion\s+select\b)/i;
const TEMPLATE_EXPRESSION_PATTERN = /(?:\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\}|<%[\s\S]*?%>)/;
const CONTACT_TEXT_FIELDS = new Set(["street", "street_address", "address", "company", "city"]);

export const hasHtmlMarkup = (value: unknown): boolean =>
    typeof value === "string" && HTML_MARKUP_PATTERN.test(value);

export const hasSqlInjectionPattern = (value: unknown): boolean =>
    typeof value === "string" && SQL_INJECTION_PATTERN.test(value);

export const hasTemplateExpression = (value: unknown): boolean =>
    typeof value === "string" && TEMPLATE_EXPRESSION_PATTERN.test(value);

export const hasUnsafeContactText = (payload: unknown): boolean => {
    if (Array.isArray(payload)) {
        return payload.some(hasUnsafeContactText);
    }

    if (!payload || typeof payload !== "object") {
        return false;
    }

    return Object.entries(payload).some(([key, value]) => {
        if (
            CONTACT_TEXT_FIELDS.has(key.toLowerCase()) &&
            (hasHtmlMarkup(value) || hasSqlInjectionPattern(value) || hasTemplateExpression(value))
        ) {
            return true;
        }

        return typeof value === "object" && hasUnsafeContactText(value);
    });
};
