import { CrmTokenModel } from "@/models/CrmTokenModel";
import axios, { AxiosResponse } from "axios";
import { HttpException } from "@/exceptions/HttpException";
import secret from "@/config/secret";

export default class CRMAxiosService {

    private static hubspotUrl: string = `${secret.HUBSPOT_API_URL}`;
    private static requestHeaders = {
        "Accept": "application/json",
        "Content-Type": "application/json",

    };
    private static requestHeadersAuth = {
        "Content-Type": "application/x-www-form-urlencoded",

    };

    public static async axiosApi(url: string, data: any, accessToken: string, method: string = 'POST', extraHeaders = {}): Promise<any> {
        try {
            const response: AxiosResponse<any> = await axios({
                method: method,
                url: `${this.hubspotUrl}/${url}`,
                data: data,
                headers: { ...this.requestHeaders, Authorization: `Bearer ${accessToken}`, ...extraHeaders } // âœ… needed for multipart/form-data boundary
            });
            return response.data;
        } catch (error: any) {
            if (axios.isAxiosError(error)) {
                const status = error.response?.status || 'No status';
                const data = error.response?.data || error.message || 'Unknown Axios error';
                console.error("Axios Error (axiosApi):", status, data.errors[0]);
                throw new HttpException(error?.response?.status!, `axiosApi error: ${JSON.stringify(data)}`);
            }
            throw new HttpException(422, `DID service error axiosApi: ${error?.message}`);
        }
    }
    public static async axiosApiAuth(url: string, data: any, method: string = 'POST', extraHeaders = {}): Promise<any> {
        try {
            const response: AxiosResponse<any> = await axios({
                method: method,
                url: `${this.hubspotUrl}/${url}`,
                data: data,
                headers: { ...this.requestHeadersAuth, ...extraHeaders } // âœ… needed for multipart/form-data boundary
            });
            return response.data;
        } catch (error: any) {
            if (axios.isAxiosError(error)) {
                const status = error.response?.status || 'No status';
                const data = error.response?.data || error.message || 'Unknown Axios error';
                console.error("Axios Error (axiosApi):", status, data);
                throw new HttpException(error?.response?.status!, `axiosApi error: ${JSON.stringify(data)}`);
            }
            throw new HttpException(422, `DID service error axiosApi: ${error?.message}`);
        }
    }
}

