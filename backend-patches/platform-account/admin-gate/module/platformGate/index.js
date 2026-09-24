"use strict";
/* The platform gate, mounted in one place. */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __exportStar = (this && this.__exportStar) || function(m, exports) {
    for (var p in m) if (p !== "default" && !Object.prototype.hasOwnProperty.call(exports, p)) __createBinding(exports, m, p);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.installPlatformGate = installPlatformGate;
const bootCheck_1 = require("./bootCheck");
const token_1 = require("./token");
const gate_1 = require("./gate");
__exportStar(require("./routePermissions"), exports);
__exportStar(require("./bootCheck"), exports);
__exportStar(require("./token"), exports);
__exportStar(require("./gate"), exports);
__exportStar(require("./store"), exports);
__exportStar(require("./audit"), exports);
__exportStar(require("./match"), exports);
__exportStar(require("./impersonation"), exports);
/**
 * Checks the secret, checks every mounted route against the registry, then puts
 * the gate in front of the whole admin router. Throws if either check fails, so
 * the service stops before it serves a route nobody declared.
 */
function installPlatformGate(adminRouter, db) {
    const secret = (0, token_1.assertPlatformSecret)();
    const check = (0, bootCheck_1.assertRouterMatchesRegistry)(adminRouter);
    const legacy = (0, gate_1.legacyTokenAllowed)();
    if (legacy) {
        console.warn("platformGate: ADMIN_LEGACY_TOKEN=on. Customer-key admin tokens are being accepted. " +
            "This is a deploy-window setting and every use is logged.");
    }
    // Unshift, so the gate runs before any route handler on this router.
    const gate = (0, gate_1.createPlatformGate)({ db, secret });
    adminRouter.use(gate);
    const stack = adminRouter.stack;
    stack.unshift(stack.pop());
    console.log(`platformGate: ${check.mountedCount} admin routes, all carrying a permission key`);
    return Object.assign(Object.assign({}, check), { legacyTokenOn: legacy });
}
