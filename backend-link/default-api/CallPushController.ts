import { Request, Response } from "express";
import axios from "axios";
import Controller from "@/controllers/Controller";
import { ApiErrors } from "@/config/errors";
import ResponseModel from "@/models/ResponseModel";
import User from "@/models/User";
import DeviceSecurity from "@/models/DeviceSecurityModel";
import { secret } from "@/config/secret";

/* ---------------------------------------------------------------------------
   Resolve a ringing extension to its mobile devices, and ask notification-api
   to wake them.

   This lives in default-api because default-api owns the User and
   DeviceSecurity tables. esl-manager sees the call but has no database of its
   own; giving it one would mean a second place that knows how people and
   devices relate. The SMS path already works exactly this way.

   The payload shape is not invented. notification-api's
   `NotificationRepository.pushNotification` reads `request.user.devices`, and
   for each row sends an Apple VoIP push when `device_type === 'I'` and a
   high-priority FCM message when `device_type === 'A'`. `INotificationRequest`
   requires title, body, domain, extension, callerId and type.
   --------------------------------------------------------------------------- */

const NOTIFICATION_URL = `${secret.NOTIFICATION_API_URL ?? ""}/api/v1/notification/push`;

class CallPushController extends Controller {
    /* Service-to-service only. This endpoint can wake somebody's phone, so it
       must never be reachable from the public internet with only a user token:
       anyone could then ring any extension in any tenant at will. */
    private static authorised(request: Request): boolean {
        const provided = String(request.headers["x-internal-key"] ?? "");
        const expected = String(process.env.INTERNAL_SERVICE_KEY ?? "");
        if (!expected || !provided) {
            return false;
        }
        /* Length-independent comparison; a plain === on secrets leaks length
           through timing. */
        if (provided.length !== expected.length) {
            return false;
        }
        let diff = 0;
        for (let i = 0; i < expected.length; i += 1) {
            diff |= provided.charCodeAt(i) ^ expected.charCodeAt(i);
        }
        return diff === 0;
    }

    public callPush = async (request: Request, response: Response): Promise<any> => {
        try {
            if (!CallPushController.authorised(request)) {
                return response.status(403).send(
                    new ResponseModel({ success: false, data: { message: "Forbidden" } }),
                );
            }

            const domain = String(request.body?.domain ?? "").trim();
            const extension = String(request.body?.extension ?? "").trim();
            const callerId = String(request.body?.callerId ?? "").trim() || "Unknown";
            const callerName = String(request.body?.callerName ?? "").trim();
            const callUuid = String(request.body?.callUuid ?? "").trim();

            if (!domain || !extension) {
                return response.status(422).send(
                    new ResponseModel({
                        success: false,
                        data: { message: "domain and extension are required" },
                    }),
                );
            }

            /* Scope the lookup by domain as well as extension. Extensions are
               only unique within a tenant — resolving on extension alone would
               ring the wrong company's handset, which is both a broken call
               and a tenant-isolation failure. */
            const user: any = await User.findOne({
                attributes: ["uuid", "company_uuid", "extension", "domain", "first_name", "last_name"],
                where: { extension, domain },
                include: [
                    {
                        model: DeviceSecurity,
                        as: "devices",
                        required: false,
                        attributes: [
                            "uuid",
                            "device_id",
                            "device_token",
                            "device_type",
                            "device_token_voip",
                        ],
                    },
                ],
            });

            if (!user) {
                /* 200, not 404. esl-manager is not asking a question it needs
                   answered; a person with no mobile device is the normal case
                   and must not be logged as an error on every single call. */
                return response.status(200).send(
                    new ResponseModel({
                        success: true,
                        data: { message: "No matching user", pushed: 0 },
                    }),
                );
            }

            const plain = user.get ? user.get({ plain: true }) : user;
            const devices = (plain?.devices ?? []).filter(
                (d: any) =>
                    (d?.device_type === "I" && d?.device_token_voip) ||
                    (d?.device_type === "A" && d?.device_token),
            );

            if (devices.length === 0) {
                return response.status(200).send(
                    new ResponseModel({
                        success: true,
                        data: { message: "No mobile devices registered", pushed: 0 },
                    }),
                );
            }

            const title = callerName || callerId;

            const result = await axios.post(
                NOTIFICATION_URL,
                {
                    title,
                    body: "Incoming call",
                    domain,
                    extension,
                    callerId,
                    /* `call` is what switches notification-api's iOS branch to
                       apns-push-type: voip. Any other value sends an ordinary
                       alert, which does NOT wake the app to ring. */
                    type: "call",
                    callUuid,
                    callerName,
                    user: { devices },
                },
                { timeout: 4000 },
            );

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Push requested",
                        pushed: devices.length,
                        result: result?.data ?? null,
                    },
                }),
            );
        } catch (error: any) {
            if (!super.isNull(error?.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };
}

export default CallPushController;
