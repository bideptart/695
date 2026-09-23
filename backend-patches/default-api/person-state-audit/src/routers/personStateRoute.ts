import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import auth from "../middlewares/AuthMiddleware";
import { RequireAdminRole } from "@/middlewares/RoleGuard";
import { IRequest } from "@/interfaces/IRequest";
import PersonStateController from "@/controllers/PersonStateController";
import { RequireInScope } from "@/middlewares/PermissionGuard";
import { AuditTrail, PEOPLE_RULES } from "@/middlewares/AuditTrail";

/* Mounted at /api/person (app.ts). Suspend and reactivate carry the same
   route-level gate as delete / list-deleted / restore; the per-target rules
   (never yourself, never the owner) run inside the service. Neither has a
   tree key (there is no "suspend" box), so only the scope question is asked:
   is that person inside the caller's admin scope? */
const personStateRoute = express.Router();

/* Lane M, 20 Sep 2026: the three verbs below are things one administrator does
   to ANOTHER person's account, and until now none of them left a record. Eight
   other routers in this service mount this middleware; this one did not, so
   suspending a colleague, switching them back on, or ending every session they
   have, was invisible afterwards.

   One rule for this router was already written and had never fired:
   PEOPLE_RULES carries a `/sign-out/:uuid` entry, whose path matcher is an
   exact match on the express route path, so it would have matched this
   router's route precisely — it was simply mounted on userRoute, which has no
   such route. `people.sign-out` had zero rows in company_audit_logs.

   Mounted BEFORE the routes, which the middleware's own comment requires: it
   attaches a finish listener to every request and decides what to record only
   once the response is done. Refusals record nothing, because it only records
   2xx. The two `/state` routes are reads, polled by the People screen, and
   deliberately have no rule. */
personStateRoute.use(AuditTrail(PEOPLE_RULES));

const Main = new PersonStateController();

const SCOPE_TARGET = (req: IRequest) => req.params?.uuid;
personStateRoute.post("/suspend/:uuid", auth, RequireAdminRole, RequireInScope("person.suspend", SCOPE_TARGET), catchErrors(Main.suspend));
personStateRoute.post("/reactivate/:uuid", auth, RequireAdminRole, RequireInScope("person.reactivate", SCOPE_TARGET), catchErrors(Main.reactivate));
/* People module (10 Sep 2026): end every session of one person. Administrators, in scope. */
personStateRoute.post("/sign-out/:uuid", auth, RequireAdminRole, RequireInScope("person.signout", SCOPE_TARGET), catchErrors(Main.signOut));
personStateRoute.post("/state/:uuid", auth, catchErrors(Main.state));
personStateRoute.post("/state", auth, catchErrors(Main.states));

export default personStateRoute;
