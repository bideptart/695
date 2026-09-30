"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../../helpers/responseHelper");
const validator_1 = require("../../middlewares/validator");
const AddonValidator_1 = require("../../validators/AddonValidator");
const AdminAddonController_1 = __importDefault(require("../../controllers/Admin/AdminAddonController"));
const addonRoute = express_1.default.Router();
const Main = new AdminAddonController_1.default();
addonRoute.post("/list", (0, validator_1.validate)(AddonValidator_1.addonListValidation), (0, responseHelper_1.catchErrors)(Main.list));
addonRoute.post("/upsert", (0, validator_1.validate)(AddonValidator_1.addonUpsertValidation), (0, responseHelper_1.catchErrors)(Main.upsert));
addonRoute.put("/change-status/:uuid/:status", (0, responseHelper_1.catchErrors)(Main.changeStatus));
addonRoute.delete("/delete/:uuid", (0, responseHelper_1.catchErrors)(Main.remove));
exports.default = addonRoute;
