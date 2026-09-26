export const getTodayDateRange = (): { startOfDay: Date; endOfDay: Date } => {
    const now = new Date();

    const startOfDay = new Date(now);
    startOfDay.setHours(0, 0, 0, 0);

    const endOfDay = new Date(now);
    endOfDay.setHours(23, 59, 59, 999);

    return { startOfDay, endOfDay };
};

export const getAfterTomorrowDateRange = (): { afterTomorrowStart: Date; afterTomorrowEnd: Date } => {
    const afterTomorrowStart = new Date();
    afterTomorrowStart.setDate(afterTomorrowStart.getDate() + 1);
    afterTomorrowStart.setHours(0, 0, 0, 0);

    const afterTomorrowEnd = new Date(afterTomorrowStart);
    afterTomorrowEnd.setHours(23, 59, 59, 999);


    return { afterTomorrowStart, afterTomorrowEnd };
};