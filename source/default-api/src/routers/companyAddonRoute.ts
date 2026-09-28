import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import auth from "../middlewares/AuthMiddleware";
import CompanyAddonController from "../controllers/CompanyAddonController";

const companyAddonRoute = express.Router();
const Main = new CompanyAddonController();

/* Every route needs a signed-in user; the company comes from the token, never
   from the body. */
companyAddonRoute.get("/catalogue", auth, catchErrors(Main.catalogue));
companyAddonRoute.post("/list", auth, catchErrors(Main.list));
companyAddonRoute.post("/quote", auth, catchErrors(Main.quote));
companyAddonRoute.post("/buy", auth, catchErrors(Main.buy));
companyAddonRoute.post("/cancel", auth, catchErrors(Main.cancel));

export default companyAddonRoute;
