"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.uploadFile = void 0;
const axios_1 = __importDefault(require("axios"));
const uploadFile = (data) => {
    return new Promise((resolve, reject) => {
        let _url = `http://localhost:${process.env.MEDIA_PORT}/upload/file`;
        axios_1.default.post(_url, data)
            .then(response => {
            console.log('Download Media url response:', response.data);
            resolve(response.data);
        })
            .catch((error) => {
            console.log('Download Media url error response:', error.message);
            reject(error);
        });
    });
};
exports.uploadFile = uploadFile;
//# sourceMappingURL=mediaHelper.js.map