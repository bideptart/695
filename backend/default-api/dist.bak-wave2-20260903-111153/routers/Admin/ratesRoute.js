"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../../helpers/responseHelper");
const RatesController_1 = __importDefault(require("../../controllers/Admin/RatesController"));
const multer_1 = __importDefault(require("multer"));
const uuid_1 = require("uuid");
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const validator_1 = require("../../middlewares/validator");
const RateValidator_1 = require("../../validators/RateValidator");
const ratesRoute = express_1.default.Router();
const storage = multer_1.default.diskStorage({
    destination: 'rates/', // Ensure this directory exists
    filename: (_, file, cb) => {
        const randomName = (0, uuid_1.v4)() + path_1.default.extname(file.originalname);
        cb(null, randomName);
    }
});
const upload = (0, multer_1.default)({
    storage, limits: {
        fileSize: 50 * 1024 * 1024, // 50 MB
        files: 10
    },
});
const dir = './rates';
if (!fs_1.default.existsSync(dir)) {
    fs_1.default.mkdirSync(dir);
}
const Main = new RatesController_1.default();
ratesRoute.post("/list", (0, responseHelper_1.catchErrors)(Main.list));
ratesRoute.get("/call-detail/:prefix", (0, responseHelper_1.catchErrors)(Main.callRateDetail));
ratesRoute.post("/insert", upload.single('file'), (0, validator_1.validate)(RateValidator_1.ratecardInsertValidation), (0, responseHelper_1.catchErrors)(Main.insert));
ratesRoute.post("/update/:uuid", (0, validator_1.validate)(RateValidator_1.ratecardUpdateValidation), (0, responseHelper_1.catchErrors)(Main.upsert));
ratesRoute.delete("/delete/:uuid", (0, responseHelper_1.catchErrors)(Main.remove));
//call rate routes
ratesRoute.post("/call-rate/list", (0, validator_1.validate)(RateValidator_1.callRateListValidation), (0, responseHelper_1.catchErrors)(Main.callRateList));
ratesRoute.post("/call-rate/upsert", (0, validator_1.validate)(RateValidator_1.callRateUpsertValidation), (0, responseHelper_1.catchErrors)(Main.callRateUpsert));
ratesRoute.delete("/call-rate/delete/:uuid", (0, responseHelper_1.catchErrors)(Main.callRateRemove));
ratesRoute.post("/call-rate/increase-decrease", (0, validator_1.validate)(RateValidator_1.callRateIncreaseDecreaseValidation), (0, responseHelper_1.catchErrors)(Main.callRateIncreaseDecrease));
exports.default = ratesRoute;
