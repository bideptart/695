import express from "express";
import { catchErrors } from "@/helpers/responseHelper";
import RatesController from "@controllers/Admin/RatesController";
import multer from "multer";
import { v4 as uuidv4 } from "uuid";
import csv from "csv-parser";
import fs from "fs";
import path from "path";
import { validate } from "@/middlewares/validator";
import { callRateIncreaseDecreaseValidation, callRateListValidation, callRateUpsertValidation, ratecardInsertValidation, ratecardUpdateValidation } from "@/validators/RateValidator";

const ratesRoute = express.Router();

const storage = multer.diskStorage({
    destination: 'rates/', // Ensure this directory exists
    filename: (_, file, cb) => {
        const randomName = uuidv4() + path.extname(file.originalname);
        cb(null, randomName);
    }
});

const upload = multer({
    storage, limits: {
        fileSize: 50 * 1024 * 1024, // 50 MB
        files: 10
    },
});

const dir = './rates';

if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir);
}


const Main = new RatesController()

ratesRoute.post("/list", catchErrors(Main.list));
ratesRoute.get("/call-detail/:prefix", catchErrors(Main.callRateDetail));
ratesRoute.post("/insert", upload.single('file'), validate(ratecardInsertValidation), catchErrors(Main.insert));
ratesRoute.post("/update/:uuid", validate(ratecardUpdateValidation), catchErrors(Main.upsert));
ratesRoute.delete("/delete/:uuid", catchErrors(Main.remove));


//call rate routes
ratesRoute.post("/call-rate/list", validate(callRateListValidation), catchErrors(Main.callRateList));
ratesRoute.post("/call-rate/upsert", validate(callRateUpsertValidation), catchErrors(Main.callRateUpsert));
ratesRoute.delete("/call-rate/delete/:uuid", catchErrors(Main.callRateRemove));
ratesRoute.post("/call-rate/increase-decrease", validate(callRateIncreaseDecreaseValidation), catchErrors(Main.callRateIncreaseDecrease));

export default ratesRoute;

