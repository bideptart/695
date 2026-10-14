"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const ratesRoute_1 = __importDefault(require("./ratesRoute"));
const plansRoute_1 = __importDefault(require("./plansRoute"));
const didRoute_1 = __importDefault(require("./didRoute"));
const meetRoute_1 = __importDefault(require("./meetRoute"));
const dashboardRoute_1 = __importDefault(require("./dashboardRoute"));
const billingsRoute_1 = __importDefault(require("./billingsRoute"));
const customersRoute_1 = __importDefault(require("./customersRoute"));
const AdminMiddleware_1 = __importDefault(require("../../middlewares/AdminMiddleware"));
const companyRoute_1 = __importDefault(require("./companyRoute"));
const Admin_1 = __importDefault(require("../../controllers/Admin/Admin"));
const responseHelper_1 = require("../../helpers/responseHelper");
const carrierRoute_1 = __importDefault(require("./carrierRoute"));
const smsV1Route_1 = __importDefault(require("../Admin/smsV1Route"));
const userRoute_1 = __importDefault(require("../Admin/userRoute"));
const RateLimit_1 = require("../../middlewares/RateLimit");
const campaignRoute_1 = __importDefault(require("./campaignRoute"));
const siteRoute_1 = __importDefault(require("../Admin/siteRoute"));
const organisationRoute_1 = __importDefault(require("./organisationRoute"));
const aiRoute_1 = __importDefault(require("./aiRoute"));
const alertRoute_1 = __importDefault(require("./alertRoute"));
const otpRoute_1 = __importDefault(require("./otpRoute"));
const notificationsRoute_1 = __importDefault(require("./notificationsRoute"));
const addonRoute_1 = __importDefault(require("./addonRoute"));
const companyOpsRoute_1 = __importDefault(require("./companyOpsRoute")); // admin-company-ops-104-131
/*MCM_BACK_OFFICE_API_V1*/const companyOverviewRoute_1 = __importDefault(require("./companyOverviewRoute"));
/*MCM_BACK_OFFICE_API_V1*/const faxLinesRoute_1 = __importDefault(require("./faxLinesRoute"));
const numberPurchaseRoute_1 = __importDefault(require("./numberPurchaseRoute")); // number-purchase-otp-104-131
/*INBOX_ADMIN_V1*/const smppGatewayRoute_1 = __importDefault(require("./smppGatewayRoute"));
/*INBOX_ADMIN_V1*/const smsComplianceRoute_1 = __importDefault(require("./smsComplianceRoute"));
/*INBOX_ADMIN_V1*/const rcsComplianceRoute_1 = __importDefault(require("./rcsComplianceRoute"));
const adminRoute = (0, express_1.Router)();
const main = new Admin_1.default();
adminRoute.post("/login", RateLimit_1.RateLimit, (0, responseHelper_1.catchErrors)(main.login));
adminRoute.get("/login-with-token/:uuid", RateLimit_1.RateLimit, AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(main.loginWithToken));
adminRoute.use("/customer", AdminMiddleware_1.default, customersRoute_1.default);
adminRoute.use("/company", companyRoute_1.default);
adminRoute.use("/rate", AdminMiddleware_1.default, ratesRoute_1.default);
adminRoute.use("/plan", AdminMiddleware_1.default, plansRoute_1.default);
adminRoute.use("/addon", AdminMiddleware_1.default, addonRoute_1.default);
adminRoute.use("/company-ops", AdminMiddleware_1.default, companyOpsRoute_1.default); // admin-company-ops-104-131
/*MCM_BACK_OFFICE_API_V1*/
/* What the back office asks about a company's plan and about fax lines - both
   read-only, both behind the administrator's guard here AND on each route
   (docs/BACK-OFFICE-PLANS.md). The first is a second router on /company-ops:
   a path the router above does not have falls through to it. */
adminRoute.use("/company-ops", AdminMiddleware_1.default, companyOverviewRoute_1.default);
adminRoute.use("/fax", AdminMiddleware_1.default, faxLinesRoute_1.default);
adminRoute.use("/number-purchase", AdminMiddleware_1.default, numberPurchaseRoute_1.default); // number-purchase-otp-104-131
/*INBOX_ADMIN_V1*/adminRoute.use("/smpp-gateway", AdminMiddleware_1.default, smppGatewayRoute_1.default);
/*INBOX_ADMIN_V1*/adminRoute.use("/sms-compliance", AdminMiddleware_1.default, smsComplianceRoute_1.default);
/*INBOX_ADMIN_V1*/adminRoute.use("/rcs-compliance", AdminMiddleware_1.default, rcsComplianceRoute_1.default);
adminRoute.use("/did", AdminMiddleware_1.default, didRoute_1.default);
adminRoute.use("/meeting", AdminMiddleware_1.default, meetRoute_1.default);
adminRoute.use("/billing", AdminMiddleware_1.default, billingsRoute_1.default);
adminRoute.use("/dashboard", AdminMiddleware_1.default, dashboardRoute_1.default);
adminRoute.use("/carrier", AdminMiddleware_1.default, carrierRoute_1.default);
adminRoute.use("/sms", AdminMiddleware_1.default, smsV1Route_1.default);
adminRoute.use("/user", AdminMiddleware_1.default, userRoute_1.default);
adminRoute.use("/campaign", campaignRoute_1.default);
adminRoute.use("/site", AdminMiddleware_1.default, siteRoute_1.default);
adminRoute.use("/organisation", organisationRoute_1.default);
adminRoute.use("/ai", aiRoute_1.default);
adminRoute.use("/alerts", alertRoute_1.default);
adminRoute.use("/otp", otpRoute_1.default);
adminRoute.use("/notifications", AdminMiddleware_1.default, notificationsRoute_1.default);
/*MCM_STRIPE_MODES_V2*/
adminRoute.use("/stripe-modes", AdminMiddleware_1.default, require("./stripeModesRoute").default);
exports.default = adminRoute;
/*MCM_BACK_OFFICE_API_CUT 22b8deea0512*/
/*MCM_STRIPE_MODES_CUT 10525fd4a43f*/
