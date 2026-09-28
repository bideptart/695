import SiteController from "@/controllers/Admin/SiteController";
import { catchErrors } from "@/helpers/responseHelper";
import express from "express";

const Main = new SiteController()

const siteRoute = express.Router();

//company/site-list
siteRoute.post("/site-list", catchErrors(Main.list));
siteRoute.post("/site/upsert/:uuid?", catchErrors(Main.upsert));
siteRoute.delete("/site/delete/:uuid", catchErrors(Main.remove));
export default siteRoute;
