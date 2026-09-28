import { HttpException } from "@/exceptions/HttpException";
import CommonHelper from "@/helpers/CommonHelper";
import { Calendar } from "@/models/CalendarModel";
import { EventTask } from "@/models/EventTaskModel";
import { EventTaskReminder } from "@/models/EventTaskReminderModel";
import { RecurringTaskModal } from "@/models/RecurringTaskModel";
import { CalendarRepository } from "@/repositories/CalendarRepository";
import { SocketApiService } from "@/services/SocketApiService";
import moment from "moment-timezone";
import mongoose from "mongoose";

export class EventTaskRepository {
  private static normalizeModeFilter(mode: any): string[] {
    if (!mode) {
      return [];
    }

    return Array.isArray(mode) ? mode : [mode];
  }

  private static buildEventTaskFilterByKey(requestData: any): any | null {
    if (requestData?.referenceId) {
      return { referenceId: requestData.referenceId };
    }

    if (
      requestData?.eventTaskId &&
      mongoose.Types.ObjectId.isValid(requestData.eventTaskId)
    ) {
      return { _id: new mongoose.Types.ObjectId(requestData.eventTaskId) };
    }

    return null;
  }

  private static async getPendingTaskCountForUser(
    companyId: string | null | undefined,
    targetUserId: string,
  ): Promise<number> {
    if (!companyId || !targetUserId) {
      return 0;
    }

    return EventTask.countDocuments({
      category: "TASK",
      status: { $ne: "COMPLETED" },
      $or: [
        {
          companyId,
          createdById: targetUserId,
        },
        {
          assignTo: {
            $elemMatch: { userId: targetUserId },
          },
        },
      ],
    });
  }

  private static async emitTaskCountUpdateForUsers(
    companyId: string | null | undefined,
    userIds: Array<string | null | undefined>,
  ): Promise<void> {
    if (!companyId) {
      return;
    }

    const uniqueUserIds = Array.from(
      new Set(userIds.filter(Boolean) as string[]),
    );
    for (const targetUserId of uniqueUserIds) {
      const pendingTaskCount = await this.getPendingTaskCountForUser(
        companyId,
        targetUserId,
      );
      const payload = {
        socketId: [targetUserId],
        emitter: "task-count-update",
        data: {
          pending_task_count: pendingTaskCount,
        },
      };
      SocketApiService.callSocketApi("event-task/count", "POST", payload);
    }
  }

  private static resolveEventTaskEndTime(eventTask: any): string {
    const startTime = moment(eventTask?.startTime);
    if (!startTime.isValid()) {
      return moment().toISOString();
    }

    const explicitEndTime = moment(eventTask?.endTime);
    if (explicitEndTime.isValid()) {
      return explicitEndTime.toISOString();
    }

    const fallbackMinutesRaw = Number(
      eventTask?.duration || eventTask?.timeRange || 30,
    );
    const fallbackMinutes =
      Number.isFinite(fallbackMinutesRaw) && fallbackMinutesRaw > 0
        ? fallbackMinutesRaw
        : 30;

    return startTime.clone().add(fallbackMinutes, "minutes").toISOString();
  }

  private static async getCalendarAccessForUser(
    createdById: string | null | undefined,
    companyId: string | null | undefined,
  ): Promise<any> {
    if (!createdById || !companyId) {
      return null;
    }

    return Calendar.findOne({
      userId: createdById,
      companyId,
    })
      .select(
        "googleAccessToken googleCalendarId outlookAccessToken outlookCalendarId",
      )
      .lean();
  }

