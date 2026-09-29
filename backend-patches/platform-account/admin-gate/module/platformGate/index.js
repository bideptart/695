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
exports.installPlatformGate = installPlatformGate;
const bootCheck_1 = require("./bootCheck");
const token_1 = require("./token");
const gate_1 = require("./gate");
const db_1 = require("./db");
__exportStar(require("./routePermissions"), exports);
__exportStar(require("./bootCheck"), exports);
__exportStar(require("./token"), exports);
__exportStar(require("./gate"), exports);
__exportStar(require("./store"), exports);
__exportStar(require("./audit"), exports);
__exportStar(require("./match"), exports);
__exportStar(require("./impersonation"), exports);
__exportStar(require("./db"), exports);
/**
 * Checks the secret, initializes the gate's own database pool, checks every
 * mounted route against the registry, then puts the gate in front of the whole
 * admin router. Throws if any check fails, so the service stops before serving
 * a route with auth bypassed.
 */
function installPlatformGate(adminRouter) {
    return __awaiter(this, void 0, void 0, function* () {
        const secret = (0, token_1.assertPlatformSecret)();
        yield (0, db_1.initPlatformGateDb)();
        const db = (0, db_1.createRawQuery)();
        const check = (0, bootCheck_1.assertRouterMatchesRegistry)(adminRouter);
        const legacy = (0, gate_1.legacyTokenAllowed)();
        if (legacy) {
            console.warn("platformGate: ADMIN_LEGACY_TOKEN=on. Customer-key admin tokens are being accepted. " +
                "This is a deploy-window setting and every use is logged.");
        }
        const gate = (0, gate_1.createPlatformGate)({ db, secret });
        adminRouter.use(gate);
        const stack = adminRouter.stack;
        stack.unshift(stack.pop());
        console.log(`platformGate: ${check.mountedCount} admin routes, all carrying a permission key`);
        return Object.assign(Object.assign({}, check), { legacyTokenOn: legacy });
    });
}
