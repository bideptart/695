import nodemailer from "nodemailer";
type SmtpDetails = {
    username?: string;
    password?: string;
};
export declare const getTransporter: (isUcaaS?: boolean, smtpDetails?: SmtpDetails | null) => nodemailer.Transporter<any, nodemailer.TransportOptions>;
export {};
