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
const didRoute = express_1.default.Router();
const { list, countryList, cityList, groupList, regionList, prefixList, owned, groupTypes, areaList, createOrder, createOrderNEW, AvailableDidNumbers, AvailableSingleDid, deleteDIDNumber, buyFreeVirtualNumber, reservation, reservationQuantity, callBack, viewLogs, billingDetails, claimIncludedNumber, getNumberEntitlement } = new DidwwControllerOwn_1.default();
// AG1.2 Step 1 (2026-09-07): per-seat included-number entitlement.
// Both auth-gated — claiming spends a real allowance and places a real carrier
// order, and the entitlement read exposes another seat's state if left open.
didRoute.post("/entitlement", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(getNumberEntitlement));
didRoute.post("/claim-included", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(claimIncludedNumber));
didRoute.post("/list", (0, responseHelper_1.catchErrors)(list));
didRoute.get("/group-types", (0, responseHelper_1.catchErrors)(groupTypes)); //used
didRoute.get("/country-list", (0, responseHelper_1.catchErrors)(countryList)); //used
//state list
didRoute.post("/region-list", (0, responseHelper_1.catchErrors)(regionList)); //used
didRoute.post("/nanpa/prefix", (0, responseHelper_1.catchErrors)(prefixList)); //used
didRoute.post("/group", (0, responseHelper_1.catchErrors)(groupList)); //used
didRoute.post("/available", (0, responseHelper_1.catchErrors)(AvailableDidNumbers)); //used
// AG1.2 P2 2026-09-04: auth added. Before the B1 fix these 404'd upstream and were
// harmless. Now that reservation/general really does create carrier reservations,
// leaving it open would let anyone hold real inventory and burn through the
// carrier's undocumented reservation limits - the exact cooldown/ban risk we are
// trying to avoid. create-order below already required auth; these now match.
didRoute.post("/reservation/general", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(reservation)); //used
didRoute.post("/reservation/quantity", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(reservationQuantity)); //used
// AG1.2 P1 (row B8) 2026-09-04: was UNAUTHENTICATED and reaches carrier order
// placement. Inert today only because it posts to a base URL that 404s - the B1
// native rewrite would arm it. Auth added; also still blocked at nginx.
didRoute.post("/order", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(createOrderNEW)); //used for testing
didRoute.post("/create-order", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(createOrder)); //used
didRoute.get("/city-list", (0, responseHelper_1.catchErrors)(cityList));
didRoute.get("/area-list", (0, responseHelper_1.catchErrors)(areaList));
didRoute.get("/owned-list", (0, responseHelper_1.catchErrors)(owned));
didRoute.get("/available-did", (0, responseHelper_1.catchErrors)(AvailableSingleDid));
didRoute.delete("/delete-did/:did_number", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(deleteDIDNumber));
didRoute.post("/buy-trial", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(buyFreeVirtualNumber));
didRoute.post("/callback", (0, responseHelper_1.catchErrors)(callBack));
didRoute.get("/logs", RateLimit_1.RateLimit, (0, responseHelper_1.catchErrors)(viewLogs));
didRoute.post("/billing-details", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(billingDetails));
exports.default = didRoute;
