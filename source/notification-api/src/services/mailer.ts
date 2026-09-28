import nodemailer from "nodemailer";
import SMTPTransport from "nodemailer/lib/smtp-transport";
import secret from "../config/secret";

type SmtpDetails = {
    username?: string;
    password?: string;
};

type CachedTransporter = {
    transporter: nodemailer.Transporter;
    password: string;
};

const transporterCache = new Map<string, CachedTransporter>();

export const getTransporter = (isUcaaS: boolean = false, smtpDetails: SmtpDetails | null = null) => {
    const smtpUser = isUcaaS ? smtpDetails?.username : secret.SMTP_USERNAME;
    const smtpPass = isUcaaS ? smtpDetails?.password : secret.SMTP_PASSWORD;

    if (isUcaaS && (!smtpUser || !smtpPass)) {
        throw new Error("Missing UcaaS SMTP credentials (username/password).");
    }

    const cacheKey = `${secret.SMTP_HOST}:${Number(secret.SMTP_PORT)}:${smtpUser}`;

    const cachedEntry = transporterCache.get(cacheKey);
    const shouldCreateTransporter = !cachedEntry || cachedEntry.password !== smtpPass;

    if (shouldCreateTransporter) {
        if (cachedEntry) {
            cachedEntry.transporter.close();
        }

        const transporter = nodemailer.createTransport({
            host: secret.SMTP_HOST,
            port: Number(secret.SMTP_PORT),
            secure: false,
            pool: true,
            maxConnections: 5,
            maxMessages: 100,
            auth: {
                user: smtpUser,
                pass: smtpPass,
            },
        } as SMTPTransport.Options);

        transporterCache.set(cacheKey, {
            transporter,
            password: smtpPass!,
        });
    }

    return transporterCache.get(cacheKey)!.transporter;
};
