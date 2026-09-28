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

    public static async generateUniqueTimeString() {
        const currentTime = moment().unix();
        const randomPart = Math.floor(Math.random() * 90) + 10;
        return `${randomPart.toString()}${currentTime.toString()}`;
    }

    public static async toCamelCase(str: string) {
        return str.toLowerCase().split('_').map((word, index) => index === 0 ? word : word.charAt(0).toUpperCase() + word.slice(1)).join('');
    }
}