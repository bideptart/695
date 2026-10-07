"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const DidwwController_1 = __importDefault(require("../controllers/DID/DidwwController"));
const DidController_1 = __importDefault(require("../controllers/DID/DidController"));
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const validator_1 = require("../middlewares/validator");
const DIDValidator_1 = require("../validators/DIDValidator");
const DidwwControllerOwn_1 = __importDefault(require("../controllers/DID/DidwwControllerOwn"));
const DidInventoryController_1 = __importDefault(require("../controllers/DID/DidInventoryController"));
const RateLimit_1 = require("../middlewares/RateLimit");
const SignupTokenAuth_1 = require("../middlewares/SignupTokenAuth");
const AuditTrail_1 = require("../middlewares/AuditTrail");
const PermissionGuard_1 = require("../middlewares/PermissionGuard");
/* Per-operation permissions (audit row 9.4), in shadow mode: the guard logs
   "would have refused" and lets the call through. Switch to enforce by
   dropping `shadow` once a week of logs shows no surprises. */
const NUMBERS = "virtual_numbers.access.VIRTUAL_NUMBER.action";
const shadow = { mode: "report" };
const didRoute = express_1.default.Router();
/* Records successful admin changes on this router (audit row 9.10). */
didRoute.use((0, AuditTrail_1.AuditTrail)(AuditTrail_1.NUMBER_RULES));
/*MCM_NUMBERS_ROUND3_V1*/
/* RELEASING a number, and bringing one back, need the permission the role
   editor shows for it. The guards that were here asked for a key no role tree
   has (`virtual_numbers.access.VIRTUAL_NUMBER.action.release`) and only ever
   logged, so any signed-in member could release the company's numbers with a
   hand-made request. The key the saved trees carry is
   `virtual_numbers.action.release`, and it follows PERMISSION_ENFORCE like the
   fax routes do. It is asked for a call number and a fax line alike: either
   way the number is taken off the whole company. If an administrator who
   should be able to release is refused, NUMBER_RELEASE_PERMISSION_MODE=report
   in .env (and a restart) turns these - and only these - back into log lines
   until the role is put right. */
const numberReleaseGuardMode = String(process.env.NUMBER_RELEASE_PERMISSION_MODE || "").trim().toLowerCase() === "report" ? { mode: "report" } : {};
const canReleaseNumbers = (0, PermissionGuard_1.RequirePermission)("virtual_numbers.action.release", numberReleaseGuardMode);
/*MCM_NUMBERS_ROUND3_V1*/
/* CLOSING DATA EXPOSURE (helpers/exposureStore):
     retired            a route nothing calls any more answers 410 and reads
                        nothing: the legacy order route (it charged the amount
                        the browser sent), the route that ordered a number when
                        the BODY said the payment had succeeded, and the two
                        that answered the carrier account's whole list of
                        numbers - every company's - to anybody at all
     aSessionOrSignup   holding, letting go of and claiming a number from the
                        platform's own stock asked for no sign-in: anybody
                        could mark the whole stock held, or sold to a company
                        of their choosing. A session, or the token the sign-up
                        handed back; and a claim is for the caller's own
                        company, whatever the body says. Reading what is in
                        stock stays open: sign-up has no token yet. */
const exposureStore = require("../helpers/exposureStore");
const aSessionOrSignup = exposureStore.sessionOrSignupToken;
const { billingDetails } = new DidwwControllerOwn_1.default();
const { list, countryList, cityList, groupList, regionList, owned, groupTypes, areaList, createOrder, AvailableDidNumbers, AvailableSingleDid, deleteDIDNumber, buyFreeVirtualNumber, } = new DidwwController_1.default();
const { purchase, insert, callbackurl, assignNumbers, callForwarding, assignDid, assignToIvr, releaseDid, removeAssignedDid, removeForwardCallAction, setDefaultDid, buyVirtualDid, getUserAssignedDid, completeDidProcess, getDidNumbersCount, didCountryV2, releasedNumberListing, update, pendingRelease, undoRelease, } = new DidController_1.default();
//need to comment out the below lines if you want to use the DidwwController instead of DidController
didRoute.get("/list", exposureStore.retired());
didRoute.get("/group-types", (0, responseHelper_1.catchErrors)(groupTypes));
didRoute.get("/country-list", (0, responseHelper_1.catchErrors)(countryList));
didRoute.post("/country-list-V2", (0, responseHelper_1.catchErrors)(didCountryV2));
didRoute.post("/region-list", (0, responseHelper_1.catchErrors)(regionList));
didRoute.get("/city-list", (0, responseHelper_1.catchErrors)(cityList));
didRoute.get("/area-list", (0, responseHelper_1.catchErrors)(areaList));
didRoute.get("/owned-list", exposureStore.retired());
didRoute.get("/prefixes", (0, responseHelper_1.catchErrors)(groupList));
didRoute.get("/available", (0, responseHelper_1.catchErrors)(AvailableDidNumbers));
didRoute.get("/available-did", (0, responseHelper_1.catchErrors)(AvailableSingleDid));
didRoute.post("/create-order", AuthMiddleware_1.default, exposureStore.retired("Numbers are bought with POST /api/didw/create-order."));
didRoute.delete("/delete-did/:did_number", AuthMiddleware_1.default, canReleaseNumbers, (0, responseHelper_1.catchErrors)(deleteDIDNumber));
didRoute.post("/buy-trial", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(buyFreeVirtualNumber));
// Uncomment the below lines if you want to use the DidController instead of DidwwController
/* Sign-up number purchase: the token the sign-up handed back is required and
   the body must name that token's own user and company (SignupTokenAuth). */
