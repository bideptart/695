import moment from "moment";

export default class CommonHelper {
    public static async sanitizePhoneNumber(fetchPhoneNumber: string, fetchPrefix: any) {
        if (fetchPhoneNumber !== undefined && fetchPhoneNumber !== '') {
            const regexCode = /^(?:[0-9] ?){10,15}[0-9]$/;

            let phoneNumber: any = fetchPhoneNumber.replace(/[^0-9]/g, '').trim();
            phoneNumber = (phoneNumber * 1).toString();

            let response: any = {};
            if (phoneNumber.match(regexCode) !== null) {
                response = { phoneNumber: phoneNumber, message: 'Valid' };
            } else {
                response = { phoneNumber: phoneNumber, message: 'Invalid' };
            }
            return response;
        }
    }

    static async generateUniqueTimeString() {
        const currentTime = moment().unix();
        const randomPart = Math.floor(Math.random() * 90) + 10;
        return `${randomPart.toString()}${currentTime.toString()}`;
    }

    static ensurePlusPrefix(input: string) {
        if (!input.startsWith('+')) {
            input = '+' + input;
        }
        return input;
    }

    static  removePlusPrefix(input: string) {
        return input.startsWith("+") ? input.substring(1) : input;
    }

    static normalizePhoneForDuplicateCheck(input: string) {
        const digits = String(input || "").replace(/\D/g, "").trim();
        return digits || null;
    }

    static async escapeRegexString(value: string) {
        return value.replace(/[.*+?^=!:${}()|\[\]\/\\]/g, '\\$&');
    }


    public static escapeRegex(str: string) {
        return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); // escape all regex special chars
    }
}