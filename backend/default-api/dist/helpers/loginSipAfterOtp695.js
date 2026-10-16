"use strict";
/* MCM_LOGIN_SIP_AFTER_OTP_V1
 *
 * Calling credentials only after the e-mail code (default-api dist helper,
 * installed as helpers/loginSipAfterOtp695.js by apply-login-sip-after-otp.sh).
 *
 * The SIP secret FreeSWITCH checks is the person's bcrypt password hash
 * (fs-directory-manager hands it to the directory; Kamailio does not
 * authenticate). So `sip_credentials` and any `password` field are as good as
 * a registered phone, and must not leave the server before the second factor.
 *
 *   loginStepPayload(payload)    the answer to POST /api/login (step 1). No
 *                                session in it (no token) -> no sip_credentials.
 *                                A trusted device that got its session here keeps
 *                                them. Never any `password` outside
 *                                sip_credentials.
 *   withoutPasswordHashes(p)     any other sign-in answer (verify-otp, Google):
 *                                every `password` key removed except the SIP
 *                                secret inside sip_credentials.
 *   retiredRoute(req, res)       410 for /api/login/crm and /api/registeration.
 *   noSipForRestrictedSession    GET /api/user/info for a PLAN_RENEW session (the
 *                                one /api/login hands an expired company's admin
 *                                BEFORE the code): the answer loses
 *                                sip_credentials. Every other session is untouched.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.MARKER = "MCM_LOGIN_SIP_AFTER_OTP_V1";

/* A plain copy: Sequelize rows and dates become what res.json would have sent. */
function plain(value) {
    if (value === undefined) {
        return value;
    }
    try {
        return JSON.parse(JSON.stringify(value));
    }
    catch (error) {
        return value;
    }
}

function dropPasswords(node, insideSip) {
    if (Array.isArray(node)) {
        for (const item of node) {
            dropPasswords(item, insideSip);
        }
        return node;
    }
    if (node && typeof node === "object") {
        for (const key of Object.keys(node)) {
            if (key === "password" && !insideSip) {
                delete node[key];
                continue;
            }
            dropPasswords(node[key], insideSip || key === "sip_credentials");
        }
    }
    return node;
}

function dropKey(node, name) {
    if (Array.isArray(node)) {
        for (const item of node) {
            dropKey(item, name);
        }
        return node;
    }
    if (node && typeof node === "object") {
        for (const key of Object.keys(node)) {
            if (key === name) {
                delete node[key];
                continue;
            }
            dropKey(node[key], name);
        }
    }
    return node;
}

function withoutPasswordHashes(payload) {
    return dropPasswords(plain(payload), false);
}
exports.withoutPasswordHashes = withoutPasswordHashes;

function loginStepPayload(payload) {
    const out = withoutPasswordHashes(payload);
    if (out && typeof out === "object" && !Array.isArray(out)) {
        const token = typeof out.token === "string" ? out.token.trim() : "";
        if (!token) {
            delete out.sip_credentials;
        }
    }
    return out;
}
exports.loginStepPayload = loginStepPayload;

function retiredRoute(req, res) {
    return res.status(410).json({
        success: false,
        message: "This sign-in route has been retired. Sign in with your e-mail code at the website.",
        error: { code: "ROUTE_RETIRED" },
    });
}
exports.retiredRoute = retiredRoute;

const RESTRICTED_SCOPES = new Set(["PLAN_RENEW"]);

function noSipForRestrictedSession(req, res, next) {
    const scope = req && req.auth ? req.auth.access_scope : undefined;
    if (!scope || !RESTRICTED_SCOPES.has(String(scope))) {
        return next();
    }
    const send = res.json.bind(res);
    res.json = (body) => send(dropKey(dropPasswords(plain(body), false), "sip_credentials"));
    return next();
}
exports.noSipForRestrictedSession = noSipForRestrictedSession;
