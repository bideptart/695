"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.inboundSms = exports.chatList = exports.smsList = exports.sendSMS = exports.sendEmail = void 0;
const axios_1 = __importDefault(require("axios"));
const sendEmail = ({ email, subject, body, template_data, template, serviceType = "smtp", }) => {
    /*MCM_DEFAULT_EMAIL_ROUTE_V1 notification-api has no /api/v1/notification/send-email (404) and its /api/v1/send-email has no SendGrid key on 695: the mail goes through /api/v1/notification/send with the organisation's provider (helpers/McmDefaultEmailRouteV1) */
    return require("./McmDefaultEmailRouteV1").sendEmail({ email, subject, body, template_data, template, serviceType });
    return new Promise((resolve, reject) => {
        let _url = `http://localhost:${process.env.NOTIFICATION_PORT}/api/v1/notification/send-email`;
        // let _url = `http://localhost:${process.env.NOTIFICATION_PORT}/api/v1/send-email`;
        axios_1.default
            .post(_url, {
            email,
            subject,
            body,
            template_data,
            template,
            serviceType,
        })
            .then((response) => {
            resolve(response.data);
        })
            .catch((error) => {
            reject(error);
        });
    });
};
exports.sendEmail = sendEmail;
const sendSMS = (body) => {
    return new Promise((resolve, reject) => {
        let _url = `http://localhost:${process.env.NOTIFICATION_PORT}/api/v1/send-sms`;
        axios_1.default
            .post(_url, body)
            .then((response) => {
            resolve(response.data);
        })
            .catch((error) => {
            reject(error);
        });
    });
};
exports.sendSMS = sendSMS;
const smsList = (body) => {
    let _url = `http://localhost:${process.env.NOTIFICATION_PORT}/api/v1/did-list`;
    return new Promise((resolve, reject) => {
        axios_1.default
            .post(_url, body)
            .then((response) => {
            resolve(response.data);
        })
            .catch((error) => {
            reject(error);
        });
    });
};
exports.smsList = smsList;
const chatList = (body) => {
    return new Promise((resolve, reject) => {
        let _url = `http://localhost:${process.env.NOTIFICATION_PORT}/api/v1/message-list`;
        axios_1.default
            .post(_url, body)
            .then((response) => {
            resolve(response.data);
        })
            .catch((error) => {
            reject(error);
        });
    });
};
exports.chatList = chatList;
const inboundSms = (body) => {
    return new Promise((resolve, reject) => {
        let _url = `http://localhost:${process.env.NOTIFICATION_PORT}/api/v1/webhook/inbound-sms`;
        axios_1.default
            .post(_url, body)
            .then((response) => {
            resolve(response.data);
        })
            .catch((error) => {
            reject(error);
        });
    });
};
exports.inboundSms = inboundSms;
