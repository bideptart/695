"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.executeTenant = void 0;
const axios_1 = __importDefault(require("axios"));
const executeTenant = (params, post_params, db_name) => {
    return new Promise((resolve, reject) => {
        const { action } = params;
        let _url = `http://localhost:${process.env.TENANT_PORT}/api/tenant/${action}`;
        const headers = {
            "X-DB-Name": db_name, // custom header for db_name
        };
        axios_1.default
            .post(_url, post_params, { headers })
            .then((response) => {
            resolve(response.data);
        })
            .catch((error) => {
            reject(error);
        });
    });
};
exports.executeTenant = executeTenant;
