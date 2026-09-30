"use strict";
/* The one line C12 adds to the router index, behind a function.
 *
 * app.ts (and the live app.js) gains exactly this, beside /api/site:
 *
 *     mountC12(app);
 *
 * Everything else C12 installs is a new file. Putting the mount behind a
 * function means a later C12 change - another router, another guard - is a
 * change to THIS file and not a second edit to the router index, and it means
 * the dist patcher has one anchor to find and one line to remove on rollback.
 *
 * ORDER MATTERS AND IS WHY THIS IS CALLED WHERE IT IS.
 *
 *   /api/user      is mounted BEFORE this. userRoute has no top-level /:param
 *                  route, so PUT /api/user/<uuid>/manager falls through it to
 *                  c12UserRoute. Mounting c12UserRoute first would work too,
 *                  but falling through is the order that cannot shadow an
 *                  existing people route by accident.
 *
 *   /api/c12       is this lane's own surface. Nothing else claims that prefix.
 *
 * The two membership guards are NOT mounted here. They go inside the routers
 * that own those routes, after that route's own auth and permission guard, so
 * an unauthorised caller gets the 401 or 403 it always got. Mounting them at
 * app level would mean authenticating every such request twice - AuthMiddleware
 * rotates session tokens and stamps last_login_at, so running it twice per
 * request is not free and not obviously safe.
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.mountC12 = mountC12;
const c12Route_1 = __importDefault(require("../../routers/c12Route"));
const c12UserRoute_1 = __importDefault(require("../../routers/c12UserRoute"));
/** C12 structure setups: extensions, offices, the caller-ID name, licences. */
function mountC12(app) {
    app.use("/api/user", c12UserRoute_1.default);
    app.use("/api/c12", c12Route_1.default);
}
exports.default = mountC12;
