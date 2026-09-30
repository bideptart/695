import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import DidwwController from "../controllers/DID/DidwwController";
import DidController from "@/controllers/DID/DidController";
import auth from "../middlewares/AuthMiddleware";
import { IDIDWW } from "@/interfaces/IDIDWW";
import { validateQuery } from "@/middlewares/validator";
import { releasedNumberListingValidator } from "@/validators/DIDValidator";
import DidwwControllerOwn from "@/controllers/DID/DidwwControllerOwn";
import DidInventoryController from "@/controllers/DID/DidInventoryController";
import { RateLimit } from "@/middlewares/RateLimit";
import { signupPurchaseAuth, ownCompanyDidProcess } from "../middlewares/SignupTokenAuth";
import { AuditTrail, NUMBER_RULES } from "@/middlewares/AuditTrail";
import { RequirePermission } from "@/middlewares/PermissionGuard";
import { routeGuardMode } from "@/helpers/routeGuardMode";
// Per-operation permissions (audit row 9.4). ROUTE_PERMISSION_ENFORCE decides report vs enforce; default report.
// Was "virtual_numbers.access.VIRTUAL_NUMBER.action", a path no seeded tree has; the trees and the website use this one.
const NUMBERS = "virtual_numbers.action";
const shadow = routeGuardMode("numbers");

const didRoute = express.Router();

/* Records successful admin changes on this router (audit row 9.10). */
didRoute.use(AuditTrail(NUMBER_RULES));
const { billingDetails } = new DidwwControllerOwn() as unknown as IDIDWW;

const {
    list,
    countryList,
    cityList,
    groupList,
    regionList,
    owned,
    groupTypes,
    areaList,
    createOrder,
    AvailableDidNumbers,
    AvailableSingleDid,
    deleteDIDNumber,
    buyFreeVirtualNumber,
} = new DidwwController() as unknown as IDIDWW;

const {
    purchase,
    insert,
    callbackurl,
    assignNumbers,
    callForwarding,
    assignDid,
    assignToIvr,
    releaseDid,
    removeAssignedDid,
    removeForwardCallAction,
    setDefaultDid,
    buyVirtualDid,
    getUserAssignedDid,
    completeDidProcess,
    getDidNumbersCount,
    didCountryV2,
    releasedNumberListing,
    update,
    pendingRelease,
    undoRelease,
} = new DidController() as unknown as {
    pendingRelease: Function;
    undoRelease: Function;
    update: Function;
    purchase: Function;
    insert: Function;
    callbackurl: Function;
    assignNumbers: Function;
    callForwarding: Function;
    assignDid: Function;
    assignToIvr: Function;
    purchaseNumberForIVR: Function;
    releaseDid: Function;
    removeAssignedDid: Function;
    removeForwardCallAction: Function;
    setDefaultDid: Function;
    buyVirtualDid: Function;
    completeDidProcess: Function;
    getUserAssignedDid: Function;
    getDidNumbersCount: Function;
    didCountryV2: Function;
    releasedNumberListing: Function;
};

//need to comment out the below lines if you want to use the DidwwController instead of DidController
didRoute.get("/list", catchErrors(list));
didRoute.get("/group-types", catchErrors(groupTypes));
didRoute.get("/country-list", catchErrors(countryList));
didRoute.post("/country-list-V2", catchErrors(didCountryV2));
didRoute.post("/region-list", catchErrors(regionList));
didRoute.get("/city-list", catchErrors(cityList));
didRoute.get("/area-list", catchErrors(areaList));
didRoute.get("/owned-list", catchErrors(owned));
didRoute.get("/prefixes", catchErrors(groupList));
didRoute.get("/available", catchErrors(AvailableDidNumbers));
didRoute.get("/available-did", catchErrors(AvailableSingleDid));
didRoute.post("/create-order", auth, RequirePermission(`${NUMBERS}.buy`, shadow), catchErrors(createOrder));
didRoute.delete("/delete-did/:did_number", auth, RequirePermission(`${NUMBERS}.release`, shadow), catchErrors(deleteDIDNumber));
didRoute.post("/buy-trial", auth, catchErrors(buyFreeVirtualNumber));
// Uncomment the below lines if you want to use the DidController instead of DidwwController

