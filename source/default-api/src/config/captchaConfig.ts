import dotenv from "dotenv";
dotenv.config();

export const CAPTCHA_SITE_KEY: string = String(process.env.CAPTCHA_SITE_KEY || "").trim();
export const CAPTCHA_SECRET_KEY: string = String(process.env.CAPTCHA_SECRET_KEY || "").trim();
export const CAPTCHA_VERIFY_URL: string = String(process.env.CAPTCHA_VERIFY_URL || "").trim();
export const CAPTCHA_BYPASS: boolean =
    /* A missing setting means the captcha is ON. The previous default was "true",
       which meant a new box, or a typo in the env file, silently switched bot
       protection off. Off has to be asked for. */
    String(process.env.CAPTCHA_BYPASS ?? "false").trim().toLowerCase() === "true";
