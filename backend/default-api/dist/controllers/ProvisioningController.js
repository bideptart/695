"use strict";
/* GET /prov/<file>  — a desk phone fetching its settings.
 *
 * No session, no JSON: the caller is a handset speaking HTTP Basic. The
 * answer is the vendor's file format, or 401 with a challenge, or 404. */
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const ProvisioningService_1 = __importDefault(require("../services/ProvisioningService"));
const clientIp = (req) => {
    var _a, _b;
    const fwd = String((_a = req.headers["x-forwarded-for"]) !== null && _a !== void 0 ? _a : "").split(",")[0].trim();
    return fwd || String((_b = req.ip) !== null && _b !== void 0 ? _b : "");
};
class ProvisioningController {
    constructor() {
        this.file = (req, res) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            const outcome = yield ProvisioningService_1.default.serve(req.path, req.headers.authorization, {
                userAgent: String((_a = req.headers["user-agent"]) !== null && _a !== void 0 ? _a : ""),
                ip: clientIp(req),
            });
            res.setHeader("Cache-Control", "no-store");
            if (outcome.status === 401) {
                res.setHeader("WWW-Authenticate", 'Basic realm="provisioning"');
                return res.status(401).type("text/plain").send("Unauthorized");
            }
            if (outcome.status === 404) {
                return res.status(404).type("text/plain").send("Not found");
            }
            console.log(`[provisioning] served ${req.path} to ${(_b = outcome.mac) !== null && _b !== void 0 ? _b : "common"} from ${clientIp(req)} (${String((_c = req.headers["user-agent"]) !== null && _c !== void 0 ? _c : "").slice(0, 60)})`);
            res.setHeader("Content-Type", outcome.contentType);
            return res.status(200).send(outcome.body);
        });
    }
}
exports.default = ProvisioningController;
