import { catchErrors } from "@/helpers/responseHelper";
import express from "express";
import siteRoute from "./siteRoute";
import adminAuth from "@/middlewares/AdminMiddleware";
import CompanyController from "@/controllers/Admin/CompanyController";
import TenantController from "@/controllers/Admin/TenantController";
import { validate } from "@/middlewares/validator";
import { BillingListValidator } from "@/validators/BillingValidator";
import { memberListvalidator } from "@/validators/CompanyValidator";

const Main = new CompanyController()
const tenant = new TenantController()

const companyRoute = express.Router();
companyRoute.post("/list", adminAuth, catchErrors(Main.list));
companyRoute.post("/billing", adminAuth, validate(BillingListValidator), catchErrors(Main.billingList));
companyRoute.get("/info/:uuid", adminAuth, catchErrors(Main.info));
companyRoute.post("/upsert", adminAuth, catchErrors(Main.upsert));
companyRoute.post("/member/list", adminAuth, validate(memberListvalidator), catchErrors(Main.memberList));
companyRoute.post("/call-history/", adminAuth, catchErrors(tenant.list));
companyRoute.post("/settings", adminAuth, catchErrors(Main.companySettings));
companyRoute.post("/action", adminAuth, catchErrors(Main.action)); //plan or user active or deactive
companyRoute.post("/plan-update", adminAuth, catchErrors(Main.planUpdate)); //plan or user active or deactive
companyRoute.post("/create", adminAuth, catchErrors(Main.create)); //company create
companyRoute.post("/verify-payment", adminAuth, catchErrors(Main.verifyPayment)); //company create
companyRoute.get("/list-sms", adminAuth, catchErrors(Main.listSms)); //company create
companyRoute.get("/list-video", adminAuth, catchErrors(Main.listVideo)); //company create
companyRoute.get("/list-tenant", adminAuth, catchErrors(Main.listTenant)); //company create

//site route
companyRoute.use("/", adminAuth, siteRoute);
export default companyRoute;
