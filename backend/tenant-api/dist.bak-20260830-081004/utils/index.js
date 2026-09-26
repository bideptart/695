"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getAfterTomorrowDateRange = exports.getTodayDateRange = void 0;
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
//# sourceMappingURL=index.js.map