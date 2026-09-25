"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../../helpers/responseHelper");
const SmppGatewayController_1 = __importDefault(require("../../controllers/Admin/SmppGatewayController"));
// Platform-admin SMPP gateway management (smpp-gateway-management-
// implementation-plan.md) -- mounted under adminAuth in Admin/index.ts,
// same as carrierRoute/plansRoute. Every action is a thin proxy onto
// inbox-api (see InboxApiService / SmppGatewayController). `test`/
// `status` are POST/GET with no :id, matching inbox-api's own collection
// routes for the same reason (they don't operate on a persisted row).
const smppGatewayRoute = express_1.default.Router();
const Main = new SmppGatewayController_1.default();
smppGatewayRoute.post("/list", (0, responseHelper_1.catchErrors)(Main.list));
smppGatewayRoute.post("/create", (0, responseHelper_1.catchErrors)(Main.create));
smppGatewayRoute.put("/update/:id", (0, responseHelper_1.catchErrors)(Main.update));
smppGatewayRoute.delete("/delete/:id", (0, responseHelper_1.catchErrors)(Main.remove));
smppGatewayRoute.post("/test", (0, responseHelper_1.catchErrors)(Main.test));
smppGatewayRoute.get("/status", (0, responseHelper_1.catchErrors)(Main.status));
exports.default = smppGatewayRoute;
