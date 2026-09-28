import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import UserController from "../controllers/UserController";
import auth from "../middlewares/AuthMiddleware";
import RolesController from "@/controllers/Roles";
import { validate } from "@/middlewares/validator";
import { checkUserPermissionValidation, customRoleListValidation, customRoleUpsertValidation } from "@/validators/RoleValidation";
import { RequireAdminRole } from "@/middlewares/RoleGuard";
import { AuditTrail, ROLE_RULES } from "@/middlewares/AuditTrail";
const roleRoute = express.Router();

/* Records successful admin changes on this router (audit row 9.10). */
roleRoute.use(AuditTrail(ROLE_RULES));
const { info, list, upsert, remove, predefined, getRoleList, upsertCustomRole, removeCustomRole, getCustomRoles, checkUserPermission } = new RolesController();

roleRoute.get("/predefined/list", auth, catchErrors(predefined));
roleRoute.get("/info/:uuid", auth, catchErrors(info));
// roleRoute.post("/list/:type?", auth, catchErrors(list));
/* Writing routes are administrators only (helpers/roleGuard.ts). */
roleRoute.post("/upsert/:uuid?", auth, RequireAdminRole, catchErrors(upsert));
roleRoute.delete("/delete/:uuid", auth, RequireAdminRole, catchErrors(remove));
// roleRoute.get("/list", auth, catchErrors(getRoleList));

// Custom role routes
roleRoute.post("/custom/list", validate(customRoleListValidation), auth, catchErrors(getCustomRoles));
roleRoute.post("/custom/upsert", validate(customRoleUpsertValidation), auth, RequireAdminRole, catchErrors(upsertCustomRole));
roleRoute.delete("/custom/remove/:uuid", auth, RequireAdminRole, catchErrors(removeCustomRole));
roleRoute.post("/check-user-permission", validate(checkUserPermissionValidation), auth, catchErrors(checkUserPermission));


// Role features
roleRoute.post("/list", auth, catchErrors(getRoleList));


export default roleRoute