"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.mediaUrl = exports.sendPreAssignedUrl = void 0;
const axios_1 = __importDefault(require("axios"));
const sendPreAssignedUrl = ({ uuid, type, filename, contentType }) => {
    return new Promise((resolve, reject) => {
        let _url = `http://localhost:${process.env.MEDIA_PORT}/preassigned/url`;
        axios_1.default.post(_url, { uuid, type, filename, contentType })
            .then(response => {
            resolve(response.data);
        })
            .catch((error) => {
            reject(error);
        });
    });
};
exports.sendPreAssignedUrl = sendPreAssignedUrl;
const mediaUrl = ({ uuid, type, filename }) => {
    return new Promise((resolve, reject) => {
        let _url = `http://localhost:${process.env.MEDIA_PORT}/url`;
        axios_1.default.post(_url, { uuid, type, filename })
            .then(response => {
            resolve(response.data);
        })
            .catch((error) => {
            reject(error);
        });
    });
};
exports.mediaUrl = mediaUrl;
