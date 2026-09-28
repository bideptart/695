import express from "express";
import GlobalController from "@/controllers/GlobalController";
import { catchErrors } from "@/helpers/responseHelper";
import auth from "@/middlewares/AuthMiddleware";
import { validate } from "@/middlewares/validator";
import { globalSearchValidation } from "@/validators/GlobalValidator";

const globalRoute = express.Router();
const Main = new GlobalController();

globalRoute.post("/search", auth, validate(globalSearchValidation), catchErrors(Main.search));

export default globalRoute;
