import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import DncController from "@/controllers/DNC/DncController";

const dncRoute = express.Router();
const { getDncComplaints } = new DncController();

dncRoute.post("/complaints", catchErrors(getDncComplaints));

export default dncRoute;