"use strict";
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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const LogController_1 = __importDefault(require("../controllers/log/LogController"));
const RateLimit_1 = require("../middlewares/RateLimit");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const logRoute = express_1.default.Router();
const Main = new LogController_1.default();
logRoute.get("/", AuthMiddleware_1.default, RateLimit_1.RateLimit, (0, responseHelper_1.catchErrors)(Main.view));
logRoute.get("/file", AuthMiddleware_1.default, RateLimit_1.RateLimit, (0, responseHelper_1.catchErrors)(Main.list));
logRoute.get("/:filename", AuthMiddleware_1.default, RateLimit_1.RateLimit, (0, responseHelper_1.catchErrors)(Main.fileDetail));
exports.default = logRoute;
