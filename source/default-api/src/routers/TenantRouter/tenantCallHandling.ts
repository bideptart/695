import express from "express";
import { catchErrors } from "../../helpers/responseHelper";
import auth from "@/middlewares/AuthMiddleware";
import TenantCallHandlingController from "@/controllers/Tenant/TenantCallHandlingController";
const tenantCallHandlingRoute = express.Router();

const { list, upsert, remove, info } = new TenantCallHandlingController();
tenantCallHandlingRoute.post("/call-handling/template/list", auth, catchErrors(list));
tenantCallHandlingRoute.post("/call-handling/template/upsert/:uuid?", auth, catchErrors(upsert));
tenantCallHandlingRoute.delete("/call-handling/template/delete/:uuid", auth, catchErrors(remove));
tenantCallHandlingRoute.get("/call-handling/template/info/:uuid", auth, catchErrors(info));


export default tenantCallHandlingRoute;
