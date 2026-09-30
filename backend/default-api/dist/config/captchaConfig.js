"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
var _a;
Object.defineProperty(exports, "__esModule", { value: true });
exports.CAPTCHA_BYPASS = exports.CAPTCHA_VERIFY_URL = exports.CAPTCHA_SECRET_KEY = exports.CAPTCHA_SITE_KEY = void 0;
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
exports.CAPTCHA_SITE_KEY = String(process.env.CAPTCHA_SITE_KEY || "").trim();
exports.CAPTCHA_SECRET_KEY = String(process.env.CAPTCHA_SECRET_KEY || "").trim();
exports.CAPTCHA_VERIFY_URL = String(process.env.CAPTCHA_VERIFY_URL || "").trim();
exports.CAPTCHA_BYPASS = 
/* A missing setting means the captcha is ON. The previous default was "true",
   which meant a new box, or a typo in the env file, silently switched bot
   protection off. Off has to be asked for. */
String((_a = process.env.CAPTCHA_BYPASS) !== null && _a !== void 0 ? _a : "false").trim().toLowerCase() === "true";
