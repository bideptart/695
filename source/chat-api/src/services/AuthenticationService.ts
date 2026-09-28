import secret from "@/config/secret";
import axios, { AxiosResponse } from 'axios';
import { HttpException } from "@/exceptions/HttpException";

export class AuthenticationService {
    public static async callAuthenticationProcess(action: string, postData: Record<string, any>, req: any): Promise<any> {
        try {
            const token = req.headers.authorization?.split(" ")[1];
            const response: AxiosResponse<any> = await axios.post(`${secret.AUTHENTICATION_API_URL}${action}`, postData, {
                headers: {
                    Authorization: `Bearer ${token}`,
                    'Content-Type': 'application/json',
                    // 'X-Device-ID': req.headers['x-device-id'] || null,
                    // 'X-Source': req.headers['x-source'] || null,
                    // 'X-Agency-ID': req.headers['x-agency-id'] || null,
                    'X-Device-ID': req.headers['x-device-id'] && req.headers['x-device-id'] !== 'undefined' ? req.headers['x-device-id']?.trim() : null,
                    'X-Source': req.headers['x-source'] && req.headers['x-source'] !== 'undefined' ? req.headers['x-source']?.trim() : null,
                    'X-Agency-ID': req.headers['x-agency-id'] && req.headers['x-agency-id'] !== 'undefined' ? req.headers['x-agency-id']?.trim() : null
                },
            });
            return response.data;
        } catch (error: any) {
            console.error("Auth Error:- ", error);
            if (error?.response?.status) {
                throw new HttpException(error?.response?.status, `Authentication service error #11: ${error?.response?.data?.message}`);
            }
            throw new HttpException(422, `Authentication service error #12: ${error?.message}`);
        }
    }
}