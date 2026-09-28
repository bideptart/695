import express from "express";
import jwt from "jsonwebtoken";
import User from "../models/User";
import auth from "./AuthMiddleware";
import { SIGNUP_TOKEN_PURPOSE } from "../helpers/authHelper";

/* The sign-up answer carries a two-hour token with a `purpose: "signup"`
   claim (generateSignupToken) and no device session. The ordinary `auth`
   middleware refuses it ("Your session has been logged out"), and this
   middleware refuses everything else: a 30-day session token, even a valid
   one, is not a sign-up token. The routes it guards - the "Setting things
   up" status screen, the provisioning retry and the number purchase - only
   ever act on the caller's OWN company.

   Until 12 Sep 2026 the sign-up handed back the ordinary 30-day session
   token and this check accepted any token with a `uuid`, so a leaked
   sign-up token unlocked number purchase for a month. */

export const SIGNUP_SESSION_EXPIRED = {
    code: "SIGNUP_SESSION_EXPIRED",
    message: "Your set-up session has expired. Log in to finish choosing your number.",
};

export const SIGNUP_TOKEN_REQUIRED = {
    code: "SIGNUP_TOKEN_REQUIRED",
    message: "This step needs the token the sign-up handed back.",
};

const bearerToken = (request: express.Request): string =>
    String(request.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();

/** An unverified look at the purpose claim. Only ever used to pick which
    check runs; access is decided by jwt.verify below. */
export const looksLikeSignupToken = (token: string): boolean => {
    try {
        const decoded: any = jwt.decode(token);
        return Boolean(decoded) && decoded.purpose === SIGNUP_TOKEN_PURPOSE;
    } catch {
        return false;
    }
};

export const signupTokenAuth = async (request: express.Request, response: express.Response, next: express.NextFunction) => {
    const token = bearerToken(request);
    if (!token) return response.status(401).json({ message: "Authorization header missing" });
    let decoded: any;
    try {
        decoded = jwt.verify(token, String(process.env.JWT_SECRET || ""));
    } catch (error: any) {
        /* An expired sign-up token gets a code the website can act on (the
           account exists; the number can be added after log in). Anything
           else, expired or not, is just refused. */
        if (error?.name === "TokenExpiredError" && looksLikeSignupToken(token)) {
            return response.status(401).json(SIGNUP_SESSION_EXPIRED);
        }
        return response.status(401).json({ message: "Invalid token" });
    }
    if (decoded?.purpose !== SIGNUP_TOKEN_PURPOSE) {
        return response.status(401).json(SIGNUP_TOKEN_REQUIRED);
    }
    let user: any;
    try {
        user = await User.findOne({ where: { uuid: String(decoded?.uuid || "") }, attributes: ["uuid", "company_uuid", "role", "email"], raw: true });
    } catch (error: any) {
        return response.status(500).json({ message: "The account could not be read just now." });
    }
    if (!user) return response.status(401).json({ message: "Unknown user" });
    (request as any).auth = { uuid: user.uuid, company_uuid: user.company_uuid, role: user.role, email: user.email };
    return next();
};

/* Number purchase (POST /api/did/buy-virtual-did). Two callers: the sign-up
   flows, with the two-hour sign-up token, and the logged-in /phone-lines-auth
   purchase (a company that has no number yet), with its session token. A
   sign-up token goes through signupTokenAuth; anything else goes through the
   ordinary `auth`, which needs a live device session behind the token. Either
   way the body must name the token's own user and company.

   Until 11 Sep 2026 the route had only a rate limit: the controller took
   company_uuid and uuid from the body and never looked at the token. */
export const signupPurchaseAuth = (request: express.Request, response: express.Response, next: express.NextFunction) => {
    const token = bearerToken(request);
    const guard: any = token && !looksLikeSignupToken(token) ? auth : signupTokenAuth;
    return guard(request, response, () => {
        const authInfo: any = (request as any).auth || {};
        const bodyCompany = String(request.body?.company_uuid || "").trim();
        const bodyUser = String(request.body?.uuid || "").trim();
        if (bodyCompany !== String(authInfo.company_uuid || "") || bodyUser !== String(authInfo.uuid || "")) {
            return response.status(403).json({ success: false, message: "This number purchase belongs to a different account." });
        }
        return next();
    });
};

/* POST /api/did/complete-did-process: `did_process.payment_succeeded` from the
   body makes the server place a real carrier order and file the number under
   `did_process.company_uuid`. Runs after `auth`; the body must name the
   caller's own company. */
export const ownCompanyDidProcess = (request: express.Request, response: express.Response, next: express.NextFunction) => {
    const authInfo: any = (request as any).auth || {};
    const bodyCompany = String(request.body?.did_process?.company_uuid || "").trim();
    if (!bodyCompany || bodyCompany !== String(authInfo.company_uuid || "")) {
        return response.status(403).json({ success: false, message: "This purchase belongs to a different account." });
    }
    return next();
};
