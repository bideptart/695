"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createCredentials = void 0;
const crypto_1 = __importDefault(require("crypto"));
const generatePassword = (username, secret) => {
    const hmac = crypto_1.default.createHmac('sha1', secret); // Create HMAC using 'sha1' algorithm and the secret
    hmac.update(username); // Update the HMAC with the username
    const hash = hmac.digest(); // Get the raw binary hash
    return hash.toString('base64'); // Convert the hash to a Base64 string
};
/**
 * Every way the browser is allowed to reach the relay, best first.
 *
 * One UDP address is not enough. A browser on a network that blocks outbound
 * UDP gathers no relay candidate at all and fails silently - the call still
 * dials and still rings, then the carrier hangs up about fifteen seconds later
 * because no audio ever reached it. The extra TCP and TLS entries are the
 * fallback for exactly that case.
 *
 * TURN_URLS is a comma-separated list. TURN_URL is left alone and still
 * returned on its own, because older frontend builds read only that field.
 */
const readTurnUrls = () => {
    var _a, _b;
    const configured = ((_a = process.env.TURN_URLS) !== null && _a !== void 0 ? _a : "")
        .split(",")
        .map((value) => value.trim())
        .filter((value) => value.length > 0);
    if (configured.length > 0) {
        return configured;
    }
    const single = ((_b = process.env.TURN_URL) !== null && _b !== void 0 ? _b : "").trim();
    return single.length > 0 ? [single] : [];
};
const createCredentials = (extension) => {
    var _a, _b, _c, _d, _e;
    let secret = (_a = process.env.TURN_PASSWORD) !== null && _a !== void 0 ? _a : "";
    let validity = parseInt((_b = process.env.TURN_VALIDITY) !== null && _b !== void 0 ? _b : "") * 3600;
    let timestamp = Math.floor(Date.now() / 1000) + validity;
    let turn_username = timestamp + ":" + extension;
    let turn_password = generatePassword(turn_username, secret);
    let stun_url = (_c = process.env.STUN_URL) !== null && _c !== void 0 ? _c : "";
    let turn_url = (_d = process.env.TURN_URL) !== null && _d !== void 0 ? _d : "";
    let turn_urls = readTurnUrls();
    let wss_url = (_e = process.env.WSS_URL) !== null && _e !== void 0 ? _e : "";
    return { turn_username, turn_password, stun_url, turn_url, turn_urls, wss_url };
};
exports.createCredentials = createCredentials;
