import express from "express";
import { catchErrors } from "@/helpers/responseHelper";
import BillingsController from "@/controllers/Admin/BillingsController";
import adminAuth from "@/middlewares/AdminMiddleware";

const billingsRoute = express.Router();
const Main = new BillingsController()

billingsRoute.post("/list",adminAuth,catchErrors(Main.list));

export default billingsRoute;
