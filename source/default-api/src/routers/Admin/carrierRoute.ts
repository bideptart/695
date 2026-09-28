import express from "express";
import { catchErrors } from "@/helpers/responseHelper";
import CarrierController from "@controllers/Admin/CarrierController";

const carrierRoute = express.Router();
const Main = new CarrierController()

carrierRoute.post("/list", catchErrors(Main.list));


export default carrierRoute;

