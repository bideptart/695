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
const createCredentials = (extension) => {
    var _a, _b, _c, _d, _e;
    let secret = (_a = process.env.TURN_PASSWORD) !== null && _a !== void 0 ? _a : "";
    let validity = parseInt((_b = process.env.TURN_VALIDITY) !== null && _b !== void 0 ? _b : "") * 3600;
    let timestamp = Math.floor(Date.now() / 1000) + validity;
    let turn_username = timestamp + ":" + extension;
    let turn_password = generatePassword(turn_username, secret);
    let stun_url = (_c = process.env.STUN_URL) !== null && _c !== void 0 ? _c : "";
    let turn_url = (_d = process.env.TURN_URL) !== null && _d !== void 0 ? _d : "";
    let wss_url = (_e = process.env.WSS_URL) !== null && _e !== void 0 ? _e : "";
    return { turn_username, turn_password, stun_url, turn_url, wss_url };
};
exports.createCredentials = createCredentials;
