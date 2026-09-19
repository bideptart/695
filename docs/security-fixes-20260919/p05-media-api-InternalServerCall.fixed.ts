import { Request, Response, NextFunction } from "express";

/* Who is allowed to reach media-api at all.
 *
 * media-api carries NO user identity: default-api calls it over loopback with
 * no Authorization header (see default-api services/MediaApiService.callMediaApi),
 * so the per-recording "may this person hear THIS file" decision cannot live
 * here - it lives in default-api's mediaRoute (RequirePermission
 * "reports.action.call_recording_listen" + the company-ownership check on the
 * uuid in the path). This gate's whole job is therefore narrower and absolute:
 * let ONLY the internal caller in, so that default-api's authorisation is the
 * only way a recording is ever served.
 *
 * Why this was rewritten (P0-5 / 19 Sep 2026)
 * -------------------------------------------
 * The previous version trusted `req.hostname`, which is derived from the
 * client-supplied Host header. An attacker who can reach the port needs only
 * `Host: localhost` to pass it - proven on 181, a no-auth
 * `GET /api/v1/<company>/recording/<file>.mp3 Host: localhost` returned 200
 * with a presigned URL to the audio. Today the port is not externally
 * reachable (loopback bind + firewall DROP on 3005 + not proxied by nginx), so
 * this is defence-in-depth, not a live breach; but the gate must not be the
 * thing that fails the day the port is exposed, and a spoofable header is not a
 * gate.
 *
 * The fix reads the REAL peer of the TCP connection (`req.socket.remoteAddress`),
 * which the client cannot forge, and admits only loopback and the private
 * ranges the platform actually uses. `trust proxy` is deliberately NOT relied
 * on: there is no reverse proxy in front of media-api, so X-Forwarded-For must
 * never be believed here.
 */

/* Loopback (v4 + v6, incl. IPv4-mapped) and RFC1918 / the platform's 10.0.x
   internal ranges. Kept as anchored regexes so a substring like "10.0.20" in a
   public address cannot match. */
const INTERNAL_IP =
    /^(?:::1|::ffff:127\.\d{1,3}\.\d{1,3}\.\d{1,3}|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|(?:::ffff:)?10\.\d{1,3}\.\d{1,3}\.\d{1,3}|(?:::ffff:)?172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|(?:::ffff:)?192\.168\.\d{1,3}\.\d{1,3})$/;

const InternalServerCall = (req: Request, res: Response, next: NextFunction) => {
    const peer = String(req.socket?.remoteAddress || "").trim();

    if (peer && INTERNAL_IP.test(peer)) {
        return next();
    }

    return res.status(403).json({
        error: {
            message: "Access forbidden: requests only allowed from internal server",
        },
    });
};

export default InternalServerCall;
