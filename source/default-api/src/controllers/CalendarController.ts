import { Request, Response } from "express";
import { ResponseModel } from "@/base/ResponseModel";
import { BaseController } from "@/base/BaseController";
import { IAuth, IRequest } from "@/interfaces/IRequest";
import { CalendarApiError, CalendarApiService } from "@/services/CalendarApiService";
import { VideoApiService } from "@/services/VideoApiService";
import CommonHelper from "@/helpers/CommonHelper";
import moment from "moment";
import User from "@/models/User";
import Company from "@/models/Company";
import { Op } from "sequelize";
import { SmsController } from "./SmsController";

export class CalendarController extends BaseController {
    private appendIntegrationDetails = async (payload: any, auth?: IAuth, request?: IRequest): Promise<any> => {
        const requestData = payload && typeof payload === "object" ? payload : {};
        const companyUuid = String(auth?.company_uuid ?? requestData?.company_uuid ?? "").trim();
        const websiteUuid = String(auth?.website_uuid ?? requestData?.website_uuid ?? "").trim();
        const requestOriginHeader = request?.headers?.origin;
        const requestRefererHeader = request?.headers?.referer;
        const origin = Array.isArray(requestOriginHeader) ? requestOriginHeader[0] : requestOriginHeader;
        const referer = Array.isArray(requestRefererHeader) ? requestRefererHeader[0] : requestRefererHeader;
        let googleDetails: Record<string, any> | null = null;
        let azureDetails: Record<string, any> | null = null;
        let callbackUrl: string | null = null;

        try {
            if (origin) {
                const parsedOrigin = new URL(origin);
                callbackUrl = `${parsedOrigin.protocol}//${parsedOrigin.host}/calendar`;
            } else if (referer) {
                const parsedReferer = new URL(referer);
                callbackUrl = `${parsedReferer.protocol}//${parsedReferer.host}/calendar`;
            }
        } catch (error: any) {
            callbackUrl = null;
        }

        if (companyUuid || websiteUuid) {
            [googleDetails, azureDetails] = await Promise.all([
                CommonHelper.getGoogleDetails(companyUuid || null, websiteUuid || null),
                CommonHelper.getAzureDetails(companyUuid || null, websiteUuid || null),
            ]);
        }

        return {
            ...requestData,
            google_details: googleDetails,
            azure_details: azureDetails,
            callback_url: requestData?.callback_url ?? callbackUrl,
        };
    };

    public connectCalendar = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            let calendar: any = request.body;
            calendar = await this.appendIntegrationDetails(calendar, req, request);

            const calendarApiResponse: any = await CalendarApiService.callCalendarApi(
                "calendar/connect",
                "POST",
                calendar, // Data if it's a POST request
                req,
            );
            calendarApiResponse.rerequest = calendar

