import { CrmTokenModel } from "@/models/CrmTokenModel";
import axios, { AxiosResponse } from "axios";
import { HttpException } from "@/exceptions/HttpException";
import * as QueryString from 'querystring';
import secret from "@/config/secret";
import { IUser } from "@/RequestWithUser";
import CRMAxiosService from "@/services/CRMAxiosService";

export default class CRMHelper {

    static async getTokenInfo(accessToken: string): Promise<object | null> {
        try {
            const me = await axios.get(`https://api.hubapi.com/oauth/v1/access-tokens/${accessToken}`);

            const { user, hub_domain, scopes, user_id, app_id, hub_id } = me.data;

            const tokenInfo = {
                user, hub_domain, scopes, user_id, app_id, hub_id
            }

            return tokenInfo;
        } catch (error: any) {
            if (axios.isAxiosError(error)) {
                const status = error.response?.status || 500;
                const errorData = error.response?.data || error.message;
                console.error('HubSpot token refresh error:', errorData);

                throw new HttpException(status, `HubSpot token refresh error: ${JSON.stringify(errorData)}`);
            } else {
                console.error('Unexpected error:', error.message || error);
                throw new HttpException(500, 'Unexpected error occurred.');
            }
        }
    }

    static async findTokenInDB(userId: string, type: string): Promise<any> {
        const record = await CrmTokenModel.findOne({ userId, type });
        return record;
    }

    static async getUserHubspotToken(userId: string, type: string): Promise<string | null> {

        const record = await CrmTokenModel.findOne({ userId, type });
        if (!record) return null;

        const now = new Date();
        // If token is still valid, return it
        if (record.expiredAt && new Date(record.expiredAt) > now) {
            return record.accessToken;
        }

        // Token expired, refresh it
        try {
            const payload = new URLSearchParams({
                grant_type: 'refresh_token',
                client_id: secret.HUBSPOT_CLIENT_ID!,
                client_secret: secret.HUBSPOT_CLIENT_SECRET!,
                refresh_token: record.refreshToken,
            });

            const response = await CRMAxiosService.axiosApiAuth(`oauth/v1/token`, payload, 'POST');
            const { access_token, refresh_token, expires_in } = response;



            // Update the DB record with new tokens and expiration
            record.accessToken = access_token;
            if (refresh_token) record.refreshToken = refresh_token;
            record.expiredAt = new Date(Date.now() + expires_in * 1000);

            await record.save();

            return access_token;
        } catch (error: any) {
            if (axios.isAxiosError(error)) {
                const status = error.response?.status || 500;
                const errorData = error.response?.data || error.message;
                console.error('HubSpot token refresh error:', errorData);

                throw new HttpException(status, `HubSpot token refresh error: ${JSON.stringify(errorData)}`);
            } else {
                console.error('Unexpected error getUserHubspotToken:', error.message || error);
                throw new HttpException(500, error.message || error);
            }
        }
    }
}

