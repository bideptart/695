/* GET /prov/<file>  — a desk phone fetching its settings.
 *
 * No session, no JSON: the caller is a handset speaking HTTP Basic. The
 * answer is the vendor's file format, or 401 with a challenge, or 404. */

import { Request, Response } from "express";
import ProvisioningService from "../services/ProvisioningService";

const clientIp = (req: Request): string => {
    const fwd = String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim();
    return fwd || String(req.ip ?? "");
};

export default class ProvisioningController {
    public file = async (req: Request, res: Response) => {
        const outcome = await ProvisioningService.serve(req.path, req.headers.authorization, {
            userAgent: String(req.headers["user-agent"] ?? ""),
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
        console.log(`[provisioning] served ${req.path} to ${outcome.mac ?? "common"} from ${clientIp(req)} (${String(req.headers["user-agent"] ?? "").slice(0, 60)})`);
        res.setHeader("Content-Type", outcome.contentType);
        return res.status(200).send(outcome.body);
    };
}
