import { Router } from "express";
import ratesRoute from "./ratesRoute";
import plansRoute from "./plansRoute";
import didRoute from "./didRoute";
import meetRoute from "./meetRoute";
import dashboardRoute from "./dashboardRoute";
import billingsRoute from "./billingsRoute";
import customersRoute from "./customersRoute";
import adminAuth from "@/middlewares/AdminMiddleware";
import companyRoute from "./companyRoute";
import AdminController from "@/controllers/Admin/Admin";
import { catchErrors } from "@/helpers/responseHelper";
import carrierRoute from "./carrierRoute";
import smsV1Route from "../Admin/smsV1Route";
import userRoute from "../Admin/userRoute";
import { RateLimit } from "@/middlewares/RateLimit";
import campaignRoute from "./campaignRoute";
import siteRoute from "../Admin/siteRoute";
import organisationRoutes from "./organisationRoute";
import aiRoute from "./aiRoute";
import alertRoute from "./alertRoute";
import otpRoute from "./otpRoute";
import notificationsRoute from "./notificationsRoute";
import addonRoute from "./addonRoute";
const adminRoute = Router();
const main = new AdminController()

adminRoute.post("/login", RateLimit, catchErrors(main.login));
adminRoute.get("/login-with-token/:uuid", RateLimit, adminAuth, catchErrors(main.loginWithToken));

adminRoute.use("/customer", adminAuth, customersRoute);
adminRoute.use("/company", companyRoute);
adminRoute.use("/rate", adminAuth, ratesRoute);
adminRoute.use("/plan", adminAuth, plansRoute);
adminRoute.use("/addon", adminAuth, addonRoute);
adminRoute.use("/did", adminAuth, didRoute);
adminRoute.use("/meeting", adminAuth, meetRoute);
adminRoute.use("/billing", adminAuth, billingsRoute);
adminRoute.use("/dashboard", adminAuth, dashboardRoute);
adminRoute.use("/carrier", adminAuth, carrierRoute);
adminRoute.use("/sms", adminAuth, smsV1Route);
adminRoute.use("/user", adminAuth, userRoute);
adminRoute.use("/campaign", campaignRoute);
adminRoute.use("/site", adminAuth, siteRoute);
adminRoute.use("/organisation", organisationRoutes);
adminRoute.use("/ai", aiRoute);
adminRoute.use("/alerts", alertRoute);
adminRoute.use("/otp", otpRoute);
adminRoute.use("/notifications", adminAuth, notificationsRoute);

export default adminRoute;

