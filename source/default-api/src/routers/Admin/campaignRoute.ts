import express from "express";
import { catchErrors } from "@/helpers/responseHelper";
import CampaignController from "@/controllers/Admin/CampaignController";
import { upload } from "@/middlewares/upload";
import { validate } from "@/middlewares/validator";
import adminAuth from "@/middlewares/AdminMiddleware";

const campaignRoute = express.Router();
const Main = new CampaignController()

campaignRoute.post("/dnc/upload", adminAuth, upload.single('file'), catchErrors(Main.uploadDnc));
campaignRoute.post("/dnc/add", adminAuth, catchErrors(Main.addNumberToDnc));
campaignRoute.post("/dnc/list", adminAuth, catchErrors(Main.dncNumberList));
campaignRoute.delete("/dnc/remove", adminAuth, catchErrors(Main.removeDnc));

export default campaignRoute;

