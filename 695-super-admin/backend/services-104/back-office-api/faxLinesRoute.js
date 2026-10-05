"use strict";
/* MCM_BACK_OFFICE_API_V1: mounted at /api/admin/fax behind AdminMiddleware
   (routers/Admin/index.js) - and each route carries the administrator's guard
   ITSELF, first, before anything reads the body: a route must not depend on
   where it happens to be mounted to be the administrator's alone.

   MCM_BACK_OFFICE_API_V2: asking the carrier is limited - ten times a minute
   for one administrator. Every question is a call to the carrier on the
   provider's account. The limit stands AFTER the guard, so that it is counted
   for the administrator who asks (not for an address a whole office shares)
   and so that somebody who is not staff is told 401, never how busy it is. It
   is a limiter of its own - the library and the figures of middlewares/
   RateLimit's strict one - because that one counts by address and is shared
   with the sign-in: ten lookups would have locked the office out of signing
   in, and ten failed sign-ins would have stopped the lookups. */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.carrierLimit = void 0;
const express_1 = __importDefault(require("express"));
const express_rate_limit_1 = __importDefault(require("express-rate-limit"));
const responseHelper_1 = require("../../helpers/responseHelper");
const AdminMiddleware_1 = __importDefault(require("../../middlewares/AdminMiddleware"));
const BackOfficeController_1 = require("../../controllers/Admin/BackOfficeController");
const backOffice = require("../../helpers/backOffice");
const faxLinesRoute = express_1.default.Router();
const Main = new BackOfficeController_1.BackOfficeController();
const carrierLimit = (0, express_rate_limit_1.default)({
    windowMs: 60 * 1000,
    max: backOffice.CARRIER_ASKS_A_MINUTE,
    /* the administrator the guard has just let through */
    keyGenerator: (req) => `back-office-carrier:${String((req.auth && req.auth.uuid) || "nobody")}`,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => res.status(429).json({ success: false, message: backOffice.CARRIER_TOO_MANY, error: { message: backOffice.CARRIER_TOO_MANY } }),
});
exports.carrierLimit = carrierLimit;
faxLinesRoute.post("/lines", AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)((req, res) => Main.faxLines(req, res)));
faxLinesRoute.post("/lines/carrier", AdminMiddleware_1.default, carrierLimit, (0, responseHelper_1.catchErrors)((req, res) => Main.faxLineCarrier(req, res)));
exports.default = faxLinesRoute;
