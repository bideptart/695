"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const DidwwControllerOwn_1 = __importDefault(require("../controllers/DID/DidwwControllerOwn"));
const RateLimit_1 = require("../middlewares/RateLimit");
/*MCM_NUMBERS_ROUND3_V1*/
/* The 30-day release had no permission in front of it at all. It asks for the
   same one as the Release route in routers/didRoute.js, with the same switch
   (NUMBER_RELEASE_PERMISSION_MODE=report). */
const PermissionGuard_1 = require("../middlewares/PermissionGuard");
const numberReleaseGuardMode = String(process.env.NUMBER_RELEASE_PERMISSION_MODE || "").trim().toLowerCase() === "report" ? { mode: "report" } : {};
const canReleaseNumbers = (0, PermissionGuard_1.RequirePermission)("virtual_numbers.action.release", numberReleaseGuardMode);
/*MCM_NUMBERS_ROUND3_V1*/
/* CLOSING DATA EXPOSURE (helpers/exposureStore). Reserving a number at the
   carrier asked for no sign-in; it asks now for a session or the token the
   sign-up handed back - the two things the pages that reserve always hold. The
   test route that placed a carrier order, and the two that answered the
   carrier account's own list of numbers, are retired: nothing calls them. */
const exposureStore = require("../helpers/exposureStore");
const didRoute = express_1.default.Router();
const { list, countryList, cityList, groupList, regionList, prefixList, owned, groupTypes, areaList, createOrder, createOrderNEW, AvailableDidNumbers, AvailableSingleDid, deleteDIDNumber, buyFreeVirtualNumber, reservation, reservationQuantity, callBack, viewLogs, billingDetails } = new DidwwControllerOwn_1.default();
/* Included-number entitlement (AG1.2, live since 7 Sep 2026; ported into source 14 Sep). */
const { claimIncludedNumber, getNumberEntitlement } = new DidwwControllerOwn_1.default();
didRoute.post("/list", exposureStore.retired());
didRoute.post("/entitlement", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(getNumberEntitlement));
didRoute.post("/claim-included", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(claimIncludedNumber));
didRoute.get("/group-types", (0, responseHelper_1.catchErrors)(groupTypes)); //used
didRoute.get("/country-list", (0, responseHelper_1.catchErrors)(countryList)); //used
//state list
didRoute.post("/region-list", (0, responseHelper_1.catchErrors)(regionList)); //used
didRoute.post("/nanpa/prefix", (0, responseHelper_1.catchErrors)(prefixList)); //used
didRoute.post("/group", (0, responseHelper_1.catchErrors)(groupList)); //used
didRoute.post("/available", (0, responseHelper_1.catchErrors)(AvailableDidNumbers)); //used
didRoute.post("/reservation/general", exposureStore.sessionOrSignupToken, (0, responseHelper_1.catchErrors)(reservation)); //used
didRoute.post("/reservation/quantity", exposureStore.sessionOrSignupToken, (0, responseHelper_1.catchErrors)(reservationQuantity)); //used
didRoute.post("/order", exposureStore.retired("Numbers are bought with POST /api/didw/create-order."));
didRoute.post("/create-order", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(createOrder)); //used
didRoute.get("/city-list", (0, responseHelper_1.catchErrors)(cityList));
didRoute.get("/area-list", (0, responseHelper_1.catchErrors)(areaList));
didRoute.get("/owned-list", exposureStore.retired());
didRoute.get("/available-did", (0, responseHelper_1.catchErrors)(AvailableSingleDid));
didRoute.delete("/delete-did/:did_number", AuthMiddleware_1.default, canReleaseNumbers, (0, responseHelper_1.catchErrors)(deleteDIDNumber));
didRoute.post("/buy-trial", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(buyFreeVirtualNumber));
didRoute.post("/callback", (0, responseHelper_1.catchErrors)(callBack));
didRoute.get("/logs", RateLimit_1.RateLimit, (0, responseHelper_1.catchErrors)(viewLogs));
didRoute.post("/billing-details", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(billingDetails));
exports.default = didRoute;
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
