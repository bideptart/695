"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const companyAddonRoute = express_1.default.Router();
const CompanyAddonController_1 = __importDefault(require("../controllers/CompanyAddonController"));
const Main = new CompanyAddonController_1.default();
/* Every route needs a signed-in user; the company comes from the token, never
   from the body. */
companyAddonRoute.get("/catalogue", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.catalogue));
companyAddonRoute.post("/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.list));
companyAddonRoute.post("/quote", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.quote));
companyAddonRoute.post("/buy", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.buy));
companyAddonRoute.post("/cancel", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(Main.cancel));
exports.default = companyAddonRoute;
