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

    public static async getClientIpFromSocket(socket: any): Promise<string> {
        const xForwardedFor = socket.handshake.headers['x-forwarded-for'];
        let ip = '';

        if (typeof xForwardedFor === 'string') {
            ip = xForwardedFor.split(',')[0];
        } else if (Array.isArray(xForwardedFor)) {
            ip = xForwardedFor[0];
        } else {
            ip = socket.handshake.address ?? '';
        }

        // Remove IPv6 prefix if present
        ip = ip.replace(/^::ffff:/, '');
        if (ip === '::1') {
            ip = '127.0.0.1';
        }

        return ip;
    }

    public static async capitalize(str: string): Promise<string> {
        return str.charAt(0).toUpperCase() + str.slice(1);
    }

}