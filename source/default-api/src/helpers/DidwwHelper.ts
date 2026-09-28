import axios, { AxiosResponse } from "axios";
import { WW_HEADER2 } from "./didHelper";
import { DID_WW_URL } from "@/config/wwConfig";

export const callDidwwRequestWholeSaleApi = async (url: string, data: any, method: string = 'POST', extraHeaders = {}) => {
    try {
        const response: AxiosResponse<any> = await axios({
            method: method,
            // url: `${DID_WW_URL}${url}`,
            // url: `http://localhost:9000/api/identity/upload/proof`,
            url: `https://wholesale-api.mycountrymobile.com/api/${url}`,
            data,
            headers: { ...WW_HEADER2, ...extraHeaders },
            timeout: 120000,
            maxBodyLength: Infinity,
            maxContentLength: Infinity,
        });
        return response.data;
    } catch (err) {
        throw err;
    }
};
