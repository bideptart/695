import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import auth from "../middlewares/AuthMiddleware";
const companyLicenseRoute = express.Router();
import CompanyLicenseController from "@/controllers/CompanyLicenseController";


const Main = new CompanyLicenseController();
companyLicenseRoute.post("/list", auth, catchErrors(Main.list));

export default companyLicenseRoute;
