import express from "express";
import FaxController from "@/controllers/FaxController";
import { catchErrors } from "@/helpers/responseHelper";
import auth from "@/middlewares/AuthMiddleware";
import { validate } from "@/middlewares/validator";
import {
    availableDidNumbersValidation,
    buyFaxDidNumberValidation,
    listDidSchema,
    paginationCountryListSchema,
    reserveFaxDidNumberValidation,
} from "@/validators/FaxValidator";

const faxRoute = express.Router();
const fax = new FaxController();

/** Fax Routes **/
faxRoute.post("/send", auth, catchErrors(fax.sendFax));
faxRoute.post("/to-number-list", auth, catchErrors(fax.faxToNumberList));
faxRoute.post("/list", auth, catchErrors(fax.faxList));
faxRoute.post("/reserve-did-number", auth, validate(reserveFaxDidNumberValidation), catchErrors(fax.reserveFaxDidNumber));
faxRoute.post("/did/number/assigned", auth, validate(listDidSchema), catchErrors(fax.faxAssignedNumberList));

/** DID Number FAX Routes **/
faxRoute.post("/did/country/list", auth, validate(paginationCountryListSchema), catchErrors(fax.faxDidCountryList));
faxRoute.post("/available-did-numbers", auth, validate(availableDidNumbersValidation), catchErrors(fax.forFaxAvailableDidNumbers));
faxRoute.post("/buy-did-numbers", auth, validate(buyFaxDidNumberValidation), catchErrors(fax.buyFaxDidNumber));

faxRoute.post("/webhook/inbound", catchErrors(fax.handleInboundFaxWebhook));
faxRoute.post("/webhook/failover", catchErrors(fax.handleFaxFailoverWebhook));

export default faxRoute;
