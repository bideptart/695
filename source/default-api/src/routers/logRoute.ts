/* Server logs. Every route here is behind authentication.
 *
 * They were not. All three served whatever the log directory held to anybody
 * who asked - around 1.4MB of it, including request payloads. The rate limit
 * was the only thing in front of them, and a rate limit is not an access
 * control: it slows down how fast a stranger reads your logs, it does not stop
 * them.
 *
 * auth goes BEFORE RateLimit so an unauthenticated caller is refused without
 * consuming anybody's quota, and both are kept. They do different jobs - auth
 * stops strangers, the rate limit stops a signed-in account pulling every file
 * in a loop. The emergency fix applied to the compiled code on the server
 * replaced RateLimit rather than adding to it; this restores both.
 */

import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import LogController from "@/controllers/log/LogController";
import { RateLimit } from "@/middlewares/RateLimit";
import auth from "@/middlewares/AuthMiddleware";
const logRoute = express.Router();

const Main = new LogController();

logRoute.get("/", auth, RateLimit, catchErrors(Main.view));
logRoute.get("/file", auth, RateLimit, catchErrors(Main.list));
logRoute.get("/:filename", auth, RateLimit, catchErrors(Main.fileDetail));

export default logRoute;
