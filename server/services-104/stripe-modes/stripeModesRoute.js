"use strict";
/* POST /api/admin/stripe-modes/* - mounted behind AdminMiddleware in
 * routers/Admin/index.js, and each route carries the guard itself too.
 * Marker: MCM_STRIPE_MODES_V2.
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const AdminMiddleware_1 = __importDefault(require("../../middlewares/AdminMiddleware"));
const responseHelper_1 = require("../../helpers/responseHelper");
const { StripeModesController } = require("../../controllers/Admin/StripeModesController");

const route = express_1.default.Router();
const handlers = new StripeModesController();
const guarded = (handler) => [AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(handler)];

route.post("/organisation", ...guarded(handlers.organisation));
route.post("/keys", ...guarded(handlers.keys));
route.post("/check", ...guarded(handlers.check));
route.post("/default", ...guarded(handlers.setDefault));
route.post("/companies", ...guarded(handlers.companies));
route.post("/preview", ...guarded(handlers.preview));
route.post("/switch", ...guarded(handlers.switchCompanies));
route.post("/audit", ...guarded(handlers.audit));

exports.default = route;
