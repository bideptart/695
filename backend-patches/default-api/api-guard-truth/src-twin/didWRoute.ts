import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import auth from "../middlewares/AuthMiddleware";
import { IDIDWW } from "@/interfaces/IDIDWW";
import DidwwControllerOwn from "@/controllers/DID/DidwwControllerOwn";
import { group } from "console";
import { RateLimit } from "@/middlewares/RateLimit";

const didRoute = express.Router();

const { list, countryList, cityList, groupList, regionList, prefixList, owned, groupTypes, areaList, createOrder, createOrderNEW, AvailableDidNumbers, AvailableSingleDid, deleteDIDNumber, buyFreeVirtualNumber, reservation, reservationQuantity, callBack, viewLogs, billingDetails } = new DidwwControllerOwn() as unknown as IDIDWW;
/* Included-number entitlement (AG1.2, live since 7 Sep 2026; ported into source 14 Sep). */
const { claimIncludedNumber, getNumberEntitlement } = new DidwwControllerOwn() as unknown as { claimIncludedNumber: any; getNumberEntitlement: any };


// Proxies the provider's own inventory on our credential; no caller in any repo and no live request in 6h of nginx logs.
didRoute.post("/list", auth, catchErrors(list));
didRoute.post("/entitlement", auth, catchErrors(getNumberEntitlement));
didRoute.post("/claim-included", auth, catchErrors(claimIncludedNumber));

didRoute.get("/group-types", catchErrors(groupTypes));//used
didRoute.get("/country-list", catchErrors(countryList));//used
//state list
didRoute.post("/region-list", catchErrors(regionList));//used
didRoute.post("/nanpa/prefix", catchErrors(prefixList));//used
didRoute.post("/group", catchErrors(groupList));//used
didRoute.post("/available", catchErrors(AvailableDidNumbers));//used
// These three already carry auth in the LIVE dist on 181; source never absorbed it, so a rebuild would re-open them.
didRoute.post("/reservation/general", auth, catchErrors(reservation));//used
didRoute.post("/reservation/quantity", auth, catchErrors(reservationQuantity));//used
didRoute.post("/order", auth, catchErrors(createOrderNEW));//used for testing
didRoute.post("/create-order", auth, catchErrors(createOrder));//used

didRoute.get("/city-list", catchErrors(cityList));
didRoute.get("/area-list", catchErrors(areaList));
didRoute.get("/owned-list", catchErrors(owned));
didRoute.get("/available-did", catchErrors(AvailableSingleDid));
didRoute.delete("/delete-did/:did_number", auth, catchErrors(deleteDIDNumber));

didRoute.post("/buy-trial", auth, catchErrors(buyFreeVirtualNumber));
didRoute.post("/callback", catchErrors(callBack));
didRoute.get("/logs", RateLimit, catchErrors(viewLogs));
didRoute.post("/billing-details", auth, catchErrors(billingDetails));


export default didRoute;
