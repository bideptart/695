"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const moment_1 = __importDefault(require("moment"));
class CommonHelper {
    static async sanitizePhoneNumber(fetchPhoneNumber, fetchPrefix) {
        if (fetchPhoneNumber !== undefined && fetchPhoneNumber !== '') {
            const regexCode = /^(?:[0-9] ?){10,13}[0-9]$/;
            let phoneNumber = fetchPhoneNumber.replace(/[^0-9]/g, '').trim();
            phoneNumber = (phoneNumber * 1).toString();
            let response = {};
            if (phoneNumber.match(regexCode) !== null) {
                response = { phoneNumber: phoneNumber, message: 'Valid' };
            }
            else {
                response = { phoneNumber: phoneNumber, message: 'Invalid' };
            }
            return response;
        }
    }
    static async generateUniqueTimeString() {
        const currentTime = (0, moment_1.default)().unix();
        const randomPart = Math.floor(Math.random() * 90) + 10;
        return `${randomPart.toString()}${currentTime.toString()}`;
    }
    static async addPlusIfNotExist(number) {
        const num = number.startsWith('+') ? number : `+${number}`;
        return num;
    }
    static async parseTimeToSeconds(timeStr) {
        const [hh, mm, ss] = timeStr.split(':').map(Number);
        return hh * 3600 + mm * 60 + ss;
    }
}
exports.default = CommonHelper;
//# sourceMappingURL=CommonHelper.js.map