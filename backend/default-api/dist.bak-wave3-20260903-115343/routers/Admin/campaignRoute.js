"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../../helpers/responseHelper");
const CampaignController_1 = __importDefault(require("../../controllers/Admin/CampaignController"));
const upload_1 = require("../../middlewares/upload");
const AdminMiddleware_1 = __importDefault(require("../../middlewares/AdminMiddleware"));
const campaignRoute = express_1.default.Router();
const Main = new CampaignController_1.default();
campaignRoute.post("/dnc/upload", AdminMiddleware_1.default, upload_1.upload.single('file'), (0, responseHelper_1.catchErrors)(Main.uploadDnc));
campaignRoute.post("/dnc/add", AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.addNumberToDnc));
campaignRoute.post("/dnc/list", AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.dncNumberList));
campaignRoute.delete("/dnc/remove", AdminMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.removeDnc));
exports.default = campaignRoute;
