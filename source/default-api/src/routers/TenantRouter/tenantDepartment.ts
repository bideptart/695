import express from "express";
import { catchErrors } from "../../helpers/responseHelper";
import auth from "@/middlewares/AuthMiddleware";
import TenantDepartmentController from "@/controllers/Tenant/TenantDepartmentController";
const tenantDepartmentRoute = express.Router();

const { list, upsert, remove, info, roleBasedDepartment } = new TenantDepartmentController();
tenantDepartmentRoute.post("/department/list", auth, catchErrors(list));
tenantDepartmentRoute.post("/department/upsert/:uuid?", auth, catchErrors(upsert));
tenantDepartmentRoute.delete("/department/delete/:uuid", auth, catchErrors(remove));
tenantDepartmentRoute.get("/department/info/:uuid", auth, catchErrors(info));
tenantDepartmentRoute.get("/department/role-based-list", auth, catchErrors(roleBasedDepartment));


export default tenantDepartmentRoute;
