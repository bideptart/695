import { HttpException } from "@/exceptions/HttpException";
import { IEmailMessage, IEmailSend, INormalNotificationRequest, INotificationRequest, ISendEmailNotificationRequest } from "@/interfaces/INotificationRequest";
import { NotificationService } from "@/services/NotificationService";
import secret from "@/config/secret";
import sgMail from "@sendgrid/mail";
import { EmailService } from "@/services/EmailService";
import CommonHelper from "@/helpers/CommonHelper";

export class NotificationRepository {

    public static async pushNotification(request: INotificationRequest): Promise<any> {
        console.log(`START pushNotification | devices: ${request?.user?.devices?.length || 0}`);

        try {
            const devices: Array<any> = request?.user?.devices || [];
            let responseAr: any = [];

            for (let device of devices) {

                if (device?.device_type === 'I') {
                    let response = await NotificationService.sendIosVoipNotification(
                        device?.device_token_voip,
                        request
                    );

                    if (response?.status === false) {
                        console.error(`iOS push failed`, response?.message || response);
                    }

                    responseAr.push(response);
                }

                if (device?.device_type === 'A') {
                    let response: any;
                    try {
                        response = await NotificationService.sendFcmNotification(
                            device?.device_token,
                            { ...request, deviceType: device?.device_type, },
                            '',
                            'call'
                        );

                        responseAr.push(response);
                    } catch (err: any) {
                        responseAr.push(err?.message || err);
                        console.error(`Android push failed`, err?.message);
                    }
                }
            }

            console.log(`COMPLETE pushNotification`);

            return responseAr;

        } catch (error: any) {
            console.error(`ERROR pushNotification`, error?.message);
            throw new HttpException(422, `Error sending push notification: ${error?.message}`);
        }
    }

    public static async normalPushNotification(
        request: INormalNotificationRequest
    ): Promise<any> {
        try {
            const sound = "default";
            const type = "normal";

            const devices = request?.user?.devices || [];

            console.log(`🔹 normalPushNotification CALLED`, {
                title: request?.title,
                body: request?.body,
                callerId: request?.callerId,
                extension: request?.extension,
                domain: request?.domain,
                notificationType: request?.type,
                userUuid: request?.user?.uuid,
                companyUuid: request?.user?.company_uuid,
                devicesCount: devices.length,
            });

            if (!devices.length) {
                console.log(`⚠️ No devices found for user`, {
                    userUuid: request?.user?.uuid,
                    extension: request?.extension,
                    domain: request?.domain,
                });

                return {
                    status: false,
                    message: "No devices found for this user",
                    data: [],
                };
            }

            const responseAr: any[] = [];

            for (const [index, device] of devices.entries()) {
                console.log(`📱 Processing device`, {
                    index,
                    hasDeviceToken: !!device?.device_token,
                    deviceType: device?.device_type,
                    platform: device?.platform,
                });

                if (!device?.device_token) {
                    console.log(`⚠️ Skipping device because device_token missing`, {
                        index,
                    });
                    continue;
                }

                const result = await NotificationService.sendFcmNotification(
                    device.device_token,
                    {
                        ...request,
                        deviceType: device?.device_type,

                    },
                    sound,
                    type
                );

                console.log(`✅ FCM send result`, {
                    index,
                    result,
                });

                responseAr.push({
                    index,
                    deviceType: device?.device_type,
                    result,
                });
            }

            console.log(`✅ normalPushNotification COMPLETED`, {
                totalDevices: devices.length,
                sentCount: responseAr.length,
            });

            return {
                status: true,
                message: "Push notifications sent successfully",
                data: responseAr,
            };
        } catch (error: any) {
            console.log(`❌ Error sending push notification`, {
                message: error?.message,
                stack: error?.stack,
            });

            throw new HttpException(
                422,
                `Error sending push notification: ${error?.message}`
            );
        }
    }

    public static async sendEmail(request: IEmailSend): Promise<any> {
        try {

            sgMail.setApiKey(secret.SENDGRID_SECRET);

            const data: IEmailMessage = {
                to: request?.email, // Recipient's email
                from: secret.SENDGRID_FROM, // Sender's email
                subject: request.subject,
                text: request?.body,
                html: request?.body || undefined,
            };

            const response = await sgMail.send(data);
            console.log(`Email sent: ${response[0]?.statusCode}`);
        } catch (error) {
            throw new HttpException(422, `${error?.message}`);
        }
    }

    public static async sendEmailNotification(request: ISendEmailNotificationRequest): Promise<any> {
        try {
            // console.log('[sendEmailNotification] Starting email send process...');
            // console.log('Incoming request:', JSON.stringify(request, null, 2));

            let templateName: string | null = null;

            if (request?.service_type === 'SENDGRID') {
                // console.log('Using SENDGRID service...');
                const dataObj = request?.data;
                // console.log('SENDGRID data object:', JSON.stringify(dataObj, null, 2));

                if (dataObj?.template) {
                    // console.log(`Template detected: ${dataObj.template}`);
                    if (dataObj?.body) {
                        templateName = await CommonHelper.toCamelCase(dataObj?.body);
                        // console.log(`Converted body to templateName: ${templateName}`);
                    }
                } else {
                    console.warn('No template found in SENDGRID data object.');
                }

                let templateFolder = dataObj?.template_folder
                    ? await CommonHelper.toCamelCase(dataObj?.template_folder)
                    : null;

                // console.log(`Template folder: ${templateFolder || 'N/A'}`);

                // console.log('Sending email via SendGrid...');
                const response = await EmailService.sendGridEmail(
                    dataObj?.to,
                    dataObj?.subject,
                    dataObj?.body,
                    dataObj?.template,
                    dataObj?.data,
                    templateName,
                    templateFolder,
                    dataObj?.sendgrid_details
                );

                // console.log('SENDGRID email response:', response);
                return response;
            }

            if (request?.service_type === 'SMTP') {
                // console.log('Using SMTP service...');
                const dataObj = request?.data;
                // console.log('SMTP data object:', JSON.stringify(dataObj, null, 2));

                if (dataObj?.body) {
                    templateName = await CommonHelper.toCamelCase(dataObj?.body);
                    // console.log(` Converted body to templateName: ${templateName}`);
                }

                let templateFolder = dataObj?.template_folder
                    ? await CommonHelper.toCamelCase(dataObj?.template_folder)
                    : null;

                console.log(`Template folder: ${templateName || 'N/A'}`);

                // console.log(' Sending email via SMTP...');
                const response = await EmailService.smtpEmail(
                    dataObj?.to,
                    dataObj?.subject,
                    dataObj?.body,
                    dataObj?.template,
                    dataObj?.data,
                    templateName,
                    templateFolder,
                    dataObj?.smtp_details
                );

                console.log('SMTP email response:', response);
                return response;
            }

            // console.warn('Unknown or missing service_type in request.');
            return false;

        } catch (error: any) {
            console.error('[sendEmailNotification] Error occurred:', error);
            throw new HttpException(422, `${error?.message}`);
        }
    }

}
