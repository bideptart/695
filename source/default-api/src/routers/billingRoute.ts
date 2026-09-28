import express from "express";
import { catchErrors } from "@/helpers/responseHelper";
import BillingController from "@/controllers/BillingController";
import auth from "@/middlewares/AuthMiddleware";

const billingRoute = express.Router();
const Main = new BillingController()

billingRoute.post("/list", auth, catchErrors(Main.list));

export default billingRoute;

