import secret from "@/config/secret";
import axios, { AxiosResponse } from 'axios';
import { HttpException } from "@/exceptions/HttpException";
import { Request } from "express";

export class ExternalApiService {
    public static async externalApiProcess(action: string, req: Request): Promise<any> {
        try {
            const token = req.headers.authorization?.split(" ")[1];
            const response: AxiosResponse<any> = await axios.get(`${secret.EXTERNAL_API_URL}${action}`, {
                headers: {
                    Authorization: `Bearer ${token}`,
                    'Content-Type': 'application/json'
                },
            });
            return response.data;
        } catch (error: any) {
//             console.log("error==>", error);
            if (error?.response?.status) {
                throw new HttpException(error?.response?.status, `External service error #21: ${error?.response?.data?.message}`);
            }
            throw new HttpException(422, `External service error #22: ${error?.message}`);
        }
    }
}
