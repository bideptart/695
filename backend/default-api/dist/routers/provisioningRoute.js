"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const ProvisioningController_1 = __importDefault(require("../controllers/ProvisioningController"));
/* Mounted at /prov. Deliberately no session middleware: the client is a phone
   that authenticates with its own provisioning login inside the controller. */
const c = new ProvisioningController_1.default();
const provisioningRoute = express_1.default.Router();
provisioningRoute.get("/*", (0, responseHelper_1.catchErrors)(c.file));
provisioningRoute.head("/*", (0, responseHelper_1.catchErrors)(c.file));
exports.default = provisioningRoute;