  private static async syncEventTaskToCalendars(
    eventTask: any,
    requestData: any,
  ): Promise<any> {
    try {
      const calendarAccess = await this.getCalendarAccessForUser(
        eventTask?.createdById,
        eventTask?.companyId,
      );
      console.log(
        "EventTaskRepository ~ syncEventTaskToCalendars ~ calendarAccess:",
        calendarAccess,
      );

      if (
        !calendarAccess?.googleAccessToken &&
        !calendarAccess?.outlookAccessToken
      ) {
        return eventTask;
      }

      const startTime = moment(eventTask?.startTime);
      if (!startTime.isValid()) {
        return eventTask;
      }

      const basePayload: any = {
        origin: requestData?.origin,
        name: eventTask?.name,
        startTime: startTime.toISOString(),
        endTime: this.resolveEventTaskEndTime(eventTask),
        timezone:
          eventTask?.timezone || requestData?.timezone || "Asia/Calcutta",
        eventLink: eventTask?.description || "",
        google_details: requestData?.google_details,
        azure_details: requestData?.azure_details,
      };

      const members = ((eventTask?.assignTo as Array<any>) || [])
        .filter((member) => Boolean(member?.email))
        .map((member) => ({
          email: member.email,
          name: member.name || member.email,
        }));

      const updateFields: Record<string, any> = {};

      if (calendarAccess?.googleAccessToken) {
        try {
          let googleResponse: any;
          if (eventTask?.googleEventId) {
            const googlePayload: any = {
              ...basePayload,
              members: members.map((member) => ({ email: member.email })),
              googleAccessToken: calendarAccess.googleAccessToken,
              googleCalendarId: calendarAccess.googleCalendarId,
            };
            googlePayload.googleEventId = eventTask.googleEventId;
            googleResponse =
              await CalendarRepository.calendarEventUpdate(googlePayload);
          } else {
            const googlePayload: any = {
              ...basePayload,
              members,
              googleAccessToken: calendarAccess.googleAccessToken,
              googleCalendarId: calendarAccess.googleCalendarId,
            };
            googleResponse =
              await CalendarRepository.calendarEventCreate(googlePayload);
          }

          const nextGoogleEventId =
            googleResponse?.googleEventId || eventTask?.googleEventId;
          const nextGoogleCalendarId =
            googleResponse?.googleCalendarId ||
            calendarAccess?.googleCalendarId;

          if (
            nextGoogleCalendarId &&
            nextGoogleCalendarId !== calendarAccess?.googleCalendarId
          ) {
            await Calendar.findOneAndUpdate(
              {
                userId: eventTask?.createdById,
                companyId: eventTask?.companyId,
              },
              {
                $set: { googleCalendarId: nextGoogleCalendarId },
              },
              { new: true },
            );
          }

          if (
            nextGoogleEventId &&
            nextGoogleEventId !== eventTask?.googleEventId
          ) {
            updateFields.googleEventId = nextGoogleEventId;
          }
        } catch (googleError: any) {
          console.error(
            "EventTaskRepository ~ syncEventTaskToCalendars ~ google sync error:",
            googleError?.message || googleError,
          );
        }
      }

      if (calendarAccess?.outlookAccessToken) {
        try {
          let outlookResponse: any;
          if (eventTask?.outlookEventId) {
            const outlookPayload: any = {
              ...basePayload,
              members: members.map((member) => ({
                emailAddress: {
                  address: member.email,
                  name: member.name || member.email,
                },
                type: "required",
              })),
              outlookAccessToken: calendarAccess.outlookAccessToken,
              outlookCalendarId: calendarAccess.outlookCalendarId,
            };
            outlookPayload.outlookEventId = eventTask.outlookEventId;
            outlookResponse =
              await CalendarRepository.calendarEventUpdate(outlookPayload);
          } else {
            const outlookPayload: any = {
              ...basePayload,
              members,
              outlookAccessToken: calendarAccess.outlookAccessToken,
              outlookCalendarId: calendarAccess.outlookCalendarId,
            };
            outlookResponse =
              await CalendarRepository.calendarEventCreate(outlookPayload);
          }

          const nextOutlookEventId =
            outlookResponse?.outlookEventId || eventTask?.outlookEventId;
          const nextOutlookCalendarId =
            outlookResponse?.outlookCalendarId ||
            calendarAccess?.outlookCalendarId;

          if (
            nextOutlookCalendarId &&
            nextOutlookCalendarId !== calendarAccess?.outlookCalendarId
          ) {
            await Calendar.findOneAndUpdate(
              {
                userId: eventTask?.createdById,
                companyId: eventTask?.companyId,
              },
              {
                $set: { outlookCalendarId: nextOutlookCalendarId },
              },
              { new: true },
            );
          }

          if (
            nextOutlookEventId &&
            nextOutlookEventId !== eventTask?.outlookEventId
          ) {
            updateFields.outlookEventId = nextOutlookEventId;
          }
        } catch (outlookError: any) {
          console.error(
            "EventTaskRepository ~ syncEventTaskToCalendars ~ outlook sync error:",
            outlookError?.message || outlookError,
          );
        }
      }

      if (Object.keys(updateFields).length > 0) {
        const syncedTask = await EventTask.findByIdAndUpdate(
          eventTask?._id,
          {
            $set: updateFields,
          },
          { new: true },
        );
        return syncedTask || { ...eventTask, ...updateFields };
      }
    } catch (error: any) {
      console.error(
        "EventTaskRepository ~ syncEventTaskToCalendars ~ error:",
        error?.message || error,
      );
    }

    return eventTask;
  }

  private static async removeEventTaskFromCalendars(
    eventTask: any,
    requestData: any,
  ): Promise<void> {
    try {
      const calendarAccess = await this.getCalendarAccessForUser(
        eventTask?.createdById,
        eventTask?.companyId,
      );

      if (
        eventTask?.googleEventId &&
        calendarAccess?.googleAccessToken &&
        calendarAccess?.googleCalendarId
      ) {
        try {
          await CalendarRepository.calendarEventDelete({
            origin: requestData?.origin,
            googleAccessToken: calendarAccess.googleAccessToken,
            googleCalendarId: calendarAccess.googleCalendarId,
            googleEventId: eventTask.googleEventId,
            google_details: requestData?.google_details,
          });
        } catch (googleError: any) {
          console.error(
            "EventTaskRepository ~ removeEventTaskFromCalendars ~ google delete error:",
            googleError?.message || googleError,
          );
        }
      }

      if (
        eventTask?.outlookEventId &&
        calendarAccess?.outlookAccessToken &&
        calendarAccess?.outlookCalendarId
      ) {
        try {
          await CalendarRepository.calendarEventDelete({
            origin: requestData?.origin,
            outlookAccessToken: calendarAccess.outlookAccessToken,
            outlookCalendarId: calendarAccess.outlookCalendarId,
            outlookEventId: eventTask.outlookEventId,
            azure_details: requestData?.azure_details,
          });
        } catch (outlookError: any) {
          console.error(
            "EventTaskRepository ~ removeEventTaskFromCalendars ~ outlook delete error:",
            outlookError?.message || outlookError,
          );
        }
      }
    } catch (error: any) {
      console.error(
        "EventTaskRepository ~ removeEventTaskFromCalendars ~ error:",
        error?.message || error,
      );
    }
  }

