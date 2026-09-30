export default class CRMAxiosService {
    private static hubspotUrl;
    private static requestHeaders;
    private static requestHeadersAuth;
    static axiosApi(url: string, data: any, accessToken: string, method?: string, extraHeaders?: {}): Promise<any>;
    static axiosApiAuth(url: string, data: any, method?: string, extraHeaders?: {}): Promise<any>;
}
