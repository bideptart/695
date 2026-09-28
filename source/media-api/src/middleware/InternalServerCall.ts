import { Request, Response, NextFunction } from "express";

/* Who is allowed to reach media-api at all.
 *
 * media-api carries NO user identity: default-api calls it over loopback with
 * no Authorization header (see default-api services/MediaApiService.js, which
 * builds `http://localhost:${MEDIA_PORT}/api/v1/...` and attaches none), so the
 * per-file "may this person hear THIS file" decision cannot live here. It lives
 * in default-api's mediaRoute - RequirePermission
 * "reports.action.call_recording_listen" plus the company-ownership check on the
 * uuid in the path - and is proven working. This gate's whole job is therefore
 * narrower and absolute: let ONLY the internal caller in, so that default-api's
 * authorisation is the only way a recording is ever served.
 *
 * Why this was rewritten (P0-5, 19-20 September 2026)
 * ---------------------------------------------------
 * The previous version trusted `req.hostname`, which express derives from the
 * client-supplied Host header. Anyone who could reach the port needed only
 * `Host: localhost` to pass it. Proven on 181 (104.194.8.181) on 20 Sep: a
 * request arriving on a NON-loopback source address carrying `Host: localhost`
 * returned 200 and a presigned Wasabi URL, while the same request with
 * `Host: evil.example` returned 403 - so the header, not the caller, was the
 * gate.
 *
 * The fix reads the REAL peer of the TCP connection, which the client cannot
 * forge. `trust proxy` and X-Forwarded-For are deliberately NOT consulted:
 * nothing proxies media-api (nginx -T on 181 proxies :3005 zero times, control
 * :3000 = 4), so believing a forwarding header here would re-open the same hole
 * in a new spelling.
 *
 * LOOPBACK ONLY, and that is a deliberate narrowing of an earlier draft
 * ---------------------------------------------------------------------
 * An earlier version of this fix also admitted 10/8, 172.16/12 and 192.168/16.
 * That was wrong. The iptables chain MCM-APP-PORTS on 181 already DROPs new
 * connections to 3005 from the internet but PERMITS 172.16/12 - which is where
 * this box's docker bridges live, including two third-party containers. So
 * admitting the private ranges would have closed the case the firewall already
 * closes and left open the case it does not.
 *
 * Nothing legitimate is lost. Twelve days of media-api's own request log
 * (2026-09-09..2026-09-20, ~41,000 requests) show every request that SUCCEEDED
 * arriving as `localhost:3005` or `127.0.0.1:3005`; every other Host value in
 * those logs was an internet scanner or a deliberate probe and was already
 * refused 403. default-api and chat-api are both configured for loopback, and
 * FreeSWITCH and LiveKit run on the docker `host` network, so they would reach
 * this service as loopback too.
 *
 * Refusals are logged once per distinct peer per 10 minutes, so a legitimate
 * caller broken by this change shows up in `pm2 logs media-api` within seconds
 * instead of failing silently inside a phone call.
 */

/* Loopback only: ::1, 127.0.0.0/8, and their IPv4-mapped IPv6 spellings.
   Anchored, so a public address merely containing "127." cannot match. */
const INTERNAL_PEER = /^(?:::1|(?:::ffff:)?127\.\d{1,3}\.\d{1,3}\.\d{1,3})$/;

const REFUSAL_LOG_WINDOW_MS = 10 * 60 * 1000;
const MAX_TRACKED_PEERS = 256;
const refusedPeerSeenAt = new Map<string, number>();

const logRefusal = (peer: string, req: Request): void => {
    try {
        const now = Date.now();
        if (now - (refusedPeerSeenAt.get(peer) || 0) < REFUSAL_LOG_WINDOW_MS) return;
        if (refusedPeerSeenAt.size > MAX_TRACKED_PEERS) refusedPeerSeenAt.clear();
        refusedPeerSeenAt.set(peer, now);
        console.warn(
            `MCM_MEDIA_PEER_GATE_V1 refused peer=${peer || "<none>"}` +
                ` host=${String(req?.headers?.host || "<none>")}` +
                ` url=${String(req?.originalUrl || req?.url || "<none>")}`
        );
    } catch (e) {
        /* logging must never be able to refuse or admit a request */
    }
};

const InternalServerCall = (req: Request, res: Response, next: NextFunction) => {
    const peer = String(req.socket?.remoteAddress || "").trim();

    if (peer && INTERNAL_PEER.test(peer)) {
        next();
    } else {
        logRefusal(peer, req);
        return res.status(403).json({
            error: {
                message: "Access forbidden: requests only allowed from internal server",
            },
        });
    }
};

export default InternalServerCall;
