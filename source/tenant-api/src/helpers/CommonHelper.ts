import moment from "moment";

export default class CommonHelper {
    public static async sanitizePhoneNumber(fetchPhoneNumber: string, fetchPrefix: any) {
        if (fetchPhoneNumber !== undefined && fetchPhoneNumber !== '') {
            const regexCode = /^(?:[0-9] ?){10,13}[0-9]$/;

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

    public static async addPlusIfNotExist(number: string) {
        const num: string = number.startsWith('+') ? number : `+${number}`;
        return num;
    }

    public static async parseTimeToSeconds(timeStr: any) {
        const [hh, mm, ss] = timeStr.split(':').map(Number);
        return hh * 3600 + mm * 60 + ss;
    }
}