  public static async sendEventTaskReminder(): Promise<any> {
    try {
      const now = new Date();
      const fifteenMinutesLater = new Date(now.getTime() + 15 * 60 * 1000);
      const threeMinutesLater = new Date(now.getTime() + 5 * 60 * 1000);

      const eventTasks = await EventTask.aggregate([
        {
          $match: {
            reminderStatus: "PENDING",
            reminder: true,
            $or: [
              {
                category: "EVENT",
                startTime: { $gte: now, $lte: fifteenMinutesLater },
              },
              {
                category: "TASK",
                startTime: { $gte: now, $lte: threeMinutesLater },
              },
            ],
          },
        },
        {
          $lookup: {
            from: "event_task_reminders",
            localField: "_id",
            foreignField: "eventTaskId",
            as: "reminders",
          },
        },
        {
          $addFields: {
            userUuids: "$reminders.userUuid",
          },
        },
        {
          $project: {
            reminders: 0,
          },
        },
      ]);

      if (!eventTasks.length) {
        console.log("No upcoming event or task in next 5 minutes.");
        return [];
      }

      const eventTaskMap: Record<
        string,
        {
          name: string;
          category: string;
          eventTaskId: string;
          meetingId: string;
          startUtc: Date;
          endUtc: Date;
          mode: string[];
          startTimeLocal: string;
          endTimeLocal: string;
          reminder: boolean;
          reminderMode: Array<string>;
          timezone: string;
          creatorId: string;
          invitees: object;
          reminderSentUserUuids: object;
          contactDetail: object;
          status: string;
        }
      > = {};

      for (const eventTask of eventTasks) {
        eventTaskMap[eventTask._id] = {
          name: eventTask?.name,
          category: eventTask?.category,
          eventTaskId: eventTask._id,
          meetingId: eventTask?.referenceId || null,
          startUtc: eventTask?.startTime,
          endUtc: eventTask?.endTime,
          mode: eventTask?.mode,
          reminder: eventTask?.reminder,
          reminderMode: eventTask?.reminderMode,
          timezone: eventTask?.timezone,
          startTimeLocal: CommonHelper.convertToLocal( eventTask?.startTime,eventTask?.timezone),
          endTimeLocal: CommonHelper.convertToLocal( eventTask?.endTime, eventTask?.timezone),
          creatorId: eventTask?.createdById,
          invitees: eventTask?.assignTo,
          reminderSentUserUuids: eventTask?.userUuids,
          contactDetail: {
            name: eventTask?.details?.contactName,
            phone: eventTask?.details?.contactPhone,
          },
          status: eventTask?.status,
        };
      }

      return Object.values(eventTaskMap);
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async updateEventTaskReminderStatus(
    requestData: any,
  ): Promise<any> {
    try {
      const { eventTaskId, userUuids } = requestData;
      console.log(eventTaskId, "eventTaskId");
      console.log(userUuids, "userUuids");

      const bulkOps = userUuids.map((userUuid: string) => ({
        updateOne: {
          filter: {
            eventTaskId: new mongoose.Types.ObjectId(eventTaskId),
            userUuid,
          },
          update: {
            $setOnInsert: {
              eventTaskId: new mongoose.Types.ObjectId(eventTaskId),
              userUuid,
            },
          },
          upsert: true,
        },
      }));

      return await EventTaskReminder.bulkWrite(bulkOps);
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async removeEventTaskReminderLogs(
    requestData: any,
  ): Promise<any> {
    try {
      const { eventTaskId } = requestData;
      await EventTaskReminder.deleteMany({
        eventTaskId: new mongoose.Types.ObjectId(eventTaskId),
      });
      return true;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async saveEventTask(
    requestData: any,
    userData: any,
  ): Promise<any> {
    try {
      const {
        name,
        startTime,
        startTimeLocal,
        endTime,
        timeRange,
        description,
        category,
        mode,
        callerId,
        number,
        didNumber,
        sipCallId,
        contactId,
        reminder,
        reminderStatus,
        status,
        source,
        reminderMode,
        details,
        members,
        timezone,
        duration,
        referenceId,
        schedule_type,
      } = requestData;
      const taskScheduleType = schedule_type || "ONE_TIME";

      let result: any;
      const companyUuid: string =
        requestData?.companyUuid || userData?.companyUuid;
      const siteUuid: string = requestData?.siteUuid || userData?.siteUuid;
      const userUuid: string = requestData?.userUuid || userData?.userUuid;

      const eventTaskPayload: any = {
        name,
        startTime,
        startTimeLocal,
        timeRange,
        description,
        category,
        mode,
        callerId,
        number,
        didNumber,
        sipCallId,
        contactId,
        reminder,
        reminderStatus,
        source,
        reminderMode,
        details,
        timezone,
        duration,
        referenceId,
        schedule_type: taskScheduleType,
        client_uuid: requestData?.client_uuid || null,
        filename: requestData?.filename || null,
        referenceType: referenceId ? "MEETING" : null,
      };

      if (members && members.length > 0) {
        eventTaskPayload.assignTo = members.map(
          ({ user_uuid, email, name, type }) => ({
            userId: user_uuid,
            email,
            name,
            type,
            joinStatus: "NO",
            source: type === "USER" ? "INTERNAL" : "EXTERNAL",
          }),
        );
      }

      // if (category !== "TASK") {
      // eventTaskPayload.assignTo = [];
      // }

      if (status) {
        eventTaskPayload.status = status;
      }

      if (endTime) {
        eventTaskPayload.endTime = endTime;
      }

      const taskFilter = this.buildEventTaskFilterByKey(requestData);
      const normalizedWeekdays =
       taskScheduleType === "RECURRING" && requestData?.frequency === "CUSTOM"
          ? Array.from(
              new Set(
                requestData.byweekday.map((day: string) =>
                  String(day).trim().toUpperCase(),
                ),
              ),
            )
          : [];
      const isRecurring = taskScheduleType === "RECURRING";
      let recurringPayload: any = isRecurring ? {
        company_uuid: String(userData.companyUuid),
        client_uuid: requestData?.client_uuid || null,
        name: requestData?.name.trim(),
        details: requestData.description?.trim() || "",
        assignTo: eventTaskPayload.assignTo || [],
        filename: requestData.filename || null,
        schedule_type: taskScheduleType,
        frequency: requestData.frequency,
        start_at: requestData?.startTime,
        next_run_at: await CommonHelper.calculateNextRunAt({
          startAt: new Date(requestData?.startTime),
          frequency: requestData?.frequency,
          interval: 1,
          byweekday: requestData.byweekday || [],
        }),
        timezone: requestData.timezone || "UTC",
        reminderMode: requestData.reminderMode || [],
        last_run_at: requestData?.start_date,
        created_by_uuid: String(userData.userUuid),
        byweekday: normalizedWeekdays,
      } : null

      let recurringTaskResult: any = null;

      if (taskFilter) {
        result = await EventTask.findOneAndUpdate(
          taskFilter,
          {
            $set: eventTaskPayload,
            $setOnInsert: {
              companyId: companyUuid,
              siteId: siteUuid,
              createdById: userUuid,
            },
          },
          {
            new: true,
            upsert: true,
            setDefaultsOnInsert: true,
          },
        );
      } else {
        result = await EventTask.create({
          companyId: companyUuid,
          siteId: siteUuid,
          createdById: userUuid,
          ...eventTaskPayload,
        });
      }

      if (isRecurring && result) {
        if (result.recurring_task_uuid) {
          recurringTaskResult = await RecurringTaskModal.findOneAndUpdate(
            {
              _id: result.recurring_task_uuid,
              company_uuid: companyUuid,
              is_deleted: { $ne: true },
            },
            {
              $set: recurringPayload,
            },
            {
              new: true,
              runValidators: true,
            },
          );

          // Referenced recurring task is missing, deleted, or belongs
          // to another company. Create a new recurring task.
          if (!recurringTaskResult) {
            recurringTaskResult = await RecurringTaskModal.create({
              ...recurringPayload,
              company_uuid: companyUuid,
              created_by: userUuid,
            });

            result = await EventTask.findByIdAndUpdate(
              result._id,
              {
                $set: {
                  recurring_task_uuid: recurringTaskResult._id,
                },
              },
              {
                new: true,
                runValidators: true,
              },
            );
          }
        } else {
          recurringTaskResult = await RecurringTaskModal.create({
            ...recurringPayload,
            company_uuid: companyUuid,
            created_by: userUuid,
          });

          result = await EventTask.findByIdAndUpdate(
            result._id,
            {
              $set: {
                recurring_task_uuid: recurringTaskResult._id,
              },
            },
            {
              new: true,
              runValidators: true,
            },
          );
        }
      }

      result = await this.syncEventTaskToCalendars(result, requestData);

      try {
        if (result?.category === "TASK") {
          const taskTimezone = moment.tz.zone(result?.timezone)
            ? result?.timezone
            : "Asia/Calcutta";
          const startTimeInTimezone = result?.startTime
            ? moment.utc(result.startTime).tz(taskTimezone).format()
            : null;
          const assignedUserIds = (
            (result.assignTo as Array<{ userId?: string }> | undefined) || []
          )
            .map((item) => item?.userId)
            .filter((item): item is string => Boolean(item));
          const userId = [result.createdById, ...assignedUserIds];

          const payload = {
            socketId: userId,
            emitter: "calendar-update",
            data: {
              taskId: result?._id?.toString(),
              name: result?.name,
              startTime: startTimeInTimezone,
              timezone: result?.timezone,
              mode: result?.mode,
              action: "update",
            },
          };
          console.log(
            "EventTaskRepository ~ saveEventTask ~ payload:",
            payload,
          );

          SocketApiService.callSocketApi("event-task/update", "POST", payload);
        }
      } catch (error: any) {
        console.error(`Error sending socket update:`, error);
      }

      try {
        if (result?.category === "TASK") {
          const createdById = result?.createdById;
          const assignedUserIds = (
            (result.assignTo as Array<{ userId?: string }> | undefined) || []
          )
            .map((item) => item?.userId)
            .filter((item): item is string => Boolean(item));
          await this.emitTaskCountUpdateForUsers(
            companyUuid || result?.companyId,
            [createdById, ...assignedUserIds],
          );
        }
      } catch (error: any) {
        console.error(`Error sending task count update:`, error);
      }

      return result;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async eventTaskList(
    requestData: any,
    userData: any,
  ): Promise<any> {
    try {
      if (mongoose.connection.readyState !== 1) {
        throw new HttpException(
          503,
          "Database is not connected. Please ensure database is running and reachable.",
        );
      }

      const rawFilters = requestData?.filters;
      const filters = Array.isArray(rawFilters)
        ? rawFilters
        : rawFilters && typeof rawFilters === "object"
          ? [rawFilters]
          : requestData?.key && requestData?.value
            ? [{ key: requestData.key, value: requestData.value }]
            : [];
      const requestedTimezone =
        requestData?.timezone || "Australia/Brisbane";
      const timezoneName = moment.tz.zone(requestedTimezone)
        ? requestedTimezone
        : "Australia/Brisbane";
      const whereCondition: any = {};
      const sort = requestData?.sort
        ? requestData?.sort
        : {
            key: "createdAt",
            desc: true,
          };

      const sortBy = sort?.key
        ? sort?.key === "created_at"
          ? "createdAt"
          : sort?.key
        : "createdAt";
      const sortOrder =
        sort?.desc === undefined ? "DESC" : sort?.desc ? "DESC" : "ASC";

      const sortObj: any = {
        [sortBy]: sortOrder === "ASC" ? 1 : -1,
      };

      const todayInTimezone = moment().tz(timezoneName);
      const todayStartUtc = todayInTimezone
        .clone()
        .startOf("day")
        .utc()
        .toDate();
      const todayEndUtc = todayInTimezone
        .clone()
        .endOf("day")
        .utc()
        .toDate();

      const dateFilterToUtc = (value: any, endOfDay = false): Date => {
        const dateText =
          typeof value === "string"
            ? value.substring(0, 10)
            : moment(value).format("YYYY-MM-DD");
        const localDate = moment.tz(dateText, "YYYY-MM-DD", timezoneName);

        return (endOfDay ? localDate.endOf("day") : localDate.startOf("day"))
          .utc()
          .toDate();
      };

      const applyScheduleTypeFilter = (value: any) => {
        const scheduleType = String(value).trim().toUpperCase();

        if (scheduleType === "RECURRING") {
          whereCondition.$or = [
            { schedule_type: "RECURRING" },
            {
              schedule_type: { $exists: false },
              recurring_task_uuid: { $exists: true, $ne: null },
            },
          ];
        }

        if (scheduleType === "ONE_TIME") {
          whereCondition.$or = [
            { schedule_type: "ONE_TIME" },
            {
              schedule_type: { $exists: false },
              recurring_task_uuid: null,
            },
          ];
        }
      };

      for (const filter of filters) {
        if (filter.key === "category" && filter.value) {
          whereCondition.category = filter.value;
        }

        if (filter.key === "mode" && filter.value) {
          const modeValues = this.normalizeModeFilter(filter.value);
          whereCondition.mode =
            modeValues.length === 1 ? modeValues[0] : { $in: modeValues };
          whereCondition.category = "TASK";
          whereCondition.startTime = {
            $gte: todayStartUtc,
            $lte: todayEndUtc,
          };
        }

        if (filter.key === "status" && filter.value) {
          whereCondition.status = filter.value;
        }

        if (filter.key === "schedule_type" && filter.value) {
          applyScheduleTypeFilter(filter.value);
        }

        if (filter.key === "name" && filter.value) {
          whereCondition.name = filter.value;
        }

        if (filter.key === "from" && filter.value) {
          const fromDate = dateFilterToUtc(filter.value);
          whereCondition.startTime = {
            ...(whereCondition.startTime || {}),
            $gte: fromDate,
          };
        }

        if (filter.key === "to" && filter.value) {
          const toDate = dateFilterToUtc(filter.value, true);
          whereCondition.startTime = {
            ...(whereCondition.startTime || {}),
            $lte: toDate,
          };
        }

        if (filter.key === "from_created" && filter.value) {
          const fromCreatedDate = dateFilterToUtc(filter.value);
          whereCondition.createdAt = {
            ...(whereCondition.createdAt || {}),
            $gte: fromCreatedDate,
          };
        }

        if (filter.key === "to_created" && filter.value) {
          const toCreatedDate = dateFilterToUtc(filter.value, true);
          whereCondition.createdAt = {
            ...(whereCondition.createdAt || {}),
            $lte: toCreatedDate,
          };
        }
      }

      if (requestData?.mode) {
        const modeValues = this.normalizeModeFilter(requestData.mode);
        whereCondition.mode =
          modeValues.length === 1 ? modeValues[0] : { $in: modeValues };
        whereCondition.category = "TASK";
        whereCondition.startTime = {
          $gte: todayStartUtc,
          $lte: todayEndUtc,
        };
      }

      if (requestData?.status) {
        whereCondition.status = requestData.status;
      }

      if (requestData?.schedule_type) {
        applyScheduleTypeFilter(requestData.schedule_type);
      }

      if (requestData?.client_uuid) {
        whereCondition.client_uuid = requestData.client_uuid;
      }


      const getEventTask = await EventTask.aggregate([
        {
          $match: {
            $and: [
              whereCondition,
              {
                $or: [
                  {
                    companyId: userData?.companyUuid,
                    createdById: userData?.userUuid,
                  },
                  {
                    assignTo: {
                      $elemMatch: { userId: userData?.userUuid },
                    },
                  },
                ],
              },
            ],
          },
        },
        {
          $addFields: {
            startTimeLocal: { $ifNull: ["$startTimeLocal", null] },
          },
        },
        {
          $lookup: {
            from: "recurring_tasks",
            let: { recurringTaskUuid: "$recurring_task_uuid" },
            pipeline: [
              {
                $match: {
                  $expr: { $eq: ["$_id", "$$recurringTaskUuid"] },
                  is_deleted: { $ne: true },
                },
              },
              {
                $project: {
                  _id: 0,
                  frequency: 1,
                  byweekday: 1,
                },
              },
            ],
            as: "recurring_task",
          },
        },
        {
          $unwind: {
            path: "$recurring_task",
            preserveNullAndEmptyArrays: true,
          },
        },
        {
          $facet: {
            metadata: [{ $count: "total" }],
            data: [{ $sort: sortObj }],
          },
        },
        {
          $unwind: {
            path: "$metadata",
            preserveNullAndEmptyArrays: true,
          },
        },
        {
          $project: {
            total: { $ifNull: ["$metadata.total", 0] },
            data: 1,
          },
        },
      ]);

      const totalItems = getEventTask[0]?.total || 0;

      try {
        if (userData?.userUuid) {
          await this.emitTaskCountUpdateForUsers(userData?.companyUuid, [
            userData.userUuid,
          ]);
        }
      } catch (error: any) {
        console.error(
          "Error sending task count update from eventTaskList:",
          error,
        );
      }

      return {
        limit: totalItems,
        currentPage: 1,
        total: totalItems,
        totalPages: totalItems > 0 ? 1 : 0,
        rows: getEventTask[0]?.data || [],
      };
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async eventTaskSummary(
    requestData: any,
    userData: any,
  ): Promise<any> {
    try {
      if (mongoose.connection.readyState !== 1) {
        throw new HttpException(
          503,
          "Database is not connected. Please ensure MongoDB is running and reachable.",
        );
      }

      const requestedTimezone = requestData?.timezone || "Asia/Calcutta";
      const timezoneName = moment.tz.zone(requestedTimezone)
        ? requestedTimezone
        : "Asia/Calcutta";
      const daysRaw = Number(requestData?.days);
      const days =
        Number.isInteger(daysRaw) && daysRaw > 0 ? Math.min(daysRaw, 90) : 7;
      const category = requestData?.category || "TASK";
      const nowUtc = moment.utc().toDate();
      const rangeStartUtc = moment
        .tz(timezoneName)
        .startOf("day")
        .subtract(days - 1, "days")
        .utc()
        .toDate();
      const rangeEndUtc = moment.tz(timezoneName).endOf("day").utc().toDate();

      const summary = await EventTask.aggregate([
        {
          $match: {
            category,
            startTime: {
              $gte: rangeStartUtc,
              $lte: rangeEndUtc,
            },
            $or: [
              {
                companyId: userData?.companyUuid,
                createdById: userData?.userUuid,
              },
              {
                assignTo: {
                  $elemMatch: { userId: userData?.userUuid },
                },
              },
            ],
          },
        },
        {
          $addFields: {
            fallbackMinutes: {
              $cond: [
                {
                  $gt: [
                    {
                      $convert: {
                        input: { $ifNull: ["$duration", "$timeRange"] },
                        to: "int",
                        onError: 0,
                        onNull: 0,
                      },
                    },
                    0,
                  ],
                },
                {
                  $convert: {
                    input: { $ifNull: ["$duration", "$timeRange"] },
                    to: "int",
                    onError: 30,
                    onNull: 30,
                  },
                },
                30,
              ],
            },
          },
        },
        {
          $addFields: {
            resolvedEndTime: {
              $ifNull: [
                "$endTime",
                {
                  $dateAdd: {
                    startDate: "$startTime",
                    unit: "minute",
                    amount: "$fallbackMinutes",
                  },
                },
              ],
            },
          },
        },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            completed: {
              $sum: {
                $cond: [{ $eq: ["$status", "COMPLETED"] }, 1, 0],
              },
            },
            in_progress: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $ne: ["$status", "COMPLETED"] },
                      { $lte: ["$startTime", nowUtc] },
                      { $gte: ["$resolvedEndTime", nowUtc] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            pending: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $ne: ["$status", "COMPLETED"] },
                      { $gt: ["$startTime", nowUtc] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
          },
        },
      ]);

      const counts = summary[0] || {
        total: 0,
        completed: 0,
        in_progress: 0,
        pending: 0,
      };

      return {
        title: category === "EVENT" ? "Event" : "Task",
        subtitle: `Total ${category === "EVENT" ? "event" : "task"} activity (past ${days} days)`,
        category,
        days,
        timezone: timezoneName,
        total: counts.total,
        completed: counts.completed,
        pending: counts.pending,
        in_progress: counts.in_progress,
        chart: [
          {
            key: "completed",
            label: "Completed",
            count: counts.completed,
            color: "#22c55e",
          },
          {
            key: "pending",
            label: "Pending",
            count: counts.pending,
            color: "#3b82f6",
          },
          {
            key: "in_progress",
            label: "In Progress",
            count: counts.in_progress,
            color: "#f4c20d",
          },
        ],
      };
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async clientTaskCount(
    requestData: any,
    userData: any,
  ): Promise<any> {
    try {
      if (mongoose.connection.readyState !== 1) {
        throw new HttpException(
          503,
          "Database is not connected. Please ensure MongoDB is running and reachable.",
        );
      }

      const requestedTimezone = requestData?.timezone || "Asia/Calcutta";
      const timezoneName = moment.tz.zone(requestedTimezone)
        ? requestedTimezone
        : "Asia/Calcutta";
      const fromDate = requestData?.filter_date?.from;
      const toDate = requestData?.filter_date?.to;

      if (!fromDate || !toDate) {
        throw new HttpException(
          422,
          "filter_date.from and filter_date.to are required",
        );
      }

      const rangeStartUtc = moment
        .tz(fromDate, "YYYY-MM-DD", timezoneName)
        .startOf("day")
        .utc()
        .toDate();
      const rangeEndUtc = moment
        .tz(toDate, "YYYY-MM-DD", timezoneName)
        .endOf("day")
        .utc()
        .toDate();

      if (!moment(rangeStartUtc).isValid() || !moment(rangeEndUtc).isValid()) {
        throw new HttpException(422, "Invalid filter_date range");
      }

      if (rangeStartUtc > rangeEndUtc) {
        throw new HttpException(
          422,
          "filter_date.from cannot be greater than filter_date.to",
        );
      }

      const filters = Array.isArray(requestData?.filters)
        ? requestData.filters
        : [];
      const clientFilter = filters.find(
        (filter: any) => filter?.key === "client_uuid",
      );
      const clientUuidValues = (
        Array.isArray(clientFilter?.value)
          ? clientFilter.value
          : clientFilter?.value
            ? [clientFilter.value]
            : []
      ).filter(
        (clientUuid: any): clientUuid is string =>
          typeof clientUuid === "string" && clientUuid.trim().length > 0,
      );

      const matchCondition: any = {
        category: "TASK",
        startTime: {
          $gte: rangeStartUtc,
          $lte: rangeEndUtc,
        },
        client_uuid: {
          $exists: true,
          $nin: [null, ""],
        },
        $or: [
          {
            companyId: userData?.companyUuid,
            createdById: userData?.userUuid,
          },
          {
            assignTo: {
              $elemMatch: { userId: userData?.userUuid },
            },
          },
        ],
      };

      if (clientUuidValues.length > 0) {
        matchCondition.client_uuid = { $in: clientUuidValues };
      }

      const groupedTaskCount = await EventTask.aggregate([
        {
          $match: matchCondition,
        },
        {
          $group: {
            _id: "$client_uuid",
            task_count: { $sum: 1 },
          },
        },
        {
          $project: {
            _id: 0,
            client_uuid: "$_id",
            task_count: 1,
          },
        },
        {
          $sort: {
            client_uuid: 1,
          },
        },
      ]);

      const totalTaskCount = groupedTaskCount.reduce(
        (sum: number, row: { task_count?: number }) =>
          sum + (row?.task_count || 0),
        0,
      );

      return {
        summary: {
          task_count: totalTaskCount,
        },
        rows: groupedTaskCount,
      };
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async eventTaskDetailById(queryParams: any): Promise<any> {
    try {
      const eventTaskId = queryParams?.eventTaskId;
      if (!eventTaskId) {
        throw new HttpException(422, "Event task ID is required");
      }

      const getEventTaskDetail = await EventTask.aggregate([
        {
          $match: {
            _id: new mongoose.Types.ObjectId(eventTaskId),
          },
        },
      ]);

      return getEventTaskDetail;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async eventTaskRemove(requestData: any): Promise<any> {
    try {
      const taskFilter = this.buildEventTaskFilterByKey(requestData);
      const deletedEventTask = await EventTask.findOneAndDelete(
        taskFilter || { _id: null },
      );
      if (!deletedEventTask) {
        throw new HttpException(422, "EventTask does not exist");
      }

      await this.removeEventTaskFromCalendars(deletedEventTask, requestData);

      try {
        const taskTimezone = moment.tz.zone(deletedEventTask?.timezone)
          ? deletedEventTask?.timezone
          : "Asia/Calcutta";
        const startTimeInTimezone = deletedEventTask?.startTime
          ? moment.utc(deletedEventTask.startTime).tz(taskTimezone).format()
          : null;
        const assignedUserIds = (
          (deletedEventTask.assignTo as
            | Array<{ userId?: string }>
            | undefined) || []
        )
          .map((item) => item?.userId)
          .filter((item): item is string => Boolean(item));
        const userId = [deletedEventTask.createdById, ...assignedUserIds];

        const payload = {
          socketId: userId,
          emitter: "calendar-update",
          data: {
            taskId: deletedEventTask?._id?.toString(),
            name: deletedEventTask?.name,
            startTime: startTimeInTimezone,
            timezone: deletedEventTask?.timezone,
            mode: deletedEventTask?.mode,
            action: "delete",
          },
        };

        SocketApiService.callSocketApi("event-task/update", "POST", payload);
      } catch (error: any) {
        console.error(`Error sending socket update:`, error);
      }

      try {
        if (deletedEventTask?.category === "TASK") {
          const assignedUserIds = (
            (deletedEventTask.assignTo as
              | Array<{ userId?: string }>
              | undefined) || []
          )
            .map((item) => item?.userId)
            .filter((item): item is string => Boolean(item));
          await this.emitTaskCountUpdateForUsers(deletedEventTask?.companyId, [
            deletedEventTask.createdById,
            ...assignedUserIds,
          ]);
        }
      } catch (error: any) {
        console.error(`Error sending task count update:`, error);
      }

      return deletedEventTask;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async updateEventTaskStatus(
    requestData: any,
    userData: any,
  ): Promise<any> {
    try {
      const { eventTaskId, status } = requestData;
      const trimmedNoteText = requestData?.note?.note?.trim();
      const hasValidNote = Boolean(trimmedNoteText);
      let statusData = status === "COMPLETE" ? "COMPLETED" : status;

      const updateData: Record<string, any> = {
        $set: {
          status: statusData,
        },
      };

      if (hasValidNote) {
        updateData.$push = {
          notes: {
            ...requestData.note,
            note: trimmedNoteText,
          },
        };
      }

      const updatedEventTask = await EventTask.findOneAndUpdate(
        {
          _id: new mongoose.Types.ObjectId(String(eventTaskId)),
          category: "TASK",
          $or: [
            {
              companyId: userData?.companyUuid,
              createdById: userData?.userUuid,
            },
            { assignTo: { $elemMatch: { userId: userData?.userUuid } } },
          ],
        },

        updateData,
        { new: true },
      );

      if (!updatedEventTask) {
        throw new HttpException(422, "Task does not exist");
      }

      try {
        const assignedUserIds = (
          (updatedEventTask.assignTo as
            | Array<{ userId?: string }>
            | undefined) || []
        )
          .map((item) => item?.userId)
          .filter((item): item is string => Boolean(item));
        await this.emitTaskCountUpdateForUsers(
          userData?.companyUuid || updatedEventTask?.companyId,
          [updatedEventTask.createdById, ...assignedUserIds],
        );
      } catch (error: any) {
        console.error(
          `Error sending task count update after status change:`,
          error,
        );
      }

      return updatedEventTask;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async assignEventTaskMembers(
    requestData: any,
    userData: any,
  ): Promise<any> {
    try {
      const { eventTaskId, members } = requestData;

      const assignTo = members.map(({ user_uuid, email, name, type }) => ({
        userId: user_uuid,
        email,
        name,
        type,
        joinStatus: "NO",
        source: type === "USER" ? "INTERNAL" : "EXTERNAL",
      }));

      const updatedEventTask = await EventTask.findOneAndUpdate(
        {
          _id: new mongoose.Types.ObjectId(eventTaskId),
          companyId: userData?.companyUuid,
          // category: "TASK",
        },
        {
          $set: {
            assignTo,
          },
        },
        { new: true },
      );

      if (!updatedEventTask) {
        throw new HttpException(422, "EventTask does not exist");
      }

      return updatedEventTask;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async saveAccessToken(
    requestData: any,
    userData: any,
  ): Promise<any> {
    try {
      const { type, token, origin } = requestData;
      const { userUuid, companyUuid, siteUuid } = userData;
      if (!token) {
        throw new HttpException(422, "token is required");
      }

      const calendarRequestObj: any = {
        userId: userUuid,
        companyId: companyUuid,
        siteUuid,
      };

      if (type === "google") {
        const generatedTokenData = await CalendarRepository.CalenderAccessToken(
          {
            type: "google",
            origin,
            callback_url: requestData?.callback_url,
            googleCode: token,
            google_details: requestData?.google_details,
          },
        );

        const googleRefreshToken = generatedTokenData?.googleAccessToken;
        if (!googleRefreshToken) {
          throw new HttpException(
            422,
            "Unable to generate Google refresh token from auth code",
          );
        }

        calendarRequestObj.googleAccessToken = googleRefreshToken;
      } else if (type === "outlook") {
        const generatedTokenData = await CalendarRepository.CalenderAccessToken(
          {
            type: "outlook",
            origin,
            callback_url: requestData?.callback_url,
            outlookCode: token,
            azure_details: requestData?.azure_details,
          },
        );

        const outlookRefreshToken = generatedTokenData?.outlookAccessToken;
        if (!outlookRefreshToken) {
          throw new HttpException(
            422,
            "Unable to generate Outlook refresh token from auth code",
          );
        }

        calendarRequestObj.outlookAccessToken = outlookRefreshToken;
      }

      return await Calendar.findOneAndUpdate(
        {
          userId: userUuid,
        },
        {
          $set: calendarRequestObj,
        },
        {
          upsert: true,
          returnDocument: "after",
          new: true,
          lean: true,
        },
      );
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async getCalendarAccess(userData: any): Promise<any> {
    try {
      const { userUuid, companyUuid } = userData;
      const getCalendarAccess = await Calendar.findOne({
        userId: userUuid,
        companyId: companyUuid,
      }).select("-_id googleAccessToken outlookAccessToken");

      return {
        google: !!getCalendarAccess?.googleAccessToken,
        outlook: !!getCalendarAccess?.outlookAccessToken,
      };
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async getMeetingAccess(userData: any): Promise<any> {
    try {
      const { userUuid, companyUuid } = userData;
      const getCalendarAccess = await Calendar.findOne({
        userId: userUuid,
        companyId: companyUuid,
      }).select(
        "-_id googleAccessToken outlookAccessToken googleCalendarId outlookCalendarId",
      );

      return {
        google: getCalendarAccess?.googleAccessToken,
        googleCalendarId: getCalendarAccess?.googleCalendarId,
        outlookCalendarId: getCalendarAccess?.outlookCalendarId,
        outlook: getCalendarAccess?.outlookAccessToken,
      };
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async getCalendarEventList(
    requestData: any,
    userData: any,
  ): Promise<any> {
    try {
      const { type, origin } = requestData;
      const { userUuid, companyUuid } = userData;

      const calendarAccess = await Calendar.findOne({
        userId: userUuid,
        companyId: companyUuid,
      }).select(
        "googleAccessToken googleCalendarId outlookAccessToken outlookCalendarId",
      );

      if (!calendarAccess) {
        throw new HttpException(422, "Calendar access not found for user");
      }

      if (type === "google") {
        if (!calendarAccess?.googleAccessToken) {
          throw new HttpException(
            422,
            "Google calendar is not connected for this user",
          );
        }

        return await CalendarRepository.calendarEventList({
          type: "google",
          origin,
          googleAccessToken: calendarAccess.googleAccessToken,
          googleCalendarId: calendarAccess?.googleCalendarId,
          google_details: requestData?.google_details,
          timeMin: requestData?.timeMin,
          timeMax: requestData?.timeMax,
          maxResults: requestData?.maxResults,
          pageToken: requestData?.pageToken,
          singleEvents: requestData?.singleEvents,
          orderBy: requestData?.orderBy,
        });
      }

      if (type === "outlook") {
        if (!calendarAccess?.outlookAccessToken) {
          throw new HttpException(
            422,
            "Outlook calendar is not connected for this user",
          );
        }

        return await CalendarRepository.calendarEventList({
          type: "outlook",
          origin,
          outlookAccessToken: calendarAccess.outlookAccessToken,
          outlookCalendarId: calendarAccess?.outlookCalendarId,
          azure_details: requestData?.azure_details,
          pageToken: requestData?.pageToken,
        });
      }

      throw new HttpException(422, "Type must be either google or outlook");
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async calendarEventUpdateUserData(
    requestData: any,
    userData: any,
  ): Promise<any> {
    try {
      const { userID: userId, name, email } = requestData;

      await EventTask.updateMany(
        {
          companyId: userData?.companyUuid,
          "assignTo.userId": userId,
        },
        {
          $set: {
            "assignTo.$[member].name": name,
            "assignTo.$[member].email": email,
          },
        },
        {
          arrayFilters: [{ "member.userId": userId }],
        },
      );

      return true;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }
}
