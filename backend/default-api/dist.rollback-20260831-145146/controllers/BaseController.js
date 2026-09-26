"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const User_1 = __importDefault(require("../models/User"));
const axios_1 = __importDefault(require("axios"));
const didHelper_1 = require("../helpers/didHelper");
const wwConfig_1 = require("../config/wwConfig");
const nodemailer_1 = __importDefault(require("nodemailer"));
const Country_1 = __importDefault(require("../models/Country"));
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
class BaseController {
    static sendErrorStatic(res, message, data = null, statusCode = 422) {
        let _response = { success: false, message };
        if (data) {
            _response["data"] = data;
        }
        return res.status(statusCode).json(_response);
    }
    sendError(res, message, data = null, statusCode = 422) {
        let _response = { success: false, message };
        if (data) {
            _response["data"] = data;
        }
        return res.status(statusCode).json(_response);
    }
    static sendSuccessStatic(res, message = "Success", data = null, statusCode = 200, success = true) {
        let _response = {
            success,
            data: { message },
        };
        if (data) {
            if (!_response.data.result) {
                _response.data["result"] = data;
            }
            else {
                _response["data"] = Object.assign({}, data);
            }
        }
        return res.status(statusCode).json(_response);
    }
    static sendUserEmail(data) {
        return __awaiter(this, void 0, void 0, function* () {
            const { email, subject, html } = data;
            const otp = Math.floor(100000 + Math.random() * 900000).toString();
            const transporter = nodemailer_1.default.createTransport({
                host: process.env.SMTP_HOST,
                port: Number(process.env.SMTP_PORT),
                secure: false,
                auth: {
                    user: process.env.SMTP_USER,
                    pass: process.env.SMTP_PASS,
                },
            });
            const mailOptions = {
                from: process.env.SMTP_USER,
                to: email,
                subject: subject,
                html: html,
            };
            try {
                let resp = yield transporter.sendMail(mailOptions);
                return true;
            }
            catch (error) {
                return false;
            }
        });
    }
    getCountryInfoLegacy(num) {
        return __awaiter(this, void 0, void 0, function* () {
            let userPrefix = '';
            num = num.replace('+', '');
            if (userPrefix !== '') {
                if (num.startsWith('0') || num.length <= 10) {
                    num = userPrefix + num;
                }
            }
            const numberVariants = [];
            for (let i = num.length; i > 0; i--) {
                numberVariants.push(num.substring(0, i));
            }
            const country = yield Country_1.default.findOne({
                where: {
                    countryprefix: numberVariants
                }
            });
            return country;
        });
    }
    getCountryInfo(num) {
        return __awaiter(this, void 0, void 0, function* () {
            let userPrefix = '';
            num = String(num !== null && num !== void 0 ? num : '').replace('+', '');
            if (userPrefix !== '') {
                if (num.startsWith('0') || num.length <= 10) {
                    num = userPrefix + num;
                }
            }
            const country = yield Country_1.default.findOne({
                where: {
                    [sequelize_1.Op.and]: (0, sequelize_1.literal)(`${database_1.sequelize.escape(num)} LIKE CONCAT(\`countryprefix\`, '%')`),
                },
                order: [[(0, sequelize_1.literal)("CHAR_LENGTH(`countryprefix`)"), "DESC"]],
            });
            return country;
        });
    }
    sendLoginError(res, message, data = null, statusCode = 402) {
        let _response = { success: false, message };
        if (data) {
            _response["data"] = data;
        }
        return res.status(statusCode).json(_response);
    }
    sendSuccess(res, message = "Success", data = null, statusCode = 200, success = true) {
        let _response = { success: true, data: { message } };
        if (data) {
            if (!_response.data.result) {
                _response.data['result'] = data;
            }
            else {
                _response["data"] = Object.assign({}, data);
            }
        }
        return res.status(statusCode).json(_response);
    }
    static getExtension() {
        return __awaiter(this, void 0, void 0, function* () {
            const userExtension = Math.floor(Math.random() * (9999 - 1111 + 1)) + 1111; // Random number between 1111 and 9999
            // Check if the user extension already exists in the database
            const existingUser = yield User_1.default.findOne({
                where: {
                    extension: userExtension,
                },
            });
            // If the extension exists, call the function recursively to get a new one
            if (!existingUser) {
                return userExtension;
            }
            // If the extension already exists, recursively call getExtension
            return this.getExtension();
        });
    }
    calculateExpirationDate(plan_duration) {
        const expirationDate = new Date(); // Start from the current date
        if (plan_duration == 1) {
            expirationDate.setMonth(expirationDate.getMonth() + 1); // Add 1 month
        }
        else if (plan_duration == 12) {
            expirationDate.setFullYear(expirationDate.getFullYear() + 1); // Add 1 year
        }
        return expirationDate.toISOString().split("T")[0]; // Return the date in 'YYYY-MM-DD' format
    }
    calculateExpirationDateNew(plan_duration, startDate) {
        const expirationDate = startDate ? new Date(startDate) : new Date(); // Use provided date or current date
        if (plan_duration === 1) {
            expirationDate.setMonth(expirationDate.getMonth() + 1); // Add 1 month
        }
        else if (plan_duration === 12) {
            expirationDate.setFullYear(expirationDate.getFullYear() + 1); // Add 1 year
        }
        return expirationDate.toISOString().split("T")[0]; // Format as 'YYYY-MM-DD'
    }
    // Method to get the SKU ID from available DID groups
    getSkuID() {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const response = yield axios_1.default.get(`${wwConfig_1.DID_WW_URL}did_groups?include=stock_keeping_units&is_available=true`, {
                    headers: didHelper_1.WW_HEADER,
                });
                // Assuming the SKU data is structured as an array of DID groups, you can extract the first available SKU ID
                const skuData = response.data.data;
                if (skuData && skuData.length > 0) {
                    const skuID = skuData[0].relationships.stock_keeping_units.data[0].id; // Adjust based on actual data structure
                    return skuID; // Return the first SKU ID
                }
                else {
                    return null; // No SKUs available
                }
            }
            catch (error) {
                console.error("Error fetching available SKUs:", error);
                return null; // In case of error, return null
            }
        });
    }
    getOrderStatus(order_id) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const response = yield axios_1.default.get(`${wwConfig_1.DID_WW_URL}orders/${order_id}`, {
                    headers: didHelper_1.WW_HEADER,
                });
                // Assuming the SKU data is structured as an array of DID groups, you can extract the first available SKU ID
                if (response.data && response.data.attributes) {
                    return response.data.attributes.status; // Return the first SKU ID
                }
                else {
                    return null; // No SKUs available
                }
            }
            catch (error) {
                console.error("Error fetching available SKUs:", error);
                return null; // In case of error, return null
            }
        });
    }
}
exports.default = BaseController;
