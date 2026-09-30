"use strict";
/* One recorded administrative action.
 *
 * `actor_uuid` is who really sent the request; `acting_for_uuid` is who they
 * were acting as, when they were acting as somebody. Keeping them apart is the
 * whole point - an audit log that lets impersonation overwrite the actor is a
 * log that lies in exactly the case you most need it.
 */
Object.defineProperty(exports, "__esModule", { value: true });
