"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.hasUnsafeContactText = exports.hasTemplateExpression = exports.hasSqlInjectionPattern = exports.hasHtmlMarkup = void 0;
const HTML_MARKUP_PATTERN = /<\s*(?:\/\s*)?(?:[a-z][^>]*|!--|!doctype\b)[^>]*>/i;
const SQL_INJECTION_PATTERN = /(?:['"`]\s*;\s*(?:drop|alter|truncate|delete|update|insert|select|create)\b|;\s*(?:drop|alter|truncate|delete|update|insert|select|create)\s+\w+\s*(?:;|--|\/\*|$)|\bunion\s+select\b)/i;
const TEMPLATE_EXPRESSION_PATTERN = /(?:\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\}|<%[\s\S]*?%>)/;
const CONTACT_TEXT_FIELDS = new Set(["street", "street_address", "address", "company", "city"]);
const hasHtmlMarkup = (value) => typeof value === "string" && HTML_MARKUP_PATTERN.test(value);
exports.hasHtmlMarkup = hasHtmlMarkup;
const hasSqlInjectionPattern = (value) => typeof value === "string" && SQL_INJECTION_PATTERN.test(value);
exports.hasSqlInjectionPattern = hasSqlInjectionPattern;
const hasTemplateExpression = (value) => typeof value === "string" && TEMPLATE_EXPRESSION_PATTERN.test(value);
exports.hasTemplateExpression = hasTemplateExpression;
const hasUnsafeContactText = (payload) => {
    if (Array.isArray(payload)) {
        return payload.some(exports.hasUnsafeContactText);
    }
    if (!payload || typeof payload !== "object") {
        return false;
    }
    return Object.entries(payload).some(([key, value]) => {
        if (CONTACT_TEXT_FIELDS.has(key.toLowerCase()) &&
            ((0, exports.hasHtmlMarkup)(value) || (0, exports.hasSqlInjectionPattern)(value) || (0, exports.hasTemplateExpression)(value))) {
            return true;
        }
        return typeof value === "object" && (0, exports.hasUnsafeContactText)(value);
    });
};
exports.hasUnsafeContactText = hasUnsafeContactText;
