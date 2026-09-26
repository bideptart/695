"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getRenewalDate = exports.getAfterTomorrowDateRange = exports.getTodayDateRange = exports.isValidJson = exports.sanitizeNumber = exports.addDays = exports.formatDate = exports.upperCase = void 0;
exports.upperCase = new Proxy({}, {
    get: (_, name) => {
        return name.toUpperCase();
    }
});
const formatDate = (date = new Date()) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0'); // Months are 0-based
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};
exports.formatDate = formatDate;
const addDays = (date, daysToAdd) => {
    const result = new Date(date);
    result.setDate(result.getDate() + daysToAdd); // Add the specified number of days
    return result;
};
exports.addDays = addDays;
const sanitizeNumber = (phone) => {
    return phone.replace(/[^0-9]/g, ""); // Remove everything except numbers
};
exports.sanitizeNumber = sanitizeNumber;
const isValidJson = (str) => {
    try {
        JSON.parse(str);
        return true;
    }
    catch (e) {
        return false;
    }
};
exports.isValidJson = isValidJson;
const getTodayDateRange = () => {
    const now = new Date();
    const startOfDay = new Date(now);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(now);
    endOfDay.setHours(23, 59, 59, 999);
    return { startOfDay, endOfDay };
};
exports.getTodayDateRange = getTodayDateRange;
const getAfterTomorrowDateRange = () => {
    const afterTomorrowStart = new Date();
    afterTomorrowStart.setDate(afterTomorrowStart.getDate() + 1);
    afterTomorrowStart.setHours(0, 0, 0, 0);
    const afterTomorrowEnd = new Date(afterTomorrowStart);
    afterTomorrowEnd.setHours(23, 59, 59, 999);
    return { afterTomorrowStart, afterTomorrowEnd };
};
exports.getAfterTomorrowDateRange = getAfterTomorrowDateRange;
const getRenewalDate = (duration) => {
    const now = new Date();
    const renewalDate = new Date(now);
    switch (duration) {
        case 1: // 1 month
            renewalDate.setMonth(renewalDate.getMonth() + 1);
            break;
        case 3: // 3 months
            renewalDate.setMonth(renewalDate.getMonth() + 3);
            break;
        case 6: // 6 months
            renewalDate.setMonth(renewalDate.getMonth() + 6);
            break;
        case 12: // 12 months (1 year)
            renewalDate.setFullYear(renewalDate.getFullYear() + 1);
            break;
        default:
            throw new Error("Invalid duration. Use 1, 3, 6, or 12.");
    }
    return renewalDate.toISOString().split("T")[0]; // return date in YYYY-MM-DD format
};
exports.getRenewalDate = getRenewalDate;
