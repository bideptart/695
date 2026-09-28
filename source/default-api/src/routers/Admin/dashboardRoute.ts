import express from "express";
import { catchErrors } from "@/helpers/responseHelper";
import DashboardController from "@/controllers/Admin/DashboardController";

const meetRoute = express.Router();
const Main = new DashboardController()

meetRoute.post("/", catchErrors(Main.dashboard));

export default meetRoute;

