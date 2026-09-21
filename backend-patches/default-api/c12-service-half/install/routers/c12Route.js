var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var c12Route_exports = {};
__export(c12Route_exports, {
  default: () => c12Route_default
});
module.exports = __toCommonJS(c12Route_exports);
var import_express = __toESM(require("express"));
var import_responseHelper = require("../helpers/responseHelper");
var import_AuthMiddleware = __toESM(require("../middlewares/AuthMiddleware"));
var import_RoleGuard = require("../middlewares/RoleGuard");
var import_PermissionGuard = require("../middlewares/PermissionGuard");
var import_AuditTrail = require("../middlewares/AuditTrail");
var import_auditRules = require("../lib/c12/auditRules");
var import_C12StructureController = __toESM(require("../controllers/C12StructureController"));
var import_c12Permissions = require("../constants/c12Permissions");
const shadow = { mode: "report" };
const c12Route = import_express.default.Router();
c12Route.use((0, import_AuditTrail.AuditTrail)(import_auditRules.C12_RULES));
const Main = new import_C12StructureController.default();
c12Route.get(
  "/extension/next-free",
  import_AuthMiddleware.default,
  (0, import_PermissionGuard.RequirePermission)(import_c12Permissions.C12_KEYS.extension_view, shadow),
  (0, import_responseHelper.catchErrors)(Main.nextFreeExtension)
);
c12Route.post(
  "/extension/check",
  import_AuthMiddleware.default,
  (0, import_PermissionGuard.RequirePermission)(import_c12Permissions.C12_KEYS.extension_view, shadow),
  (0, import_responseHelper.catchErrors)(Main.checkExtension)
);
c12Route.get(
  "/extension/pool",
  import_AuthMiddleware.default,
  (0, import_PermissionGuard.RequirePermission)(import_c12Permissions.C12_KEYS.office_prefix_view, shadow),
  (0, import_responseHelper.catchErrors)(Main.extensionPool)
);
c12Route.post(
  "/extension/pool",
  import_AuthMiddleware.default,
  import_RoleGuard.RequireAdminRole,
  (0, import_PermissionGuard.RequirePermission)(import_c12Permissions.C12_KEYS.office_prefix_edit, shadow),
  (0, import_responseHelper.catchErrors)(Main.setExtensionPool)
);
c12Route.put(
  "/extension/:user_uuid",
  import_AuthMiddleware.default,
  import_RoleGuard.RequireAdminRole,
  (0, import_PermissionGuard.RequirePermission)(import_c12Permissions.C12_KEYS.extension_edit, { ...shadow, target: (req) => req.params?.user_uuid }),
  (0, import_responseHelper.catchErrors)(Main.setExtension)
);
c12Route.post(
  "/office/:site_uuid/extension-range",
  import_AuthMiddleware.default,
  import_RoleGuard.RequireAdminRole,
  (0, import_PermissionGuard.RequirePermission)(import_c12Permissions.C12_KEYS.office_prefix_edit, shadow),
  (0, import_responseHelper.catchErrors)(Main.setOfficeRange)
);
c12Route.post(
  "/office/:site_uuid/make-default",
  import_AuthMiddleware.default,
  import_RoleGuard.RequireAdminRole,
  (0, import_PermissionGuard.RequirePermission)(import_c12Permissions.C12_KEYS.office_default_edit, shadow),
  (0, import_responseHelper.catchErrors)(Main.makeDefaultOffice)
);
c12Route.delete(
  "/office/:site_uuid",
  import_AuthMiddleware.default,
  import_RoleGuard.RequireAdminRole,
  (0, import_PermissionGuard.RequirePermission)(import_c12Permissions.C12_KEYS.office_delete, shadow),
  (0, import_responseHelper.catchErrors)(Main.deleteOffice)
);
c12Route.get(
  "/company/caller-id-name",
  import_AuthMiddleware.default,
  (0, import_PermissionGuard.RequirePermission)(import_c12Permissions.C12_KEYS.office_prefix_view, shadow),
  (0, import_responseHelper.catchErrors)(Main.getCompanyCallerIdName)
);
c12Route.post(
  "/company/caller-id-name",
  import_AuthMiddleware.default,
  import_RoleGuard.RequireAdminRole,
  (0, import_PermissionGuard.RequirePermission)(import_c12Permissions.C12_KEYS.company_caller_id_name_edit, shadow),
  (0, import_responseHelper.catchErrors)(Main.setCompanyCallerIdName)
);
c12Route.post(
  "/number/:uuid/caller-id-name",
  import_AuthMiddleware.default,
  import_RoleGuard.RequireAdminRole,
  (0, import_PermissionGuard.RequirePermission)(import_c12Permissions.C12_KEYS.number_caller_id_name_edit, shadow),
  (0, import_responseHelper.catchErrors)(Main.setNumberCallerIdName)
);
c12Route.get(
  "/people/search",
  import_AuthMiddleware.default,
  (0, import_PermissionGuard.RequirePermission)(import_c12Permissions.C12_KEYS.extension_view, { ...shadow, target: (req) => req.query?.person }),
  (0, import_responseHelper.catchErrors)(Main.searchManagers)
);
c12Route.get(
  "/people/by-manager",
  import_AuthMiddleware.default,
  (0, import_PermissionGuard.RequirePermission)(import_c12Permissions.C12_KEYS.extension_view, shadow),
  (0, import_responseHelper.catchErrors)(Main.peopleByManager)
);
c12Route.get(
  "/contact-centre/licences",
  import_AuthMiddleware.default,
  (0, import_PermissionGuard.RequirePermission)(import_c12Permissions.C12_KEYS.queue_member_edit, shadow),
  (0, import_responseHelper.catchErrors)(Main.licenceSummary)
);
c12Route.post(
  "/contact-centre/check-roster",
  import_AuthMiddleware.default,
  import_RoleGuard.RequireAdminRole,
  (0, import_PermissionGuard.RequirePermission)(import_c12Permissions.C12_KEYS.queue_member_edit, shadow),
  (0, import_responseHelper.catchErrors)(Main.checkRoster)
);
c12Route.get(
  "/rooms",
  import_AuthMiddleware.default,
  (0, import_PermissionGuard.RequirePermission)(import_c12Permissions.C12_KEYS.department_member_edit, shadow),
  (0, import_responseHelper.catchErrors)(Main.rooms)
);
var c12Route_default = c12Route;
