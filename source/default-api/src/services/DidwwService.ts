import BaseController from '@/controllers/BaseController';
import axios, { AxiosResponse } from 'axios';

export class DidwwService extends BaseController {
    constructor() {
        super();
    }
    private static didUrl: string = `${process.env.DIDWW_API_URL}`;
    private static apiKey: string = `${process.env.DIDWW_API_KEY}`;
    // private static didUrlWholesale: string = `https://wholesale-api.mycountrymobile.com/api/did/`;
    private static didUrlWholesale: string = `http://localhost:9000/api/did/`;
    private static apiKeyWholesale: string = `ba4b170c5df9b05f87762fe8e0c17a4302bc0bb9`;
    private static didHeaderWholesale = {
        "Accept": "application/json",
        "Content-Type": "application/json",
        "Api-Key": this.apiKeyWholesale,
    };

    public static async callDidwwGetRequest(url: string): Promise<any> {
        try {
            const response: AxiosResponse<any> = await axios.get(`${this.didUrl}/v3/${url}`, {
                headers: {
                    'Api-Key': this.apiKey,
                },
            });
            return response.data;
        } catch (error: any) {
            return { success: false, message: error?.message };
        }
    }

    // public static async callDidwwPostRequest(url: string, data: any): Promise<any> {
    //     try {
    //         const response: AxiosResponse<any> = await axios.post(
    //             `${this.didUrl}/v3/${url}`,
    //             data,
    //             {
    //                 headers: {
    //                     'Api-Key': this.apiKey,
    //                     "Accept": "application/vnd.api+json",
    //                     'Content-Type': 'application/vnd.api+json',
    //                 },
    //             }
    //         );
    //         return response.data;
    //     } catch (error) {
    //         if (error?.response?.status) {
    //             throw new HttpException(error?.response?.status, `DID service error: ${JSON.stringify(error?.response?.data?.errors)}`);
    //         }
    //         throw new HttpException(422, `DID service error: ${error?.message}`);
    //     }
    // }
    // public static async callDidwwPostRequestWithHeaders(url: string, form: any): Promise<any> {
    //     try {
    //         const response: AxiosResponse<any> = await axios.post(
    //             `${this.didUrl}/v3/${url}`,
    //             form,
    //             {
    //                 headers: {
    //                     'Api-Key': this.apiKey,
    //                     ...form.getHeaders()
    //                 },
    //             }
    //         );
    //         return response.data;
    //     } catch (error) {
    //         if (axios.isAxiosError(error)) {
    //             const status = error.response?.status || 'No status';
    //             const data = error.response?.data || error.message || 'Unknown Axios error';
    //             console.error("Axios Error (regionList):", status, data);
    //             throw new HttpException(error?.response?.status, `callDidwwPostRequestWithHeaders error: ${JSON.stringify(data)}`);
    //         }
    //         throw new HttpException(422, `DID service error callDidwwPostRequestWithHeaders: ${error?.message}`)
    //     }
    // }

    // public static async callDidwwPatchRequest(url: string, data: any): Promise<any> {
    //     try {
    //         const response = await axios.patch(
    //             `${this.didUrl}/v3/${url}`,
    //             data,
    //             {
    //                 headers: {
    //                     'Api-Key': this.apiKey,
    //                     "Accept": "application/vnd.api+json",
    //                     'Content-Type': 'application/vnd.api+json',
    //                 },
    //             }
    //         );
    //         return response.data;
    //     } catch (error) {
    //         if (error?.response?.status) {
    //             throw new HttpException(error?.response?.status, `DID service error: ${JSON.stringify(error?.response?.data?.errors)}`);
    //         }
    //         throw new HttpException(422, `DID service error: ${error?.message}`);
    //     }
    // }

    // public static async addTrunk(didUniqueId: string): Promise<any> {
    //     try {
    //         const postData = {
    //             data: {
    //                 id: didUniqueId,
    //                 type: 'dids',
    //                 relationships: {
    //                     voice_in_trunk: {
    //                         data: {
    //                             type: 'voice_in_trunks',
    //                             id: secret.DIDWW_VOICE_TRUNK,
    //                         },
    //                     },
    //                     capacity_pool: {
    //                         data: {
    //                             type: 'capacity_pools',
    //                             id: secret.DIDWW_CAPACITY_POOLS,
    //                         },
    //                     },
    //                     shared_capacity_group: {
    //                         data: {
    //                             type: 'shared_capacity_groups',
    //                             id: secret.DIDWW_SHARED_CAPACITY_GROUP,
    //                         },
    //                     },
    //                 },
    //             },
    //         };

    //         const responseUpdateTrunk = await DidwwService.callDidwwPatchRequest(`dids/${didUniqueId}`, postData);
    //         return responseUpdateTrunk?.data;
    //     } catch (error) {
    //         console.error(`DIDWW add trunk error: ${error?.message}`)
    //     }
    // }

    // public static async callDidwwRequestWholeSaleApi(url: string, data: any, method: string = 'post'): Promise<any> {
    //     try {
    //         const response: AxiosResponse<any> = await axios({
    //             method: method,
    //             url: `${this.didUrlWholesale}${url}`,
    //             data: data,
    //             headers: this.didHeaderWholesale
    //         });
    //         return response.data;
    //     } catch (error) {
    //         if (axios.isAxiosError(error)) {
    //             const status = error.response?.status || 'No status';
    //             const data = error.response?.data || error.message || 'Unknown Axios error';
    //             console.error("Axios Error (regionList):", status, data);
    //             throw new HttpException(error?.response?.status, `callDidwwRequestWholeSaleApi error: ${JSON.stringify(data)}`);
    //         }
    //         throw new HttpException(422, `DID service error: ${error?.message}`);
    //     }
    // }
    // public static async getSkuID(url: string): Promise<any> {
    //     try {
    //         const response: AxiosResponse<any> = await axios.get(`${url}`, {
    //             headers: {
    //                 'Api-Key': this.apiKey,
    //                 "Accept": "application/vnd.api+json",
    //                 'Content-Type': 'application/vnd.api+json',
    //             },
    //         });
    //         return response.data;
    //     } catch (error) {
    //         if (axios.isAxiosError(error)) {
    //             const status = error.response?.status || 'No status';
    //             const data = error.response?.data || error.message || 'Unknown Axios error';
    //             console.error("Axios Error (regionList):", status, data);
    //             throw new HttpException(error?.response?.status, `getSkuID error: ${JSON.stringify(data)}`);
    //         }
    //         throw new HttpException(422, `DID service error: ${error?.message}`);
    //     }
    // }






}