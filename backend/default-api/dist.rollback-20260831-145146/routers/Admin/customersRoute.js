"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../../helpers/responseHelper");
const CustomersController_1 = __importDefault(require("../../controllers/Admin/CustomersController"));
const customersRoute = express_1.default.Router();
const Main = new CustomersController_1.default();
customersRoute.post("/list", (0, responseHelper_1.catchErrors)(Main.list));
customersRoute.get("/info/:uuid", (0, responseHelper_1.catchErrors)(Main.info));
customersRoute.post("/upsert", (0, responseHelper_1.catchErrors)(Main.upsert));
customersRoute.post("/invited", (0, responseHelper_1.catchErrors)(Main.invited));
customersRoute.delete("/delete/:uuid", (0, responseHelper_1.catchErrors)(Main.remove));
customersRoute.delete("/delete/invited/:uuid", (0, responseHelper_1.catchErrors)(Main.removeInvited));
exports.default = customersRoute;