/* Sign-up number purchase: the token the sign-up handed back is required and
   the body must name that token's own user and company (SignupTokenAuth). */
didRoute.post("/buy-virtual-did", RateLimit, signupPurchaseAuth, catchErrors(buyVirtualDid));
/* Numbers from our own shelf (built 11 Sep 2026 as dist-only JavaScript; ported
   into source 14 Sep). `available` is deliberately open: sign-up has no token
   yet, and it only reads. `hold` and `claim` are rate-limited. */
didRoute.get("/inventory/options", catchErrors(DidInventoryController.options));
didRoute.get("/inventory/available", catchErrors(DidInventoryController.available));
didRoute.post("/inventory/available", catchErrors(DidInventoryController.available));
didRoute.post("/inventory/hold", RateLimit, catchErrors(DidInventoryController.hold));
didRoute.post("/inventory/release", catchErrors(DidInventoryController.release));
didRoute.post("/inventory/claim", RateLimit, catchErrors(DidInventoryController.claim));
/* Places a real carrier order: login required, own company only. */
didRoute.post("/complete-did-process", RateLimit, auth, ownCompanyDidProcess, catchErrors(completeDidProcess));
didRoute.post("/assign-number", auth, RequirePermission(`${NUMBERS}.assign_number`, shadow), catchErrors(assignNumbers));

didRoute.post("/assign-did/:uuid", auth, RequirePermission(`${NUMBERS}.assign_number`, shadow), catchErrors(assignDid));
didRoute.post("/remove-assign-did", auth, RequirePermission(`${NUMBERS}.assign_number`, shadow), catchErrors(removeAssignedDid));
didRoute.post("/remove-forward-call-actions", auth, RequirePermission(`${NUMBERS}.remove_forwarding`, shadow), catchErrors(removeForwardCallAction));
didRoute.post("/set-default-did", auth, catchErrors(setDefaultDid));
didRoute.post("/assign-to-ivr", auth, RequirePermission(`${NUMBERS}.set_forwarding`, shadow), catchErrors(assignToIvr));
didRoute.get("/release-forwarding/:did_number", auth, RequirePermission(`${NUMBERS}.remove_forwarding`, shadow), catchErrors(releaseDid));
/* 30-day cooling-off after Release (audit row 1.12): what is waiting, and Undo. */
didRoute.get("/pending-release", auth, catchErrors(pendingRelease));
didRoute.post("/undo-release/:uuid", auth, RequirePermission(`${NUMBERS}.release`, shadow), catchErrors(undoRelease));

didRoute.post("/purchase", auth, catchErrors(purchase));
didRoute.post("/insert", auth, catchErrors(insert));
didRoute.post("/call-forwarding", auth, RequirePermission(`${NUMBERS}.set_forwarding`, shadow), catchErrors(callForwarding));
didRoute.get("/callbackurl", catchErrors(callbackurl));
didRoute.post("/user-assigned", auth, catchErrors(getUserAssignedDid));

didRoute.get("/numbers", auth, catchErrors(getDidNumbersCount));
didRoute.get("/released-number-listing", auth, validateQuery(releasedNumberListingValidator), catchErrors(releasedNumberListing));
didRoute.post("/billing-details", auth, catchErrors(billingDetails)); // duplicate route to get billing details for dids

// Rename a number. DidController.update has always existed and written the
// did_name column; it was simply never bound, so every "Name" the numbers
// screens sent was dropped. PATCH keeps a durable label in the column instead
// of the call-handling blob, so it survives Remove forwarding and Release.
// Kept last so its "/:uuid" cannot shadow the literal paths above.
didRoute.patch("/:uuid", auth, RequirePermission(`${NUMBERS}.update_forwarding`, shadow), catchErrors(update));

export default didRoute;
