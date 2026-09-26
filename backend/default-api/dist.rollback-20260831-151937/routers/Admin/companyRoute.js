"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const responseHelper_1 = require("../../helpers/responseHelper");
const express_1 = __importDefault(require("express"));
const siteRoute_1 = __importDefault(require("./siteRoute"));
const AdminMiddleware_1 = __importDefault(require("../../middlewares/AdminMiddleware"));
const CompanyController_1 = __importDefault(require("../../controllers/Admin/CompanyController"));
const TenantController_1 = __importDefault(require("../../controllers/Admin/TenantController"));
const validator_1 = require("../../middlewares/validator");
const BillingValidator_1 = require("../../validators/BillingValidator");
const CompanyValidator_1 = require("../../validators/CompanyValidator");
const Main = new CompanyController_1.default();
const tenant = new TenantController_1.default();
const companyRoute = express_1.default.Router();
companyRoute.post("/list", AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.list));
companyRoute.post("/billing", AdminMiddleware_1.default, (0, validator_1.validate)(BillingValidator_1.BillingListValidator), (0, responseHelper_1.catchErrors)(Main.billingList));
companyRoute.get("/info/:uuid", AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.info));
companyRoute.post("/upsert", AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.upsert));
companyRoute.post("/member/list", AdminMiddleware_1.default, (0, validator_1.validate)(CompanyValidator_1.memberListvalidator), (0, responseHelper_1.catchErrors)(Main.memberList));
companyRoute.post("/call-history/", AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(tenant.list));
companyRoute.post("/settings", AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.companySettings));
companyRoute.post("/action", AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.action)); //plan or user active or deactive
companyRoute.post("/plan-update", AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.planUpdate)); //plan or user active or deactive
companyRoute.post("/create", AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.create)); //company create
companyRoute.post("/verify-payment", AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.verifyPayment)); //company create
companyRoute.get("/list-sms", AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.listSms)); //company create
companyRoute.get("/list-video", AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.listVideo)); //company create
companyRoute.get("/list-tenant", AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.listTenant)); //company create
//site route
companyRoute.use("/", AdminMiddleware_1.default, siteRoute_1.default);
exports.default = companyRoute;