didRoute.post("/buy-virtual-did", RateLimit_1.RateLimit, SignupTokenAuth_1.signupPurchaseAuth, (0, responseHelper_1.catchErrors)(buyVirtualDid));
/* Numbers from our own shelf (built 11 Sep 2026 as dist-only JavaScript; ported
   into source 14 Sep). `available` is deliberately open: sign-up has no token
   yet, and it only reads. `hold` and `claim` are rate-limited. */
didRoute.get("/inventory/options", (0, responseHelper_1.catchErrors)(DidInventoryController_1.default.options));
didRoute.get("/inventory/available", (0, responseHelper_1.catchErrors)(DidInventoryController_1.default.available));
didRoute.post("/inventory/available", (0, responseHelper_1.catchErrors)(DidInventoryController_1.default.available));
didRoute.post("/inventory/hold", RateLimit_1.RateLimit, aSessionOrSignup, (0, responseHelper_1.catchErrors)(DidInventoryController_1.default.hold));
didRoute.post("/inventory/release", aSessionOrSignup, (0, responseHelper_1.catchErrors)(DidInventoryController_1.default.release));
didRoute.post("/inventory/claim", RateLimit_1.RateLimit, aSessionOrSignup, exposureStore.ownCompanyOnly, (0, responseHelper_1.catchErrors)(DidInventoryController_1.default.claim));
/* Places a real carrier order: login required, own company only. */
didRoute.post("/complete-did-process", RateLimit_1.RateLimit, AuthMiddleware_1.default, exposureStore.retired("A number is ordered when its payment is confirmed; nothing more needs to be sent."));
didRoute.post("/assign-number", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)(`${NUMBERS}.assign_number`, shadow), (0, responseHelper_1.catchErrors)(assignNumbers));
didRoute.post("/assign-did/:uuid", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)(`${NUMBERS}.assign_number`, shadow), (0, responseHelper_1.catchErrors)(assignDid));
didRoute.post("/remove-assign-did", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)(`${NUMBERS}.assign_number`, shadow), (0, responseHelper_1.catchErrors)(removeAssignedDid));
didRoute.post("/remove-forward-call-actions", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)(`${NUMBERS}.remove_forwarding`, shadow), (0, responseHelper_1.catchErrors)(removeForwardCallAction));
didRoute.post("/set-default-did", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(setDefaultDid));
didRoute.post("/assign-to-ivr", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)(`${NUMBERS}.set_forwarding`, shadow), (0, responseHelper_1.catchErrors)(assignToIvr));
didRoute.get("/release-forwarding/:did_number", AuthMiddleware_1.default, canReleaseNumbers, (0, responseHelper_1.catchErrors)(releaseDid));
/* 30-day cooling-off after Release (audit row 1.12): what is waiting, and Undo. */
didRoute.get("/pending-release", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(pendingRelease));
didRoute.post("/undo-release/:uuid", AuthMiddleware_1.default, canReleaseNumbers, (0, responseHelper_1.catchErrors)(undoRelease));
didRoute.post("/purchase", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(purchase));
didRoute.post("/insert", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(insert));
didRoute.post("/call-forwarding", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)(`${NUMBERS}.set_forwarding`, shadow), (0, responseHelper_1.catchErrors)(callForwarding));
didRoute.get("/callbackurl", (0, responseHelper_1.catchErrors)(callbackurl));
didRoute.post("/user-assigned", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(getUserAssignedDid));
didRoute.get("/numbers", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(getDidNumbersCount));
didRoute.get("/released-number-listing", AuthMiddleware_1.default, (0, validator_1.validateQuery)(DIDValidator_1.releasedNumberListingValidator), (0, responseHelper_1.catchErrors)(releasedNumberListing));
didRoute.post("/billing-details", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(billingDetails)); // duplicate route to get billing details for dids
// Rename a number. DidController.update has always existed and written the
// did_name column; it was simply never bound, so every "Name" the numbers
// screens sent was dropped. PATCH keeps a durable label in the column instead
// of the call-handling blob, so it survives Remove forwarding and Release.
// Kept last so its "/:uuid" cannot shadow the literal paths above.
didRoute.patch("/:uuid", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)(`${NUMBERS}.update_forwarding`, shadow), (0, responseHelper_1.catchErrors)(update));
exports.default = didRoute;
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
