import express from "express";
import { catchErrors } from "@/helpers/responseHelper";
import { validate } from "@/middlewares/validator";
import { addonUpsertValidation, addonListValidation } from "@/validators/AddonValidator";
import AdminAddonController from "@/controllers/Admin/AdminAddonController";

const addonRoute = express.Router();
const Main = new AdminAddonController();

addonRoute.post("/list", validate(addonListValidation), catchErrors(Main.list));
addonRoute.post("/upsert", validate(addonUpsertValidation), catchErrors(Main.upsert));
addonRoute.put("/change-status/:uuid/:status", catchErrors(Main.changeStatus));
addonRoute.delete("/delete/:uuid", catchErrors(Main.remove));

export default addonRoute;
