import secret from "@/config/secret";
import { HttpException } from "@/exceptions/HttpException";
import { IVoipNotificationPayload } from "@/interfaces/INotificationRequest";
import axios, { AxiosResponse } from 'axios';
import { google } from 'googleapis';
import path from "path";
import fs from "fs";

export class NotificationService {
    public static tokenFilePath = path.resolve(__dirname, '../../public/fcm_token.json');
    public static serviceAccountPath = path.resolve(__dirname, `../../public/${secret.FCM_SERVICE_ACCOUNT_FILE_NAME}`);
    public static pemFilePath = path.resolve(__dirname, `../../public/${secret.VOIP_PEM_FILE_NAME}`);

    public static async sendFcmNotification(
        deviceToken: string,
        request: any,
        sound: string = "default",
        type: string = "normal"
    ): Promise<any> {
        const maskedDeviceToken = deviceToken
            ? `${deviceToken.slice(0, 10)}...${deviceToken.slice(-6)}`
            : null;

        try {
            const deviceType = request?.deviceType; // W / A / I

            console.log(`🔹 sendFcmNotification CALLED`, {
                maskedDeviceToken,
                sound,
                type,
                deviceType,
                title: request?.title,
                body: request?.body,
                callerId: request?.callerId,
                extension: request?.extension,
                requestType: request?.type,
            });

            const accessToken = await this.getAccessToken();

            const projectId = secret.FCM_PROJECT_ID;
            const url = `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`;

            const title = request?.title || "";
            const body = request?.body || "";

            let dataAr: any = {};

            if (type === "call") {
                dataAr = {
                    callerId: String(request?.callerId || ""),
                    extension: String(request?.extension || ""),
                    type: String(request?.type || ""),
                };
            }

            const headers = {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json",
            };

            const message: any = {
                token: deviceToken,
                notification: {
                    title,
                    body,
                },
                data: dataAr,
            };

            // Android
            if (deviceType === "A") {
                message.android = {
                    priority: "high",
                    ttl: "60s",
                    notification: {
                        sound,
                    },
                };
            }

            // iOS normal push
            if (deviceType === "I") {
                message.apns = {
                    payload: {
                        aps: {
                            sound,
                        },
                    },
                    headers: {
                        "apns-priority": "10",
                        "apns-push-type": "alert",
                    },
                };
            }

            // Web push
            if (deviceType === "W") {
                message.webpush = {
                    notification: {
                        title,
                        body,
                    },
                };
            }

            if (deviceType === "I" && type === "call") {
                message.apns = {
                    payload: {
                        aps: {
                            "content-available": 1,
                            sound,
                        },
                    },
                    headers: {
                        "apns-priority": "10",
                        "apns-topic": `${secret.VOIP_APNS_TOPIC}`,
                        "apns-push-type": "voip",
                    },
                };
            }

            const data = {
                message,
            };

            console.log(`🚀 Sending FCM request`, {
                url,
                maskedDeviceToken,
                deviceType,
                type,
                payload: {
                    ...data,
                    message: {
                        ...data.message,
                        token: maskedDeviceToken,
                    },
                },
            });

            const startTime = Date.now();

            const response: AxiosResponse<any> = await axios.post(url, data, {
                headers,
            });

            const durationMs = Date.now() - startTime;

            console.log(`✅ FCM response received`, {
                status: response?.status,
                durationMs,
                data: response?.data,
            });

            return response.data;
        } catch (error: any) {
            console.log(`❌ FCM error`, {
                message: error?.message,
                status: error?.response?.status,
                responseData: error?.response?.data,
                maskedDeviceToken,
                stack: error?.stack,
            });

            return {
                status: error?.response?.status || error?.status || 422,
                error: `FCM error: ${error?.response?.data?.error?.message || error?.message
                    }`,
                responseData: error?.response?.data,
            };
        }
    }

    public static async sendIosVoipNotification(
        deviceToken: string,
        input: IVoipNotificationPayload
    ): Promise<any> {

        try {
            console.log(`🍎 iOS VoIP START`);

            const payload = {
                url: secret.VOIP_URL,
                device_token: deviceToken,
                voip_apns_topic: secret.VOIP_APNS_TOPIC,
                input: {
                    callerId: input?.callerId,
                    extension: input?.extension,
                    type: input?.type,
                },
            };

            console.log(`📤 VoIP request sent`);

            const response: AxiosResponse<any> = await axios.post(
                `${secret.VOIP_PUSH_API_URL}`,
                payload,
                {
                    headers: {
                        "Content-Type": "application/json",
                    },
                }
            );

            console.log(`✅ iOS VoIP SUCCESS`);

            return response.data;

        } catch (error: any) {
            console.error(`❌ iOS VoIP ERROR`, error?.response?.data || error?.message);

            throw new HttpException(422, `${error?.message}`);
        }
    }

    public static async getAccessToken(): Promise<string> {
        const tokenData: any = await this.getStoredToken();
        if (tokenData && tokenData?.expiry_time > Date.now() / 1000) {
            return tokenData?.access_token;
        }

        try {
            const auth = new google.auth.GoogleAuth({
                keyFile: this.serviceAccountPath,
                scopes: ['https://www.googleapis.com/auth/firebase.messaging'],
            });

            const client = await auth.getClient();
            const accessTokenResponse = await client.getAccessToken();

            if (!accessTokenResponse?.token) {
                throw new HttpException(422, `Failed to retrieve access token`);
            }

            const expiryTime = Math.floor(Date.now() / 1000) + 3600; // 1 hour expiry
            const newTokenData = { access_token: accessTokenResponse?.token, expiry_time: expiryTime };
            await this.storeToken(newTokenData);

            return accessTokenResponse?.token;
        } catch (error) {
            console.log(`Error fetching access token: ${error}`);
            throw new HttpException(422, `${error?.message}`);
        }
    }

    public static async storeToken(token: object) {
        fs.writeFileSync(this.tokenFilePath, JSON.stringify(token, null, 2), 'utf-8');
    }

    public static async getStoredToken(): Promise<object | null> {
        if (fs.existsSync(this.tokenFilePath)) {
            return JSON.parse(fs.readFileSync(this.tokenFilePath, 'utf-8'));
        }
        return null;
    }
}
