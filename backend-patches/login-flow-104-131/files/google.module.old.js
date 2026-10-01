const { OAuth2Client: GoogleOAuth2Client } = require("google-auth-library");
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || "285675733526-2o55qj8ogir1d5qfl9jugpccmg4o96mb.apps.googleusercontent.com";
const GOOGLE_SSO_ALLOWED_DOMAINS = String(process.env.GOOGLE_SSO_ALLOWED_DOMAINS || "mycountrymobile.com").split(",").map(function (d) { return d.trim().toLowerCase(); }).filter(Boolean);
const GOOGLE_SSO_AUTO_CREATE = String(process.env.GOOGLE_SSO_AUTO_CREATE || "false") === "true";
const googleSsoClient = new GoogleOAuth2Client(GOOGLE_CLIENT_ID);
function googleSsoDomainAllowed(email) { const parts = String(email || "").split("@"); const dom = (parts[1] || "").toLowerCase(); if (!dom) return false; return GOOGLE_SSO_ALLOWED_DOMAINS.includes("*") || GOOGLE_SSO_ALLOWED_DOMAINS.includes(dom); }

async function googleSsoVerifiedForEmail(credential, email) {
    try {
        if (!credential || !email) return false;
        const ticket = await googleSsoClient.verifyIdToken({ idToken: credential, audience: GOOGLE_CLIENT_ID });
        const gp = ticket.getPayload();
        const gEmail = String((gp && gp.email) || "").trim().toLowerCase();
        const verified = !!(gp && (gp.email_verified === true || gp.email_verified === "true"));
        return verified && !!gEmail && gEmail === String(email || "").trim().toLowerCase();
    } catch (e) {
        return false;
    }
}
