import OtpController from "@/controllers/Admin/OtpController";
import { catchErrors } from "@/helpers/responseHelper";
import adminAuth from "@/middlewares/AdminMiddleware";
import { validate } from "@/middlewares/validator";
import { otpCountriesUpdate } from "@/validators/OtpValidator";
import express from "express";

const otpRoute = express.Router();
const Main = new OtpController();

otpRoute.get("/countries", adminAuth, catchErrors(Main.countries));
otpRoute.put(
    "/countries",
    adminAuth,
    validate(otpCountriesUpdate),
    catchErrors(Main.saveCountries),
);

export default otpRoute;