            return response.status(200).json(calendarApiResponse.data);
        } catch (error: any) {
            if (error instanceof CalendarApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public disconnectCalendar = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            let calendar: any = request.body;
            calendar = await this.appendIntegrationDetails(calendar, req, request);

            const videoApiResponse = await VideoApiService.callVideoApi(
                "meeting/calendar/tokens",
                "POST",
                {},
                req
            );

            if (videoApiResponse?.data?.data?.result) {
                if (calendar.type === 'google') {
                    calendar.googleAccessToken = videoApiResponse?.data?.data?.result?.google;
                } else if (calendar.type === 'outlook') {
                    calendar.outlookAccessToken = videoApiResponse?.data?.data?.result?.outlook;
                }

                await VideoApiService.callVideoApi(
                    "meeting/save-access-token",
                    "POST",
                    {
                        type: calendar.type,
                        token: null
                    },
                    req
                );

                await CalendarApiService.callCalendarApi(
                    "calendar/disconnect",
                    "POST",
                    calendar,
                    req,
                );
            }

            return response.status(200).json(true);
        } catch (error: any) {
            if (error instanceof CalendarApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public saveAccessToken = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            let calendar: any = request.body;
            calendar = await this.appendIntegrationDetails(calendar, req, request);

            const calendarApiResponse: any = await CalendarApiService.callCalendarApi(
                "calendar/save-access-token",
                "POST",
                calendar, // Data if it's a POST request
                req,
            );
            calendarApiResponse.rerequest = calendar

            return response.status(200).json(calendarApiResponse.data);
        } catch (error: any) {
            if (error instanceof CalendarApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }    
    }

    public saveCalendarEventTask = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;
            const requestDomain = String(req?.domain ?? '').trim();
            let companyDbName = '';
            if (!requestDomain && req?.company_uuid) {
                const companyData: any = await Company.findOne({
                    attributes: ["db_name"],
                    where: { uuid: req.company_uuid },
                    raw: true,
                });
                companyDbName = String(companyData?.db_name ?? '').trim();
            }
            const derivedDomain = companyDbName ? companyDbName.replace("mcm_", "").concat(process.env.DOMAIN_SUFFIX ?? "").replace("@", ".") : "";
            const notificationDomain = requestDomain || derivedDomain;
            const requestMembers = Array.isArray(requestedData?.members) ? requestedData.members : [];
            let normalizedMembers: any[] = requestMembers;
            if (requestedData?.mode === 'AI') {
                const aiModeMembers = req?.email
                    ? [{
                        email: req?.email,
                        name: `${req?.first_name ?? ''} ${req?.last_name ?? ''}`.trim(),
                        type: 'USER',
                        user_uuid: req?.uuid,
                        invitation_sent: false
                    }]
                    : [];
                const mergedMembers = [...requestMembers, ...aiModeMembers];
                normalizedMembers = [];
                const seenMemberEmails = new Set<string>();
                for (const member of mergedMembers) {
                    const memberEmail = String(member?.email ?? '').trim().toLowerCase();
                    if (!memberEmail || seenMemberEmails.has(memberEmail)) {
                        continue;
                    }
                    seenMemberEmails.add(memberEmail);
                    normalizedMembers.push({
                        ...member,
                        email: String(member?.email ?? '').trim(),
                    });
                }
            }
            requestedData.hostName = `${req?.first_name} ${req?.last_name}`
            let returnResponse: object;
            let videoPayloadResponse: any;
            let startTimeUtc: any = await CommonHelper.toUtcConversion(requestedData?.startTime, requestedData?.timezone);
            let endTimeUtc: any = await CommonHelper.toUtcConversion(requestedData?.endTime, requestedData?.timezone);

            let eventTicketPayload: any = {
                referenceId: requestedData?.referenceId,
                name: requestedData?.name,
                timeRange: requestedData?.duration,
                startTime: startTimeUtc,
                startTimeLocal: requestedData?.startTime,
                description: requestedData?.description,
                category: requestedData?.category,
                mode: requestedData?.mode,
                callerId: requestedData?.callerId ?? req?.caller_id,
                number: requestedData?.number ?? null,
                didNumber: requestedData?.didNumber ?? null,
                sipCallId: requestedData?.sipCallId ?? null,
                source: requestedData?.source,
                contactId: requestedData?.contactId,
                reminder: requestedData?.reminder,
                reminderStatus: requestedData?.reminderStatus,
                reminderMode: requestedData?.reminderMode,
                members: requestedData?.mode === 'AI' ? [] : normalizedMembers,
                timezone: requestedData?.timezone,
                duration: requestedData?.duration,
                requestStatus: requestedData?.requestStatus,
                details: requestedData?.details
            }

            if (requestedData?.eventTaskId) {
                eventTicketPayload.eventTaskId = requestedData?.eventTaskId;
            }

            const emails = normalizedMembers.map((m: { email: any; }) => m.email);

            const existingUsers = await User.findAll({
                where: { email: { [Op.in]: emails } }
            });

            const userMap = new Map(existingUsers.map(u => [u.email, u.uuid]));
            for (let member of normalizedMembers) {
                if (userMap.has(member.email)) {
                    member.user_uuid = userMap.get(member.email);
                }
            }

            if (requestedData?.category === 'EVENT') {
                eventTicketPayload.endTime = moment(eventTicketPayload?.startTime).add(requestedData?.duration, "minutes").toDate();
            }
            eventTicketPayload = await this.appendIntegrationDetails(eventTicketPayload, req, request);

            const eventTicketSaveResponse = await CalendarApiService.callCalendarApi(
                "calendar/event-task/save",
                "POST",
                eventTicketPayload,
                req,
            );

            const eventTaskResult = eventTicketSaveResponse?.data?.data?.result;
            const reminderModes = Array.isArray(eventTaskResult?.reminderMode) ? eventTaskResult.reminderMode : [];
            const hasNotificationReminder = reminderModes.some((mode: any) => String(mode).toUpperCase() === 'NOTIFICATION');
            const hasEmailReminder = reminderModes.some((mode: any) => String(mode).toUpperCase() === 'EMAIL');

            if (requestedData?.category === 'TASK' && (hasNotificationReminder || hasEmailReminder)) {
                const assignedMembers = Array.isArray(eventTaskResult?.assignTo) && eventTaskResult?.assignTo?.length
                    ? eventTaskResult.assignTo
                    : normalizedMembers;
                const memberEmails = assignedMembers.map((member: any) => member?.email).filter((email: string) => Boolean(email));

                const membersWithProfile: any[] = memberEmails.length
                    ? await User.findAll({
                        attributes: ['email', 'extension', 'caller_id'],
                        where: {
                            email: {
                                [Op.in]: memberEmails
                            }
                        },
                        raw: true
                    })
                    : [];

                const memberProfileMap: Map<string, any> = new Map(
                    membersWithProfile.map((member: any) => [member?.email, member])
                );

                const taskName = eventTaskResult?.name ?? requestedData?.name ?? 'Task';
                const taskDate = eventTaskResult?.startTime
                    ? moment(eventTaskResult?.startTime).format('YYYY-MM-DD HH:mm:ss')
                    : '';
                const taskStartUtc = eventTaskResult?.startTime
                    ? (requestedData?.mode === 'AI'
                        ? moment(eventTaskResult?.startTime).format('YYYY-MM-DD HH:mm:ss')
                        : eventTaskResult?.startTime)
                    : null;
                const isTaskUpdate = Boolean(requestedData?.eventTaskId);
                const notificationDescription = isTaskUpdate
                    ? (taskDate ? `Your assigned task "${taskName}" has been updated. Task date: ${taskDate}` : `Your assigned task "${taskName}" has been updated.`)
                    : (taskDate ? `"${taskName}" task assigned to you. Task date: ${taskDate}` : `"${taskName}" task assigned to you`);
                const taskEmailSubject = isTaskUpdate ? 'Task Updated' : 'Task Assigned';

                for (const member of assignedMembers) {
                    if (!member?.email) {
                        continue;
                    }

                    const memberProfile = memberProfileMap.get(member?.email);
                    const notificationPayloadData: any = {
                        type: 'calendar_task',
                        email_notification: hasEmailReminder
                            ? {
                                subject: taskEmailSubject,
                                body: 'TASK_REMINDER_NOTIFICATION',
                                template: true,
                                data: {
                                    name: taskName,
                                    description: notificationDescription,
                                    startUtc: taskStartUtc,
                                    status: eventTaskResult?.status ?? null,
                                    support_email: process.env.SUPPORT_EMAIL ?? "support@example.com",
                                    year: new Date().getFullYear()
                                }
                            }
                            : null,
                        socket_notification: hasNotificationReminder
                            ? {
                                data: {
                                    domain: notificationDomain,
                                    extension: memberProfile?.extension ?? req?.extension,
                                    type: 'calendar_task',
                                    from: 'INTERNAL',
                                    didNumber: memberProfile?.caller_id ?? req?.caller_id,
                                    time: new Date(),
                                    description: notificationDescription,
                                    category: eventTaskResult?.category ?? null,
                                    startUtc: taskStartUtc,
                                    eventTaskId: eventTaskResult?._id ?? requestedData?.eventTaskId ?? null
                                }
                            }
                            : null,
                        sms_notification: null
                    };

                    await SmsController.sendNotification(notificationPayloadData, member?.email, null, request, req?.company_uuid ?? null);
                }
            }

            if (requestedData?.requestStatus === 'CALLBACK_SCHEDULED') {
                let notificationPayloadData: any = {
                    type: 'campaign_callback_scheduled',
                    email_notification: {
                        subject: 'Callback Rescheduled',
                        body: 'CAMPAIGN_CALLBACK_SCHEDULED_NOTIFICATION',
                        template: true,
                        data: {
                            name: `${req.first_name} ${req.last_name}`,
                            didNumber: req?.caller_id,
                            startUtc: requestedData?.mode === 'AI' ? moment(startTimeUtc).format('YYYY-MM-DD HH:mm:ss') : startTimeUtc,
                            contactName: requestedData?.details?.contactName,
                            contactPhone: requestedData?.details?.contactPhone
                        }
                    },
                    socket_notification: {
                        data: {
                            domain: notificationDomain,
                            extension: req?.extension,
                            type: 'campaign_callback_scheduled',
                            from: 'INTERNAL',
                            didNumber: req?.caller_id,
                            category: requestedData?.category,
                            meetingId: videoPayloadResponse?.data?.result.meetingId,
                            startUtc: requestedData?.mode === 'AI' ? moment(startTimeUtc).format('YYYY-MM-DD HH:mm:ss') : startTimeUtc,
                            endUtc: endTimeUtc,
                            time: new Date(),
                            description: `You have a scheduled call with ${requestedData?.details?.contactName}/${requestedData?.details?.contactPhone} at ${requestedData?.startTime}`,
                            eventTaskId: eventTaskResult?._id ?? requestedData?.eventTaskId ?? null
                        }
                    },
                    // sms_notification: {
                    //     data: {
                    //         body: `You have a scheduled call with ${requestedData?.details?.contactName}/${requestedData?.details?.contactPhone} at ${requestedData?.startTime}`
                    //     }
                    // }
                }

                await SmsController.sendNotification(notificationPayloadData, req?.email, null, request, req?.company_uuid ?? null);
            }
            returnResponse = eventTicketSaveResponse.data;

            return response.status(200).json(returnResponse);
        } catch (error: any) {
            if (error instanceof CalendarApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    })
                );
            }
        }
    };

    public saveScheduleTaskWebhook = async (request: IRequest, response: Response) => {
        try {
            let eventTaskRequest: any = request.body;
            eventTaskRequest = await this.appendIntegrationDetails(eventTaskRequest, undefined, request);

            const calendarApiResponse = await CalendarApiService.callCalendarApi(
                "calendar/webhook/schedule/task",
                "POST",
                eventTaskRequest
            );

            return response.status(200).json(calendarApiResponse?.data);
        } catch (error: any) {
            if (error instanceof CalendarApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public eventTaskList = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            let eventTaskRequest: any = request.body;
            eventTaskRequest = await this.appendIntegrationDetails(eventTaskRequest, req, request);

            const calendarApiResponse = await CalendarApiService.callCalendarApi(
                "calendar/event-task/list",
                "POST",
                eventTaskRequest,
                req
            );

            const rows: any[] = calendarApiResponse?.data?.data?.result?.rows ?? [];

            if (Array.isArray(rows) && rows.length > 0) {
                const createdByIds: string[] = [...new Set(
                    rows
                        .map((row: any) => row?.createdById)
                        .filter((createdById: any) => Boolean(createdById))
                )];

                if (createdByIds.length > 0) {
                    const users: any[] = await User.findAll({
                        where: {
                            uuid: { [Op.in]: createdByIds }
                        },
                        attributes: ["uuid", "first_name", "last_name", "email", "extension"],
                        raw: true
                    });

                    const usersByUuid = new Map(
                        users.map((user: any) => [
                            user.uuid,
                            {
                                uuid: user.uuid,
                                name: `${user?.first_name ?? ""} ${user?.last_name ?? ""}`.trim(),
                                email: user.email,
                                extension: user.extension
                            }
                        ])
                    );

                    rows.forEach((row: any) => {
                        row.createdByDetails = usersByUuid.get(row?.createdById) ?? null;
                    });
                }
            }

            return response.status(200).json(calendarApiResponse?.data);
        } catch (error: any) {
            if (error instanceof CalendarApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    }

    public eventTaskDetailById = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            let requestedData: any = request.body;
            requestedData = await this.appendIntegrationDetails(requestedData, req, request);
            const queryParams = request.params;
            const calendarApiResponse: any = await CalendarApiService.callCalendarApi(
                `calendar/event-task/detail/${queryParams?.eventTaskId}`,
                "POST",
                requestedData, // Data if it's a POST request
                req
            );

            let meetingId: string = calendarApiResponse?.data?.data?.result[0]?.referenceId;

            const meetingDetailResponse = await VideoApiService.callVideoApi(
                `meeting/detail/${meetingId}`,
                "POST",
                requestedData, // Data if it's a POST request
                req
            );

            calendarApiResponse.data.data.result[0].meetingDetail = meetingDetailResponse?.data?.data?.result[0];

            return response.status(200).json(calendarApiResponse.data);
        } catch (error: any) {
            if (error instanceof CalendarApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    })
                );
            }
        }
    };

    public removeEventTask = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            let eventTaskRequest: any = request.body;
            eventTaskRequest = await this.appendIntegrationDetails(eventTaskRequest, req, request);

            const calendarApiResponse = await CalendarApiService.callCalendarApi(
                "calendar/event-task/remove",
                "DELETE",
                eventTaskRequest,
                req
            );

            return response.status(200).json(calendarApiResponse?.data);
        } catch (error: any) {
            if (error instanceof CalendarApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    }

    public updateEventTaskStatus = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            let eventTaskRequest: any = request.body;
            eventTaskRequest = await this.appendIntegrationDetails(eventTaskRequest, req, request);

            const calendarApiResponse = await CalendarApiService.callCalendarApi(
                "calendar/event-task/update-status",
                "POST",
                eventTaskRequest,
                req
            );

            const eventTaskResult = calendarApiResponse?.data?.data?.result;
            if (eventTaskResult) {
                const reminderModes = Array.isArray(eventTaskResult?.reminderMode) ? eventTaskResult.reminderMode : [];
                const hasNotificationReminder = reminderModes.length === 0
                    ? true
                    : reminderModes.some((mode: any) => String(mode).toUpperCase() === 'NOTIFICATION');
                const hasEmailReminder = reminderModes.some((mode: any) => String(mode).toUpperCase() === 'EMAIL');

                if (hasNotificationReminder || hasEmailReminder) {
                    const assignedMembers = Array.isArray(eventTaskResult?.assignTo) ? eventTaskResult.assignTo : [];
                    const memberEmails = Array.from(
                        new Set(
                            assignedMembers
                                .map((member: any) => member?.email)
                                .filter((email: string) => Boolean(email))
                        )
                    ) as string[];

                    const membersWithProfile: any[] = memberEmails.length
                        ? await User.findAll({
                            attributes: ['email', 'extension', 'caller_id'],
                            where: {
                                email: {
                                    [Op.in]: memberEmails
                                }
                            },
                            raw: true
                        })
                        : [];

                    const memberProfileMap: Map<string, any> = new Map(
                        membersWithProfile.map((member: any) => [member?.email, member])
                    );

                    const taskName = eventTaskResult?.name ?? 'Task';
                    const taskDate = eventTaskResult?.startTime
                        ? moment(eventTaskResult?.startTime).format('YYYY-MM-DD HH:mm:ss')
                        : '';
                    const taskStatus = eventTaskResult?.status ? String(eventTaskResult?.status).replace(/_/g, ' ') : 'UPDATED';
                    const notificationDescription = taskDate
                        ? `"${taskName}" status updated to "${taskStatus}". Task date: ${taskDate}`
                        : `"${taskName}" status updated to "${taskStatus}".`;

                    for (const member of assignedMembers) {
                        if (!member?.email) {
                            continue;
                        }

                        const memberProfile = memberProfileMap.get(member?.email);
                        const notificationPayloadData: any = {
                            type: 'calendar_task',
                            email_notification: hasEmailReminder
                                ? {
                                    subject: 'Task Status Updated',
                                    body: 'TASK_REMINDER_NOTIFICATION',
                                    template: true,
                                    data: {
                                        name: taskName,
                                        description: notificationDescription,
                                        startUtc: eventTaskResult?.startTime ?? null,
                                        status: eventTaskResult?.status ?? null,
                                        support_email: process.env.SUPPORT_EMAIL ?? "support@example.com",
                                        year: new Date().getFullYear()
                                    }
                                }
                                : null,
                            socket_notification: hasNotificationReminder
                                ? {
                                    data: {
                                        domain: req?.domain,
                                        extension: memberProfile?.extension ?? req?.extension,
                                        type: 'calendar_task',
                                        from: 'INTERNAL',
                                        didNumber: memberProfile?.caller_id ?? req?.caller_id,
                                        time: new Date(),
                                        description: notificationDescription,
                                        category: eventTaskResult?.category ?? null,
                                        startUtc: eventTaskResult?.startTime ?? null,
                                        status: eventTaskResult?.status ?? null,
                                        eventTaskId: eventTaskResult?._id ?? null
                                    }
                                }
                                : null,
                            sms_notification: null
                        };

                        await SmsController.sendNotification(notificationPayloadData, member?.email, null, request, req?.company_uuid ?? null);
                    }
                }
            }

            return response.status(200).json(calendarApiResponse?.data);
        } catch (error: any) {
            if (error instanceof CalendarApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    }

    public assignEventTaskMembers = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            let eventTaskRequest: any = request.body;
            eventTaskRequest = await this.appendIntegrationDetails(eventTaskRequest, req, request);

            const calendarApiResponse = await CalendarApiService.callCalendarApi(
                "calendar/event-task/assign-members",
                "POST",
                eventTaskRequest,
                req
            );

            const eventTaskResult = calendarApiResponse?.data?.data?.result;
            const reminderModes = Array.isArray(eventTaskResult?.reminderMode) ? eventTaskResult.reminderMode : [];
            const hasNotificationReminder = reminderModes.some((mode: any) => String(mode).toUpperCase() === 'NOTIFICATION');
            const hasEmailReminder = reminderModes.some((mode: any) => String(mode).toUpperCase() === 'EMAIL');

            if (eventTaskResult && eventTaskResult?.category === 'TASK' && (hasNotificationReminder || hasEmailReminder)) {
                const assignedMembers = Array.isArray(eventTaskResult?.assignTo) ? eventTaskResult.assignTo : [];
                const memberEmails = assignedMembers.map((member: any) => member?.email).filter((email: string) => Boolean(email));

                const membersWithProfile: any[] = memberEmails.length
                    ? await User.findAll({
                        attributes: ['email', 'extension', 'caller_id'],
                        where: {
                            email: {
                                [Op.in]: memberEmails
                            }
                        },
                        raw: true
                    })
                    : [];

                const memberProfileMap: Map<string, any> = new Map(
                    membersWithProfile.map((member: any) => [member?.email, member])
                );

                const taskName = eventTaskResult?.name;
                const taskDate = eventTaskResult?.startTime ? moment(eventTaskResult?.startTime).format('YYYY-MM-DD HH:mm:ss') : '';
                const notificationDescription = taskDate ? `"${taskName}" task assigned to you. Task date: ${taskDate}` : `"${taskName}" task assigned to you`;

                for (const member of assignedMembers) {
                    if (!member?.email) {
                        continue;
                    }

                    const memberProfile = memberProfileMap.get(member?.email);
                    let notificationPayloadData: any = {
                        type: 'calendar_task',
                        email_notification: hasEmailReminder
                            ? {
                                subject: 'Task Assigned',
                                body: 'TASK_REMINDER_NOTIFICATION',
                                template: true,
                                data: {
                                    name: taskName,
                                    description: notificationDescription,
                                    startUtc: eventTaskResult?.startTime ?? null,
                                    endUtc: eventTaskResult?.endTime ?? null,
                                    support_email: process.env.SUPPORT_EMAIL ?? "support@example.com",
                                    year: new Date().getFullYear()
                                }
                            }
                            : null,
                        socket_notification: hasNotificationReminder
                            ? {
                                data: {
                                    domain: req?.domain,
                                    extension: memberProfile?.extension ?? req?.extension,
                                    type: 'calendar_task',
                                    from: 'INTERNAL',
                                    didNumber: memberProfile?.caller_id ?? req?.caller_id,
                                    time: new Date(),
                                    description: notificationDescription,
                                    category: eventTaskResult?.category ?? null,
                                    startUtc: eventTaskResult?.startTime ?? null,
                                    eventTaskId: eventTaskResult?._id ?? eventTaskRequest?.eventTaskId ?? null
                                }
                            }
                            : null,
                        sms_notification: null
                        // sms_notification: {
                        //     data: {
                        //         body: notificationDescription
                        //     }
                        // }
                    }

                    await SmsController.sendNotification(notificationPayloadData, member?.email, null, request, req?.company_uuid ?? null);
                }
            }

            return response.status(200).json(calendarApiResponse?.data);
        } catch (error: any) {
            if (error instanceof CalendarApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    }
}
