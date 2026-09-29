"use strict";
/* Walks the mounted admin router and refuses to boot unless the registry and
   the router describe exactly the same set of routes. Pack section 3.1:
   a route with no declared permission key stops the service starting. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.PlatformGateBootError = void 0;
exports.listMountedRoutes = listMountedRoutes;
exports.canonicalPath = canonicalPath;
exports.checkRouter = checkRouter;
exports.assertRouterMatchesRegistry = assertRouterMatchesRegistry;
const routePermissions_1 = require("./routePermissions");
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
/** Rebuilds a mount prefix from an Express layer's regexp and its param keys. */
function prefixOfLayer(layer) {
    var _a;
    if (typeof (layer === null || layer === void 0 ? void 0 : layer.path) === "string")
        return layer.path;
    const source = (_a = layer === null || layer === void 0 ? void 0 : layer.regexp) === null || _a === void 0 ? void 0 : _a.source;
    if (!source)
        return "";
    if (source === "^\\/?(?=\\/|$)" || source === "^\\/?$")
        return "";
    let body = source;
    body = body.replace(/^\^/, "");
    body = body.replace(/\\\/\?\(\?=\\\/\|\$\)$/, "");
    body = body.replace(/\\\/\?\$$/, "");
    body = body.replace(/\$$/, "");
    // Express writes a mount parameter as (?:\/([^/]+?)), slash included.
    const keys = Array.isArray(layer === null || layer === void 0 ? void 0 : layer.keys) ? layer.keys : [];
    let i = 0;
    body = body.replace(/\(\?:(\\\/)?\(\[\^\\?\/\]\+\?\)\)\??/g, (_whole, slash) => {
        var _a;
        const name = (_a = keys[i]) === null || _a === void 0 ? void 0 : _a.name;
        i += 1;
        return `${slash ? "/" : ""}:${name === undefined ? "param" : name}`;
    });
    body = body.replace(/\\\//g, "/");
    body = body.replace(/\\\./g, ".");
    return body;
}
/** Every route the router actually answers, as method plus path pattern. */
function listMountedRoutes(router, prefix = "") {
    var _a, _b;
    const out = [];
    const stack = (_a = router === null || router === void 0 ? void 0 : router.stack) !== null && _a !== void 0 ? _a : [];
    for (const layer of stack) {
        if (layer === null || layer === void 0 ? void 0 : layer.route) {
            const path = joinPath(prefix, layer.route.path);
            for (const m of METHODS) {
                if ((_b = layer.route.methods) === null || _b === void 0 ? void 0 : _b[m.toLowerCase()]) {
                    out.push({ method: m, path });
                }
            }
            continue;
        }
        const handle = layer === null || layer === void 0 ? void 0 : layer.handle;
        if (handle && typeof handle === "function" && Array.isArray(handle.stack)) {
            out.push(...listMountedRoutes(handle, joinPath(prefix, prefixOfLayer(layer))));
        }
    }
    return out;
}
/* D-PA2-1. The live build spells two routes with a trailing slash -
   companyRoute.js post("/call-history/") and dashboardRoute.js post("/") mounted
   at /dashboard - and Express answers both spellings. Comparing the raw strings
   made the boot check refuse to start against the router actually running on
   181. Both sides are normalised to the same canonical form instead. */
function canonicalPath(raw) {
    let p = `${raw}`.replace(/\/{2,}/g, "/");
    if (!p.startsWith("/"))
        p = `/${p}`;
    if (p.length > 1)
        p = p.replace(/\/+$/, "");
    return p === "" ? "/" : p;
}
function joinPath(a, b) {
    return canonicalPath(`${a}${b}`);
}
/** Compares the mounted router against the registry. Pure: returns, never throws. */
function checkRouter(router) {
    const problems = (0, routePermissions_1.registryProblems)();
    const mounted = listMountedRoutes(router);
    // Both sides canonical, so a trailing slash on either cannot stop the boot.
    const mountedKeys = new Set(mounted.map((r) => `${r.method} ${canonicalPath(r.path)}`));
    const registeredKeys = new Set(routePermissions_1.ROUTE_PERMISSIONS.map((r) => `${r.method} ${canonicalPath(r.path)}`));
    for (const k of Array.from(mountedKeys).sort()) {
        if (!registeredKeys.has(k))
            problems.push(`route is mounted but carries no permission key: ${k}`);
    }
    for (const k of Array.from(registeredKeys).sort()) {
        if (!mountedKeys.has(k))
            problems.push(`the registry names a route that is not mounted: ${k}`);
    }
    return { mountedCount: mountedKeys.size, registeredCount: registeredKeys.size, problems };
}
class PlatformGateBootError extends Error {
}
exports.PlatformGateBootError = PlatformGateBootError;
/** The boot gate itself. Throws, so the process stops before it serves anything. */
function assertRouterMatchesRegistry(router) {
    const result = checkRouter(router);
    if (result.problems.length > 0) {
        throw new PlatformGateBootError(`platform gate refuses to start: ${result.problems.length} route problem(s)\n  ` +
            result.problems.join("\n  "));
    }
    return result;
}
