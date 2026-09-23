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
var c12UserRoute_exports = {};
__export(c12UserRoute_exports, {
  default: () => c12UserRoute_default
});
module.exports = __toCommonJS(c12UserRoute_exports);
var import_express = __toESM(require("express"));
var import_responseHelper = require("../helpers/responseHelper");
var import_AuthMiddleware = __toESM(require("../middlewares/AuthMiddleware"));
var import_RoleGuard = require("../middlewares/RoleGuard");
var import_PermissionGuard = require("../middlewares/PermissionGuard");
var import_AuditTrail = require("../middlewares/AuditTrail");
var import_auditRules = require("../lib/c12/auditRules");
var import_C12StructureController = __toESM(require("../controllers/C12StructureController"));
var import_c12Permissions = require("../constants/c12Permissions");
const c12UserRoute = import_express.default.Router();
c12UserRoute.use((0, import_AuditTrail.AuditTrail)(import_auditRules.C12_USER_RULES));
const Main = new import_C12StructureController.default();
c12UserRoute.put(
  "/:uuid/manager",
  import_AuthMiddleware.default,
  import_RoleGuard.RequireAdminRole,
  (0, import_PermissionGuard.RequirePermission)(import_c12Permissions.C12_KEYS.manager_edit, { mode: "report", target: (req) => req.params?.uuid }),
  (0, import_responseHelper.catchErrors)(Main.setManager)
);
var c12UserRoute_default = c12UserRoute;
