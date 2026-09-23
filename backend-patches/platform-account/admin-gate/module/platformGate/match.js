"use strict";
/* Matches a request path against the registry's path patterns, so one gate can
   sit in front of every admin route without editing twenty router files. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.matchRoute = matchRoute;
const routePermissions_1 = require("./routePermissions");
function compile(rule) {
    const keys = [];
    let weight = 0;
    const segments = rule.path.split("/").filter((s) => s !== "");
    const parts = segments.map((seg) => {
        if (!seg.startsWith(":")) {
            weight += 2;
            return `/${seg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`;
        }
        const optional = seg.endsWith("?");
        keys.push(seg.slice(1, optional ? -1 : undefined));
        weight += 1;
        return optional ? "(?:/([^/]+))?" : "/([^/]+)";
    });
    const source = parts.length === 0 ? "/" : parts.join("");
    return { rule, regexp: new RegExp(`^${source}/?$`), keys, weight };
}
const COMPILED = Object.freeze(routePermissions_1.ROUTE_PERMISSIONS.map(compile).sort((a, b) => b.weight - a.weight));
/** `path` is relative to the /api/admin mount, with no query string. */
function matchRoute(method, path) {
    const wanted = method.toUpperCase();
    const clean = path.split("?")[0];
    for (const c of COMPILED) {
        if (c.rule.method !== wanted)
            continue;
        const m = c.regexp.exec(clean);
        if (!m)
            continue;
        const params = {};
        c.keys.forEach((k, i) => {
            const v = m[i + 1];
            if (v !== undefined)
                params[k] = decodeURIComponent(v);
        });
        return { rule: c.rule, params };
    }
    return null;
}
