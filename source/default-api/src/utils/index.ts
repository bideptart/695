import Country from "@/models/Country";

export const upperCase = new Proxy({}, {
    get: (_, name: string) => {
        return name.toUpperCase();
    }
});

export const formatDate = (date = new Date()) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0'); // Months are 0-based
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};

export const addDays = (date: string, daysToAdd: number) => {
    const result = new Date(date);
    result.setDate(result.getDate() + daysToAdd); // Add the specified number of days
    return result;
};

export const sanitizeNumber = (phone: string) => {
    return phone.replace(/[^0-9]/g, ""); // Remove everything except numbers
}

export const isValidJson = (str: string) => {
    try {
        JSON.parse(str);
        return true;
    } catch (e) {
        return false;
    }
}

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

export const getRenewalDate = (duration: number): string => {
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


