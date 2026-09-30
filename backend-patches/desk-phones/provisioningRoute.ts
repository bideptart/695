import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import ProvisioningController from "../controllers/ProvisioningController";

/* Mounted at /prov. Deliberately no session middleware: the client is a phone
   that authenticates with its own provisioning login inside the controller. */
const c = new ProvisioningController();
const provisioningRoute = express.Router();

provisioningRoute.get("/*", catchErrors(c.file));
provisioningRoute.head("/*", catchErrors(c.file));

export default provisioningRoute;
