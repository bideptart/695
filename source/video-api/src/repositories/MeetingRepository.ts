import { HttpException } from "@/exceptions/HttpException";
import { IUser } from "@/RequestWithUser";
import { Meeting, MeetingStatus, MeetingType } from "../models/MeetingModel"; // Import Mongoose model
import CommonHelper from "../helpers/CommonHelper";
import moment from "moment-timezone";
import { MeetingInvite } from "@/models/MeetingInviteModel";
import { VideoRecording } from "@/models/VideoRecordingModel";
import secret from "@/config/secret";
import { Calendar } from "@/models/CalendarModel";
import { SharedMeetingVideo } from "@/models/SharedVideoModel";
import axios from "axios";
import { NatsController } from "@/controllers/NatsController";
import { IMeetingAttributes } from "@/models/request/IMeetingAttributes";
import { MeetJoineeTypes } from "@/models/request/IMeetingInviteAttributes";
import mongoose, { PipelineStage } from "mongoose";

export class MeetingRepository {
  private static escapeRegex(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  private static async getFileSizeByUrl(fileUrl: string): Promise<number | null> {
    try {
      const headResponse = await axios.head(fileUrl, {
        timeout: 5000,
        validateStatus: (status) => status >= 200 && status < 500,
      });
      const contentLength = Number(headResponse?.headers?.["content-length"]);
      if (!Number.isNaN(contentLength) && contentLength > 0) {
        return contentLength;
      }
    } catch {}

    try {
      const rangeResponse = await axios.get(fileUrl, {
        timeout: 5000,
        headers: { Range: "bytes=0-0" },
        validateStatus: (status) => status >= 200 && status < 500,
      });

      const contentRange = rangeResponse?.headers?.["content-range"];
      if (contentRange && typeof contentRange === "string") {
        const totalSize = Number(contentRange.split("/")[1]);
        if (!Number.isNaN(totalSize) && totalSize > 0) {
          return totalSize;
        }
      }

      const contentLength = Number(rangeResponse?.headers?.["content-length"]);
      if (!Number.isNaN(contentLength) && contentLength > 0) {
        return contentLength;
      }
    } catch {}

    return null;
  }

  private static async enrichMeetingResponse(meeting: any): Promise<any> {
    const fileSizeRecording = meeting?.fileUrlRecording
      ? await MeetingRepository.getFileSizeByUrl(meeting.fileUrlRecording)
      : null;

    return {
      ...meeting,
      fileSizeRecording,
      startTimeLocal: CommonHelper.convertToLocal(meeting?.startUtc, meeting?.timezone),
      endTimeLocal: CommonHelper.convertToLocal(meeting?.endUtc, meeting?.timezone),
    };
  }

  public static async updateUserDataMeeting(requestData: any, userData: IUser): Promise<any> {
    try {
      const { userID: userId, name, email } = requestData;

      const affectedInviteRows = await MeetingInvite.find({
        "user_detail.userId": userId,
      })
        .select("meetingId user_detail.userId")
        .lean();

      const affectedMeetingIds = affectedInviteRows.map((invite: any) => invite?.meetingId).filter(Boolean);
      const socketId = Array.from(
        new Set(
          affectedInviteRows.flatMap((invite: any) =>
            (invite?.user_detail || []).map((user: any) => user?.userId).filter(Boolean),
          ),
        ),
      );

      await MeetingInvite.updateMany(
        {
          meetingId: { $in: affectedMeetingIds },
          "user_detail.userId": userId,
        },
        {
          $set: {
            "user_detail.$[member].name": name,
            "user_detail.$[member].email": email,
          },
        },
        {
          arrayFilters: [{ "member.userId": userId }],
        },
      );

      if (affectedMeetingIds.length) {
        void NatsController.publishEvent("socket.emitSocketId", {
          socketId: socketId,
          emitter: "calendar-update",
          payload: {},
        });
        void NatsController.publishEvent("socket.emitSocketId", {
          socketId: socketId,
          emitter: "meeting-update",
          payload: {},
        });
      }

      return true;
    } catch (error: any) {
      console.error("MeetingRepository ~ updateUserDataMeeting ~ error:", error);
      if (error instanceof HttpException) throw error;
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async saveMeetingV2(requestData: any, userData: IUser): Promise<any> {
    try {
      let {
        meetingId,
        eventTaskId,
        name,
        description,
        status,
        mode,
        startTime,
        timezone,
        duration,
        allowHost,
        members,
        meetingType,
        password,
        hostName,
        googleCalendarId,
        googleEventId,
        outlookCalendarId,
        outlookEventId,
        hubspotEventId,
        zohoEventId,
        reminder,
        reminderMode,
      } = requestData;

      const normalizedStatus = String(Array.isArray(status) ? status[0] : status || "")
        .trim()
        .toUpperCase();
      const isCancelRequest = ["CANCEL", "CANCELLED", "CANCELED"].includes(normalizedStatus);

      if (isCancelRequest) {
        if (!meetingId) {
          throw new HttpException(422, "Please provide meetingId for cancellation");
        }

        const existingMeeting = await Meeting.findOne({ meetingId }).lean();
        if (!existingMeeting) {
          throw new HttpException(404, "Meeting does not exist!");
        }

        if (existingMeeting?.createdById !== userData?.userUuid) {
          throw new HttpException(403, "You have no access to cancel this meeting");
        }

        const cancelledMeeting: any = await Meeting.findOneAndUpdate(
          { meetingId },
          { $set: { status: MeetingStatus.CANCELED } },
          { returnDocument: "after", new: true, lean: true },
        );

        // Include members for cancel-notification flow
        const meetingInvites = await MeetingInvite.findOne({ meetingId }).select("user_detail").lean();
        cancelledMeeting.members = meetingInvites?.user_detail ?? [];

        return await MeetingRepository.enrichMeetingResponse(cancelledMeeting);
      }

      timezone = CommonHelper.getTimezoneName(timezone);
      const currentUtc = moment.utc().toDate();
      const startUtc = await CommonHelper.toUtcConversion(startTime, timezone);

      duration = meetingType === "SCHEDULED" ? duration : 60;
      const endUtc = moment(startUtc).add(duration, "minutes").toDate();

      if (meetingType === "SCHEDULED") {
        const schedulePastGraceUtc = moment(currentUtc).subtract(5, "minutes").toDate();

        if (startUtc < schedulePastGraceUtc) {
          throw new HttpException(422, "You cannot schedule a meeting in the past");
        }

        const conflictMeetingCond: any = {
          type: "SCHEDULED",
          createdById: userData?.userUuid,
          companyId: userData?.companyUuid,
          status: {
            $in: [MeetingStatus.PENDING, MeetingStatus.START],
          },
          startUtc: { $lt: endUtc },
          endUtc: { $gt: startUtc },
        };

        if (meetingId) {
          conflictMeetingCond.meetingId = { $ne: meetingId };
        }

        const conflictingMeeting = await Meeting.findOne(conflictMeetingCond);
        if (conflictingMeeting) {
          throw new HttpException(409, "A scheduled meeting is already set during this time range.");
        }
      }

      // Stable meetingId for create/update flow
      // const effectiveMeetingId =
      //   meetingId ||
      //   `${secret.MEETING_SLUG}${await CommonHelper.generateLengthBasedTimeString(12)}`;

      const effectiveMeetingId = meetingId || `${await CommonHelper.generateLengthBasedTimeString(12)}`;

      const meetingRequestObj: any = {
        companyId: userData?.companyUuid,
        siteId: userData?.siteUuid,
        createdById: userData?.userUuid,
        eventCalendarId: eventTaskId,
        hostName,
        startUtc,
        endUtc,
        timezone,
        duration,
        allowHost,
        googleEventId,
        outlookEventId,
        hubspotEventId,
        zohoEventId,
        type: meetingType,
        mode,
        meetingId: effectiveMeetingId,
        status: MeetingStatus.PENDING,
      };

      let result: any = {};
      const displayTimezone = timezone && moment.tz.zone(timezone) ? timezone : "UTC";
      const instantMeetingTimestamp = moment.utc(startUtc).tz(displayTimezone).format("MM-DD-YYYY HH:mm");

      if (name) meetingRequestObj.name = name;
      if (!name && meetingType === "INSTANT") meetingRequestObj.name = `Instant meeting ${instantMeetingTimestamp}`;
      if ("description" in requestData) meetingRequestObj.description = description;
      if (password) meetingRequestObj.password = password;
      if ("reminder" in requestData) {
        meetingRequestObj.reminder = Boolean(reminder);
      }
      if ("reminderMode" in requestData) {
        meetingRequestObj.reminderMode = Array.isArray(reminderMode) ? reminderMode : [];
      }

      // Validate only for update case
      if (meetingId) {
        await MeetingRepository.fiveMinutesBeforeMeetingValidation(meetingId);
      }

      const saveMeeting: any = await Meeting.findOneAndUpdate(
        { meetingId: effectiveMeetingId },
        { $set: meetingRequestObj },
        { upsert: true, returnDocument: "after", new: true, lean: true },
      );

      const inviteSeedMembers = [
        {
          user_uuid: userData?.userUuid,
          email: userData?.userEmail,
          name: userData?.userName,
          type: MeetJoineeTypes.ADMIN,
          joinStatus: meetingType === "INSTANT" ? "YES" : "NO",
          meetJoined: meetingType === "INSTANT",
          invited: true,
        },
        ...(Array.isArray(members) ? members : []),
      ];

      const invitedMemberRaw = await Promise.all(
        inviteSeedMembers.map(async ({ user_uuid, email, name, type, joinStatus, meetJoined }: any) => ({
          userId: [MeetJoineeTypes.USER, MeetJoineeTypes.ADMIN].includes(type)
            ? user_uuid
            : await CommonHelper.generateUUIDv5(`${email}${saveMeeting?.meetingId}`),
          hash: await CommonHelper.generateLengthBasedTimeString(8),
          email,
          name,
          type,
          meetJoined: meetJoined || false,
          joinStatus: joinStatus || "NO",
          invited: true,
          source: [MeetJoineeTypes.USER, MeetJoineeTypes.ADMIN].includes(type) ? "INTERNAL" : "EXTERNAL",
        })),
      );

      const uniqueInvitedMemberMap = new Map();
      for (const member of invitedMemberRaw) {
        if (member?.userId && !uniqueInvitedMemberMap.has(member.userId)) {
          uniqueInvitedMemberMap.set(member.userId, member);
        }
      }
      const invitedMember = Array.from(uniqueInvitedMemberMap.values());

      await MeetingInvite.updateOne(
        { meetingId: saveMeeting.meetingId },
        {
          $set: {
            meetingId: saveMeeting.meetingId,
            companyId: userData?.companyUuid,
            siteId: userData?.siteUuid,
            createdById: userData?.userUuid,
            user_detail: invitedMember,
          },
        },
        { upsert: true },
      );

      if (saveMeeting) {
        const getCalendarAccess = await Calendar.findOne({
          userId: userData?.userUuid,
          companyId: userData?.companyUuid,
        })
          .select("googleAccessToken googleCalendarId outlookAccessToken outlookCalendarId")
          .lean();

        if (getCalendarAccess && (getCalendarAccess?.outlookAccessToken || getCalendarAccess?.googleAccessToken)) {
          if (googleCalendarId || outlookCalendarId) {
            const payloadResponse: any = {};
            if (googleCalendarId) payloadResponse.googleCalendarId = googleCalendarId;
            if (outlookCalendarId) payloadResponse.outlookCalendarId = outlookCalendarId;

            await Calendar.updateOne(
              { userId: userData?.userUuid, companyId: userData?.companyUuid },
              { $set: payloadResponse },
              { upsert: true },
            );
          }

          saveMeeting.googleAccessToken = getCalendarAccess?.googleAccessToken;
          saveMeeting.googleCalendarId = googleCalendarId || getCalendarAccess?.googleCalendarId;
          saveMeeting.outlookAccessToken = getCalendarAccess?.outlookAccessToken;
          saveMeeting.outlookCalendarId = outlookCalendarId || getCalendarAccess?.outlookCalendarId;
        }

        saveMeeting.members = invitedMember;
        const meetMembers: Array<object> = saveMeeting?.members || [];

        const normalizedUser = {
          name: userData?.userName?.trim(),
          email: userData?.userEmail?.trim(),
          uuid: userData?.userUuid,
          extension: userData?.extension,
        };

        const currentUserMember = {
          ...normalizedUser,
          type: "USER",
          joinStatus: meetingType === "INSTANT" ? "YES" : "NO",
          source: "INTERNAL",
        };

        // normalize meetMembers: convert userId -> uuid
        const normalizedMembers = (meetMembers || []).map((m: any) => ({
          ...m,
          uuid: m?.userId ?? m?.uuid,
        }));

        const eventMembersRaw =
          meetingType === "INSTANT" ? [currentUserMember] : [...normalizedMembers, currentUserMember];

        const seenEventMemberKeys = new Set<string>();
        const eventMembers = eventMembersRaw.filter((member: any) => {
          const memberKey = member?.uuid || (member?.email ? String(member.email).toLowerCase().trim() : null);

          if (!memberKey) return true;
          if (seenEventMemberKeys.has(memberKey)) return false;
          seenEventMemberKeys.add(memberKey);
          return true;
        });

        const payloadOfEvent = {
          meetingId: saveMeeting?.meetingId,
          name: saveMeeting?.name || `Instant meeting ${instantMeetingTimestamp}`,
          type: meetingType,
          members: eventMembers,
          userData: {
            ...normalizedUser,
            companyUuid: userData?.companyUuid,
          },
        };

        result = await MeetingRepository.enrichMeetingResponse(saveMeeting);

        const socketId = payloadOfEvent?.members?.map((user: any) => user.uuid) || [];

        void NatsController.publishEvent("socket.emitSocketId", {
          socketId: socketId,
          emitter: "calendar-update",
          payload: {},
        });
        void NatsController.publishEvent("socket.emitSocketId", {
          socketId: socketId,
          emitter: "meeting-update",
          payload: {},
        });

        NatsController.publishEvent("chat.create.event.channel", payloadOfEvent);

        if (result?.mode === "CHAT") {
          const taskTimezone = moment.tz.zone(result?.timezone) ? result?.timezone : "Asia/Calcutta";
          const startTimeInTimezone = result?.startUtc ? moment.utc(result.startUtc).tz(taskTimezone).format() : null;

          const eventPayload = {
            meetingId: result?.meetingId,
            name: result?.name,
            duration: result?.duration,
            startTime: startTimeInTimezone,
            timezone: result?.timezone,
            status: result?.status,
            action: "update",
          };

          NatsController.publishEvent("chat.event.update", eventPayload);
        }
      }

      return result;
    } catch (error: any) {
      console.error("MeetingRepository ~ saveMeetingV2 ~ error:", error);
      if (error instanceof HttpException) throw error;
      throw new HttpException(422, `${error?.message}`);
    }
  }
  public static async createMeeting(requestData: any, userData: IUser): Promise<any> {
    try {
      const uuid = CommonHelper.generateMeetingUID();

      const existingMeetingByUUID = await Meeting.findOne({
        uuid,
      });
      if (existingMeetingByUUID) {
        throw new Error("Meeting with this UUID already exists.");
      }

      const startUtc = CommonHelper.localToUTC(requestData.startTime);
      const endUtc = new Date(startUtc.getTime() + requestData.duration * 60000);

      const startLocal = new Date(requestData.startTime);

      const endLocal = new Date(startLocal.getTime() + requestData.duration * 60000);

      // Check if the meeting is being scheduled in the past
      const currentUtc = moment.utc().toDate();
      if (startUtc < currentUtc) {
        throw new HttpException(422, `You cannot schedule a meeting in the past`);
      }

      // Check if there's an overlapping meeting in the same time slot
      const overlappingMeeting = await Meeting.findOne({
        userUuId: userData.userUuid,
        status: "Start",

        startTime: {
          $lte: moment(endLocal).format("YYYY-MM-DDT00:00:00.SSSZ"),
        }, // Meeting starts before or at the given time
        endTime: {
          $gte: moment(startLocal).format("YYYY-MM-DDT00:00:00.SSSZ"),
        },
      });

      if (overlappingMeeting) {
        throw new HttpException(422, `Another meeting is already scheduled in this time slot`);
      }
      let meetingType = "UnScheduled";
      if (requestData.startTime) {
        meetingType = "Scheduled";
      }
      const meetingData = {
        ...requestData,
        userUuid: userData.userUuid,
        uuid,
        type: meetingType,
        startUtc,
        endUtc,
        endTime: moment(endLocal).format("YYYY-MM-DD HH:mm:ss"),
      };

      const newMeeting = new Meeting(meetingData);
      await newMeeting.save();

      return newMeeting;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async listingMeetingOld(requestData: any, queryParams: any, userData: IUser): Promise<any> {
    try {
      const listType = requestData.listType;
      const page = requestData.page || 1;
      const limit = requestData.limit || 10;
      const sort = requestData?.sort
        ? requestData?.sort
        : {
            key: "createdAt",
            desc: true,
          };
      const sortBy = sort?.key ? (sort?.key == "created_at" ? "createdAt" : sort?.key) : "createdAt";
      const sortOrder = sort?.desc === undefined ? "DESC" : sort?.desc ? "DESC" : "ASC";
      const sortObj: any = {
        [sortBy]: sortOrder === "ASC" ? 1 : -1,
      };
      let queryConditions = {};
      let sortOptions = {};
      let todayDate = new Date();

      switch (listType) {
        case "upcoming":
          queryConditions = {
            status: {
              $in: ["PENDING", "START"],
            },
            type: "SCHEDULED",
            startUtc: {
              $gt: todayDate,
            }, // Future meetings
            createdById: userData.userUuid,
          };
          break;

        case "past":
          queryConditions = {
            type: "SCHEDULED",
            startUtc: {
              $lt: todayDate,
            },
            createdById: userData.userUuid,
          };
          break;

        case "invited":
          const meetingInvites = await MeetingInvite.find(
            {
              user_detail: {
                $elemMatch: { userId: userData?.userUuid },
              },
            },
            {
              meetingId: 1,
              _id: 0,
            },
          ).lean();

          const meetingIds = meetingInvites.map((item) => item.meetingId);

          queryConditions = {
            meetingId: { $in: meetingIds },
          };
          break;
        // default:
        //     throw new Error("Invalid listType. Allowed values: upcoming, past.");
      }

      if (requestData.company_uuid) {
        queryConditions = {
          ...queryConditions,
          companyId: requestData.company_uuid,
        };
      }

      const meetings = await Meeting.aggregate([
        {
          $match: queryConditions,
        },
        {
          $sort: sortObj,
        },
        {
          $skip: (page - 1) * limit,
        },
        {
          $limit: limit,
        },
        {
          $lookup: {
            from: "meeting_invites",
            localField: "meetingId",
            foreignField: "meetingId",
            as: "members",
          },
        },
        // {
        //     $match: {
        //         $and: [{
        //             $or: [{
        //                 createdById: userData.userUuid
        //             },
        //             {
        //                 "members.user_detail.userId": userData.userUuid
        //             }
        //             ]
        //         },
        //             queryConditions
        //         ]
        //     }
        // },
      ]);
      //.select("uuid name startUtc endUtc startLocal endLocal status type") // Fetch only required fields

      const updatedMeetings = meetings.map((meeting) => ({
        ...meeting,
        startTimeLocal: CommonHelper.convertToLocal(meeting?.startUtc, meeting?.timezone),
        endTimeLocal: CommonHelper.convertToLocal(meeting?.endUtc, meeting?.timezone),
      }));
      if (meetings) {
        const totalItems = await Meeting.countDocuments(queryConditions);
        const totalPages = Math.ceil(totalItems / limit);

        const response = {
          limit,
          currentPage: page,
          totalItems,
          totalPages,
          rows: updatedMeetings,
        };

        return response;
      }
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  // public static async listingMeeting(
  //     requestData: any,
  //     queryParams: any,
  //     userData: IUser
  // ): Promise<any> {
  //     try {
  //         const listType = requestData.listType;
  //         const invitedOnly = requestData.invitedOnly ?? false;
  //         const page = requestData.page || 1;
  //         const limit = requestData.limit || 10;
  //         const sort = requestData?.sort
  //             ? requestData?.sort
  //             : {
  //                 key: "createdAt",
  //                 desc: true,
  //             };
  //         const filters = requestData?.filters || [];
  //         const filterDate = requestData?.filter_date || [];
  //         const sortBy = sort?.key
  //             ? sort?.key == "created_at"
  //                 ? "createdAt"
  //                 : sort?.key
  //             : "createdAt";
  //         const sortOrder =
  //             sort?.desc === undefined ? "DESC" : sort?.desc ? "DESC" : "ASC";
  //         const sortObj: any = {
  //             [sortBy]: sortOrder === "ASC" ? 1 : -1,
  //         };
  //         let sortOptions = {};
  //         let todayDate = new Date();
  //         let meetingIds: string[] = [];
  //         let queryConditions: any = {};

  //         switch (listType) {
  //             case "upcoming_owned":
  //                 const meetingInvites = await MeetingInvite.find(
  //                     {
  //                         user_detail: { $elemMatch: { userId: userData?.userUuid } },
  //                     },
  //                     { meetingId: 1, _id: 0 }
  //                 ).lean();

  //                 meetingIds = meetingInvites.map(invite => invite.meetingId);
  //                 queryConditions = {
  //                     meetingId: { $nin: meetingIds },
  //                     status: { $in: ["PENDING", "START"] },
  //                     type: "SCHEDULED",
  //                     startUtc: { $gt: todayDate },
  //                     // createdById: userData.userUuid, // optional
  //                 };
  //                 break;

  //             case "upcoming":
  //                 queryConditions = {
  //                     status: { $in: ["PENDING", "START"] },
  //                     type: "SCHEDULED",
  //                     startUtc: { $gt: todayDate },
  //                     // createdById: userData.userUuid, // optional
  //                 };
  //                 break;

  //             case "past":
  //                 queryConditions = {
  //                     endUtc: { $lt: todayDate },
  //                     // createdById: userData.userUuid, // optional
  //                 };
  //                 break;

  //             case "ongoing":
  //                 queryConditions = {
  //                     startUtc: { $lte: todayDate },
  //                     endUtc: { $gt: todayDate },
  //                 };
  //                 break;

  //             case "invited":
  //             case "invites_upcoming": {
  //                 const meetingInvites = await MeetingInvite.find(
  //                     {
  //                         user_detail: { $elemMatch: { userId: userData?.userUuid } },
  //                     },
  //                     { meetingId: 1, _id: 0 }
  //                 ).lean();

  //                 meetingIds = meetingInvites.map(invite => invite.meetingId);

  //                 const meetingFilter = meetingIds.length ? meetingIds : ["__none__"];

  //                 queryConditions = {
  //                     meetingId: { $in: meetingFilter },
  //                 };

  //                 if (listType === "invites_upcoming") {
  //                     Object.assign(queryConditions, {
  //                         status: { $in: ["PENDING", "START"] },
  //                         type: "SCHEDULED",
  //                         startUtc: { $gt: todayDate },
  //                     });
  //                 }
  //                 break;
  //             }
  //         }

  //         for (let filter of filters) {
  //             if (filter.key === "hostName") {
  //                 queryConditions["hostName"] = { $regex: filter.value, $options: "i" };
  //             } else {
  //                 queryConditions[filter.key] = filter.value;
  //             }
  //         }

  //         const fromDate = new Date(`${filterDate?.from}T00:00:00.000Z`);
  //         const toDate = new Date(`${filterDate?.to}T23:59:59.999Z`);

  //         if (filterDate?.from && filterDate?.to) {
  //             queryConditions["startUtc"] = {
  //                 $gte: fromDate,
  //                 $lte: toDate,
  //             };
  //         }

  //         const meetings = await Meeting.aggregate([
  //             {
  //                 $match: {
  //                     ...queryConditions,
  //                 }
  //             },
  //             { $sort: sortObj },
  //             { $skip: (page - 1) * limit },
  //             { $limit: limit },
  //             {
  //                 $lookup: {
  //                     from: "meeting_invites",
  //                     let: { meetId: "$meetingId" },
  //                     pipeline: [
  //                         { $match: { $expr: { $eq: ["$meetingId", "$$meetId"] } } }
  //                     ],
  //                     as: "meeting_invites"
  //                 }
  //             },
  //             {
  //                 $addFields: {
  //                     members: {
  //                         $cond: {
  //                             if: { $isArray: "$meeting_invites.user_detail" },
  //                             then: { $arrayElemAt: ["$meeting_invites.user_detail", 0] },
  //                             else: "$meeting_invites.user_detail"
  //                         }
  //                     }
  //                 }
  //             },
  //             {
  //                 $match: {
  //                     $or: [
  //                         { createdById: userData.userUuid },
  //                         { "members.userId": userData.userUuid }
  //                     ]
  //                 }
  //             },
  //             { $project: { meeting_invites: 0 } }
  //         ]);

  //         // const meetings = await Meeting.aggregate([
  //         //     { $sort: { createdAt: -1 } },
  //         //     { $skip: 0 },
  //         //     { $limit: limit },
  //         //     {
  //         //         $lookup: {
  //         //             from: "meeting_invites",
  //         //             let: { meetId: "$meetingId" },
  //         //             pipeline: [
  //         //                 {
  //         //                     $match: {
  //         //                         $expr: { $eq: ["$meetingId", "$$meetId"] },
  //         //                     },
  //         //                 },
  //         //             ],
  //         //             as: "meeting_invites",
  //         //         },
  //         //     },
  //         //     {
  //         //         $unwind: {
  //         //             path: "$meeting_invites",
  //         //             preserveNullAndEmptyArrays: true,
  //         //         },
  //         //     },
  //         //     {
  //         //         $addFields: {
  //         //             members: "$meeting_invites.user_detail",
  //         //         },
  //         //     },
  //         //     {
  //         //         $match: {
  //         //             ...queryConditions,
  //         //             $or: [
  //         //                 { createdById: userData.userUuid },
  //         //                 { "members.userId": userData.userUuid },
  //         //             ],
  //         //         },
  //         //     },

  //         //     {
  //         //         $project: {
  //         //             meeting_invites: 0,
  //         //         },
  //         //     },
  //         // ]);

  //         //.select("uuid name startUtc endUtc startLocal endLocal status type") // Fetch only required fields

  //         const updatedMeetings = meetings.map((meeting) => ({
  //             ...meeting,
  //             startTimeLocal: CommonHelper.convertToLocal(
  //                 meeting?.startUtc,
  //                 meeting?.timezone
  //             ),
  //             endTimeLocal: CommonHelper.convertToLocal(
  //                 meeting?.endUtc,
  //                 meeting?.timezone
  //             ),
  //         }));

  //         if (meetings) {
  //             const totalItems = await Meeting.countDocuments({
  //                 ...queryConditions,
  //                 $or: [
  //                     { createdById: userData.userUuid },
  //                     { "members.userId": userData.userUuid }
  //                 ]
  //             });
  //             const totalPages = Math.ceil(totalItems / limit);

  //             const response = {
  //                 limit,
  //                 currentPage: page,
  //                 totalItems,
  //                 totalPages,
  //                 rows: updatedMeetings
  //             };

  //             return response;
  //         }
  //     } catch (error: any) {
  //         throw new HttpException(422, `${error?.message}`);
  //     }
  // }

  public static async listingMeetingLegacy(requestData: any, queryParams: any, userData: IUser): Promise<any> {
    try {
      const listType = requestData.listType;
      const invitedOnly = requestData.invitedOnly ?? false;
      const page = requestData.page || 1;
      const limit = requestData.limit || 10;
      const sort = requestData?.sort
        ? requestData?.sort
        : {
            key: "createdAt",
            desc: true,
          };
      const filters = requestData?.filters || [];
      const filterDate = requestData?.filter_date || [];
      const sortBy = sort?.key ? (sort?.key == "created_at" ? "createdAt" : sort?.key) : "createdAt";
      const sortOrder = sort?.desc === undefined ? "DESC" : sort?.desc ? "DESC" : "ASC";
      const sortObj: any = {
        [sortBy]: sortOrder === "ASC" ? 1 : -1,
      };
      let sortOptions = {};
      let todayDate = new Date();
      let meetingIds: string[] = [];
      let queryConditions: any = {};

      switch (listType) {
        case "upcoming_owned":
          const meetingInvites = await MeetingInvite.find(
            {
              user_detail: {
                $elemMatch: {
                  userId: userData?.userUuid,
                  type: MeetJoineeTypes.ADMIN,
                },
              },
            },
            { meetingId: 1, _id: 0 },
          ).lean();

          meetingIds = meetingInvites.map((invite) => invite.meetingId);

          queryConditions = {
            meetingId: { $in: meetingIds },
            status: { $in: ["PENDING", "START"] },
            type: "SCHEDULED",
            startUtc: { $gte: todayDate },
            // createdById: userData.userUuid, // optional
          };
          break;

        case "upcoming":
          queryConditions = {
            status: { $in: ["PENDING", "START"] },
            type: "SCHEDULED",
            startUtc: { $gt: todayDate },
            // createdById: userData.userUuid, // optional
          };
          break;

        case "past":
          queryConditions = {
            endUtc: { $lt: todayDate },
            createdById: userData.userUuid, // optional
          };
          break;

        case "ongoing":
          queryConditions = {
            status: { $in: ["PENDING", "START"] },
            startUtc: { $lte: todayDate },
            endUtc: { $gt: todayDate },
          };
          break;

        case "invited":
        case "invites_upcoming": {
          const meetingInvites = await MeetingInvite.find(
            {
              user_detail: {
                $elemMatch: {
                  userId: userData?.userUuid,
                  type: { $ne: MeetJoineeTypes.ADMIN },
                },
              },
            },
            { meetingId: 1, _id: 0 },
          ).lean();

          meetingIds = meetingInvites.map((invite) => invite.meetingId);

          const meetingFilter = meetingIds.length ? meetingIds : ["__none__"];

          queryConditions = {
            meetingId: { $in: meetingFilter },
          };

          if (listType === "invites_upcoming") {
            Object.assign(queryConditions, {
              status: { $in: ["PENDING", "START"] },
              type: "SCHEDULED",
              startUtc: { $gt: todayDate },
            });
          }
          break;
        }
      }

      for (let filter of filters) {
        if (filter.key === "hostName") {
          queryConditions["hostName"] = { $regex: filter.value, $options: "i" };
        } else {
          queryConditions[filter.key] = filter.value;
        }
      }

      const fromDate = new Date(`${filterDate?.from}T00:00:00.000Z`);
      const toDate = new Date(`${filterDate?.to}T23:59:59.999Z`);

      if (filterDate?.from && filterDate?.to) {
        queryConditions["startUtc"] = {
          $gte: fromDate,
          $lte: toDate,
        };
      }

      const accessMatch = ["invited", "invites_upcoming"].includes(listType)
        ? {
            members: {
              $elemMatch: {
                userId: userData.userUuid,
                type: { $ne: MeetJoineeTypes.ADMIN },
              },
            },
          }
        : {
            $or: [{ createdById: userData.userUuid }, { "members.userId": userData.userUuid }],
          };

      const meetingsAgg = await Meeting.aggregate([
        {
          $match: queryConditions,
        },
        {
          $lookup: {
            from: "meeting_invites",
            let: { meetId: "$meetingId" },
            pipeline: [{ $match: { $expr: { $eq: ["$meetingId", "$$meetId"] } } }],
            as: "meeting_invites",
          },
        },
        {
          $addFields: {
            members: {
              $cond: {
                if: { $isArray: "$meeting_invites.user_detail" },
                then: { $arrayElemAt: ["$meeting_invites.user_detail", 0] },
                else: "$meeting_invites.user_detail",
              },
            },
          },
        },
        {
          $match: accessMatch,
        },
        {
          $facet: {
            totalCount: [{ $count: "total" }],
            data: [
              { $sort: sortObj },
              { $skip: (page - 1) * limit },
              { $limit: limit },
              { $project: { meeting_invites: 0 } },
            ],
          },
        },
      ]);

      const meetings = meetingsAgg[0]?.data || [];

      const updatedMeetings = await Promise.all(
        meetings.map((meeting) => MeetingRepository.enrichMeetingResponse(meeting)),
      );

      if (meetingsAgg) {
        const totalItems = meetingsAgg[0]?.totalCount?.[0]?.total || 0;
        const totalPages = Math.ceil(totalItems / limit);

        const response = {
          limit,
          currentPage: page,
          totalItems,
          totalPages,
          rows: updatedMeetings,
        };

        return response;
      }
    } catch (error: any) {
      console.error("MeetingRepository ~ listingMeeting ~ error:", error);
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async listingMeeting(requestData: any, userData: IUser): Promise<any> {
    try {
      const listType = requestData?.listType;
      const page = Math.max(Number(requestData?.page) || 1, 1);
      const limit = Math.max(Number(requestData?.limit) || 10, 1);
      const search = typeof requestData?.search === "string" ? requestData.search.trim() : "";
      const sort = requestData?.sort || { key: "createdAt", desc: true };
      const filters = Array.isArray(requestData?.filters) ? requestData.filters : [];
      const filterDate = requestData?.filter_date || {};
      const timezone = CommonHelper.getTimezoneName(requestData?.timezone || (userData as any)?.timezone);
      const sortBy = sort?.key ? (sort?.key === "created_at" ? "createdAt" : sort?.key) : "createdAt";
      const sortObj: any = {
        [sortBy]: sort?.desc === false ? 1 : -1,
      };

      const todayDate = new Date();
      const isInvitedList = listType === "invited" || listType === "invites_upcoming";
      const isUpcomingOwned = listType === "upcoming_owned";
      const queryConditions: any = {};

      let meetingIds: string[] = [];

      if (isInvitedList || isUpcomingOwned) {
        const inviteTypeMatch = isUpcomingOwned ? MeetJoineeTypes.ADMIN : { $ne: MeetJoineeTypes.ADMIN };

        meetingIds = await MeetingInvite.distinct("meetingId", {
          user_detail: {
            $elemMatch: {
              userId: userData?.userUuid,
              type: inviteTypeMatch,
            },
          },
        });

        if (!meetingIds.length) {
          return {
            limit,
            currentPage: page,
            totalItems: 0,
            totalPages: 0,
            rows: [],
          };
        }
      }

      switch (listType) {
        case "upcoming_owned":
          Object.assign(queryConditions, {
            meetingId: { $in: meetingIds },
            status: { $in: [MeetingStatus.PENDING, MeetingStatus.START] },
            type: "SCHEDULED",
            startUtc: { $gte: todayDate },
          });
          break;
        case "upcoming":
          Object.assign(queryConditions, {
            status: { $in: [MeetingStatus.PENDING, MeetingStatus.START] },
            type: "SCHEDULED",
            startUtc: { $gt: todayDate },
          });
          break;
        case "past":
          Object.assign(queryConditions, {
            $or: [
              {
                status: MeetingStatus.COMPLETED,
                startUtc: { $lte: todayDate },
              },
              {
                endUtc: { $lt: todayDate },
              },
            ],
          });
          break;
        case "ongoing":
          Object.assign(queryConditions, {
            status: { $in: [MeetingStatus.PENDING, MeetingStatus.START] },
            startUtc: { $lte: todayDate },
            endUtc: { $gt: todayDate },
          });
          break;
        case "invited":
          Object.assign(queryConditions, {
            meetingId: { $in: meetingIds },
          });
          break;
        case "invites_upcoming":
          Object.assign(queryConditions, {
            meetingId: { $in: meetingIds },
            status: { $in: [MeetingStatus.PENDING, MeetingStatus.START] },
            type: "SCHEDULED",
            startUtc: { $gt: todayDate },
          });
          break;
      }

      for (const filter of filters) {
        if (!filter?.key) continue;
        if (filter.key === "hostName") {
          queryConditions.hostName = { $regex: filter.value, $options: "i" };
          continue;
        }
        queryConditions[filter.key] = filter.value;
      }

      if (filterDate?.from || filterDate?.to) {
        const startUtcRange =
          queryConditions.startUtc && typeof queryConditions.startUtc === "object"
            ? { ...queryConditions.startUtc }
            : {};

        const utcDateRange = CommonHelper.getUtcDateRangeFromLocalDates(
          {
            from: filterDate?.from || filterDate?.to,
            to: filterDate?.to || filterDate?.from,
          },
          timezone,
        );

        if (utcDateRange?.fromDate) {
          const currentLowerBound = startUtcRange.$gte;

          if (currentLowerBound) {
            const lowerBoundDate = new Date(currentLowerBound);
            startUtcRange.$gte = lowerBoundDate > utcDateRange.fromDate ? lowerBoundDate : utcDateRange.fromDate;
          } else {
            startUtcRange.$gte = utcDateRange.fromDate;
          }
        }
        if (utcDateRange?.toDate) {
          const currentUpperBound = startUtcRange.$lte;

          if (currentUpperBound) {
            const upperBoundDate = new Date(currentUpperBound);
            startUtcRange.$lte = upperBoundDate < utcDateRange.toDate ? upperBoundDate : utcDateRange.toDate;
          } else {
            startUtcRange.$lte = utcDateRange.toDate;
          }
        }

        queryConditions.startUtc = startUtcRange;
      }

      const searchMatch = search
        ? {
            $or: [
              {
                name: {
                  $regex: MeetingRepository.escapeRegex(search),
                  $options: "i",
                },
              },
              {
                "video_recordings.name": {
                  $regex: MeetingRepository.escapeRegex(search),
                  $options: "i",
                },
              },
              {
                hostName: {
                  $regex: MeetingRepository.escapeRegex(search),
                  $options: "i",
                },
              },
              {
                "members.name": {
                  $regex: MeetingRepository.escapeRegex(search),
                  $options: "i",
                },
              },
              {
                searchableStartDate: {
                  $regex: MeetingRepository.escapeRegex(search),
                  $options: "i",
                },
              },
              {
                searchableStartDateAlt: {
                  $regex: MeetingRepository.escapeRegex(search),
                  $options: "i",
                },
              },
            ],
          }
        : null;

      const accessMatch = isInvitedList
        ? {
            members: {
              $elemMatch: {
                userId: userData.userUuid,
                type: { $ne: MeetJoineeTypes.ADMIN },
              },
            },
          }
        : isUpcomingOwned
          ? {
              members: {
                $elemMatch: {
                  userId: userData.userUuid,
                  type: MeetJoineeTypes.ADMIN,
                },
              },
            }
          : {
              $or: [{ createdById: userData.userUuid }, { "members.userId": userData.userUuid }],
            };

      const meetingsAgg = await Meeting.aggregate([
        { $match: queryConditions },
        {
          $lookup: {
            from: "meeting_invites",
            localField: "meetingId",
            foreignField: "meetingId",
            as: "meeting_invites",
          },
        },
        ...(listType === "past"
          ? [
              {
                $lookup: {
                  from: "video_recordings",
                  let: { meetingId: "$meetingId" },
                  pipeline: [
                    {
                      $match: {
                        $expr: { $eq: ["$meetingId", "$$meetingId"] },
                      },
                    },
                    { $limit: 1 },
                    { $project: { _id: 1 } },
                  ],
                  as: "recording_exists",
                },
              },
            ]
          : []),
        ...(search
          ? [
              {
                $lookup: {
                  from: "video_recordings",
                  let: { meetingId: "$meetingId" },
                  pipeline: [
                    {
                      $match: {
                        $expr: { $eq: ["$meetingId", "$$meetingId"] },
                      },
                    },
                    { $project: { name: 1 } },
                  ],
                  as: "video_recordings",
                },
              },
            ]
          : []),
        {
          $addFields: {
            recording: listType === "past" ? { $gt: [{ $size: "$recording_exists" }, 0] } : false,
            members: {
              $ifNull: [{ $arrayElemAt: ["$meeting_invites.user_detail", 0] }, []],
            },
            searchableStartDate: {
              $cond: [
                { $ifNull: ["$startUtc", false] },
                {
                  $dateToString: {
                    format: "%Y-%m-%d",
                    date: "$startUtc",
                    timezone: "UTC",
                  },
                },
                "",
              ],
            },
            searchableStartDateAlt: {
              $cond: [
                { $ifNull: ["$startUtc", false] },
                {
                  $dateToString: {
                    format: "%d-%m-%Y",
                    date: "$startUtc",
                    timezone: "UTC",
                  },
                },
                "",
              ],
            },
          },
        },
        { $match: accessMatch },
        ...(searchMatch ? [{ $match: searchMatch }] : []),
        {
          $facet: {
            totalCount: [{ $count: "total" }],
            data: [
              { $sort: sortObj },
              { $skip: (page - 1) * limit },
              { $limit: limit },
              {
                $project: {
                  meeting_invites: 0,
                  recording_exists: 0,
                  video_recordings: 0,
                  searchableStartDate: 0,
                  searchableStartDateAlt: 0,
                },
              },
            ],
          },
        },
      ]);

      const meetings = meetingsAgg[0]?.data || [];
      const totalItems = meetingsAgg[0]?.totalCount?.[0]?.total || 0;
      const totalPages = Math.ceil(totalItems / limit);

      const updatedMeetings = await Promise.all(
        meetings.map((meeting) => MeetingRepository.enrichMeetingResponse(meeting)),
      );

      return {
        limit,
        currentPage: page,
        totalItems,
        totalPages,
        rows: updatedMeetings,
      };
    } catch (error: any) {
      console.error("MeetingRepository ~ listingMeeting ~ error:", error);
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async listingMeetingAdmin(requestData: any, queryParams: any, userData: IUser): Promise<any> {
    try {
      const listType = requestData.listType;
      const invitedOnly = requestData.invitedOnly ?? false;
      const page = requestData.page || 1;
      const limit = requestData.limit || 10;
      const sort = requestData?.sort
        ? requestData?.sort
        : {
            key: "createdAt",
            desc: true,
          };
      const filters = requestData?.filter || [];
      //  const filterDate = requestData?.filter_date || [];
      const search = requestData?.search || "";
      const sortBy = sort?.key ? (sort?.key == "created_at" ? "createdAt" : sort?.key) : "createdAt";
      const sortOrder = sort?.desc === undefined ? "DESC" : sort?.desc ? "DESC" : "ASC";
      const sortObj: any = {
        [sortBy]: sortOrder === "ASC" ? 1 : -1,
      };
      let sortOptions = {};
      let todayDate = new Date();
      let meetingIds: string[] = [];
      let queryConditions: any = {};

      queryConditions = {
        companyId: requestData?.company_uuid,
      };

      for (let filter of filters) {
        if (filter.key === "hostName") {
          queryConditions["hostName"] = { $regex: filter.value, $options: "i" };
        } else if (filter.key === "date") {
          queryConditions["startUtc"] = {
            $gte: new Date(`${filter.value.from}T00:00:00.000Z`),
            $lte: new Date(`${filter.value.to}T23:59:59.999Z`),
          };
        } else {
          queryConditions[filter.key] = filter.value;
        }
      }

      // const fromDate = new Date(`${filterDate?.from}T00:00:00.000Z`);
      // const toDate = new Date(`${filterDate?.to}T23:59:59.999Z`);

      // if (filterDate?.from && filterDate?.to) {
      //     queryConditions["startUtc"] = {
      //         $gte: fromDate,
      //         $lte: toDate,
      //     };
      // }

      if (search) {
        queryConditions["$or"] = [
          { name: { $regex: search, $options: "i" } },
          { type: { $regex: search, $options: "i" } },
          { meetingId: { $regex: search, $options: "i" } },
          { status: { $regex: search, $options: "i" } },
        ];
      }

      const meetingsAgg = await Meeting.aggregate([
        {
          $match: {
            ...queryConditions,
          },
        },
        {
          $facet: {
            totalCount: [{ $count: "total" }],
            data: [
              { $sort: sortObj },
              { $skip: (page - 1) * limit },
              { $limit: limit },

              {
                $lookup: {
                  from: "meeting_invites",
                  let: { meetId: "$meetingId" },
                  pipeline: [
                    {
                      $match: {
                        $expr: { $eq: ["$meetingId", "$$meetId"] },
                      },
                    },
                  ],
                  as: "meeting_invites",
                },
              },
              {
                $lookup: {
                  from: "video_recordings",
                  let: { meetId: "$meetingId" },
                  pipeline: [
                    {
                      $match: {
                        $expr: { $eq: ["$meetingId", "$$meetId"] },
                      },
                    },
                    {
                      $sort: {
                        createdAt: -1,
                      },
                    },
                  ],
                  as: "video_recordings",
                },
              },
              {
                $project: {
                  meeting_invites: 0,
                },
              },
            ],
          },
        },
      ]);

      const meetings = meetingsAgg[0]?.data || [];

      const updatedMeetings = await Promise.all(
        meetings.map(async (meeting) => {
          const videoRecordings = meeting?.video_recordings || [];
          const updatedRecordings = await Promise.all(
            videoRecordings.map(async (recording: any) => {
              const urlExtension = "/api";
              const fileUrlRecording = recording?.name
                ? `${secret.MAIN_API_URL}${urlExtension}/media/direct/${recording?.companyId || meeting?.companyId}/video_recording/${recording.name}`
                : null;
              const fileSizeRecording = fileUrlRecording
                ? await MeetingRepository.getFileSizeByUrl(fileUrlRecording)
                : null;

              return {
                ...recording,
                fileUrlRecording,
                fileSizeRecording,
              };
            }),
          );
          const fileUrlRecording = updatedRecordings.reduce((urls: string[], recording: any) => {
            if (recording?.fileUrlRecording) {
              urls.push(recording.fileUrlRecording);
            }
            return urls;
          }, []);

          return {
            ...meeting,
            video_recordings: updatedRecordings,
            fileUrlRecording,
            // startTimeLocal: CommonHelper.convertToLocal(
            //     meeting?.startUtc,
            //     meeting?.timezone
            // ),
            // endTimeLocal: CommonHelper.convertToLocal(
            //     meeting?.endUtc,
            //     meeting?.timezone
            // ),
          };
        }),
      );

      if (meetingsAgg) {
        const totalItems = meetingsAgg[0]?.totalCount?.[0]?.total || 0;
        const totalPages = Math.ceil(totalItems / limit);

        const response = {
          limit,
          currentPage: page,
          total: totalItems,
          totalPages,
          rows: updatedMeetings,
        };

        return response;
      }
    } catch (error: any) {
      console.error("MeetingRepository ~ listingMeetingAdmin ~ error:", error);
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async invitationMeeting(requestData: any, queryParams: any, userData: IUser): Promise<any> {
    try {
      const listType = queryParams.listType;
      let queryConditions = {};
      let sortOptions = {};

      switch (listType) {
        case "upcoming":
          queryConditions = {
            userId: userData.userUuid,
            status: "Start", // No need for $in when checking a single value
            type: "Scheduled",
            startUtc: {
              $gt: new Date(),
            }, // Future meetings
          };
          break;

        case "past":
          queryConditions = {
            userId: userData.userUuid,
            status: {
              $in: ["Completed", "Cancelled"],
            },
            team: {
              $in: ["N", "I"],
            },
          };
          sortOptions = {
            startLocal: -1,
          }; // Sort past meetings by descending order
          break;

        default:
          throw new Error("Invalid listType. Allowed values: upcoming, past.");
      }

      const meetings = await Meeting.find(queryConditions)
        .sort(sortOptions)
        .select("uuid name startUtc endUtc startLocal endLocal status type") // Fetch only required fields
        .exec();

      return meetings;
    } catch (error: any) {
      console.error("MeetingRepository ~ invitationMeeting ~ error:", error);
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async getMeetingDetail(requestData: any, queryParams: any): Promise<any> {
    try {
      const meetingId = queryParams?.meetingId;
      if (!meetingId) {
        throw new HttpException(422, `Meeting ID is required`);
      }
      const getMeetingDetail = await Meeting.aggregate([
        {
          $match: {
            meetingId: meetingId,
          },
        },
        {
          $lookup: {
            from: "meeting_invites",
            localField: "meetingId",
            foreignField: "meetingId",
            as: "members",
          },
        },
        {
          $lookup: {
            from: "video_recordings",
            localField: "meetingId",
            foreignField: "meetingId",
            as: "video_recordings",
          },
        },
      ]);

      const updatedMeetingDetail = await Promise.all(
        getMeetingDetail.map(async (meeting) => {
          if (meeting.video_recordings && meeting.video_recordings.length > 0) {
            meeting.video_recordings = await Promise.all(
              meeting.video_recordings.map(async (recording) => {
                let urlExtension = `/api`;
                const fileUrl = `${secret.MAIN_API_URL}${urlExtension}/media/direct/${recording.companyId}/video_recording/${recording.name}`;
                const fileSize = await MeetingRepository.getFileSizeByUrl(fileUrl);
                return {
                  ...recording,
                  fileUrl,
                  fileSize,
                };
              }),
            );
          }
          return meeting;
        }),
      );

      return updatedMeetingDetail;
    } catch (error: any) {
      console.error("MeetingRepository ~ getMeetingDetail ~ error:", error);
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async getMeetingByMeetingId(meetingId: string): Promise<any> {
    const getMeetingDetail = await Meeting.aggregate([
      {
        $match: {
          meetingId: meetingId,
        },
      },
      {
        $lookup: {
          from: "meeting_invites",
          localField: "meetingId",
          foreignField: "meetingId",
          as: "meeting_invites",
        },
      },
      {
        $unwind: {
          path: "$meeting_invites",
          preserveNullAndEmptyArrays: true,
        },
      },
    ]);

    return getMeetingDetail[0];
  }

  public static async joinMeetingValidationLegacy(requestData: any, userData: IUser) {
    try {
      const { password, token, meetingId, sessionId, confirm, userDetail, name, email } = requestData;

      let meeting = await this.getMeetingByMeetingId(meetingId);
      if (!meeting) {
        throw new HttpException(400, "Meeting does not exist.");
      }

      let isHost = false;

      const hasAccessTokenUser =
        !!token &&
        (meeting?.createdById === userDetail?.uuid ||
          meeting?.meeting_invites?.user_detail?.some((user: any) => user.userId === userDetail?.uuid));

      const validateMeetingWindow = async () => {
        const meetingStatus = await this.checkInBetweenTime(meeting);
        if (meetingStatus.status === false) {
          throw new HttpException(400, JSON.stringify(meetingStatus));
        }
      };

      const validatePassword = () => {
        if (!password && meeting?.password) {
          throw new HttpException(
            400,
            JSON.stringify({
              screen: 1,
              password: true,
              message: "Password is required!",
            }),
          );
        }

        if (password && meeting?.password && meeting.password !== password) {
          throw new HttpException(400, hasAccessTokenUser ? "Password is invalid!" : "Invalid password.");
        }
      };

      const alreadyJoinedResponse = (existingSessionId: string | null) => ({
        status: 200,
        message: "User already joined in this meeting",
        sessionId: existingSessionId || null,
      });

      if (hasAccessTokenUser) {
        const isOwner = meeting?.createdById === userDetail?.uuid;

        if (isOwner) {
          isHost = true;

          await validateMeetingWindow();

          if (meeting.isHostJoined && meeting.sessionId && meeting.sessionId !== sessionId) {
            return alreadyJoinedResponse(meeting.sessionId);
          }

          await Meeting.findOneAndUpdate(
            { meetingId },
            {
              status: MeetingStatus.START,
              isHostJoined: true,
              sessionId,
            },
            {
              new: true,
              lean: true,
            },
          );
        } else {
          if (meeting.type === MeetingType.SCHEDULED || meeting.status === MeetingStatus.START) {
            validatePassword();

            if (meeting.type === MeetingType.SCHEDULED) {
              await validateMeetingWindow();
            }

            const invite = await MeetingInvite.findOne({
              meetingId: meeting.meetingId,
              "user_detail.userId": userDetail?.uuid,
            });

            const alreadyIn = invite?.user_detail?.find((u: any) => u.userId === userDetail?.uuid);

            if (alreadyIn?.meetJoined) {
              if (!confirm && alreadyIn.sessionId && alreadyIn.sessionId !== sessionId) {
                return alreadyJoinedResponse(alreadyIn.sessionId);
              }
            }

            await MeetingInvite.updateOne(
              {
                meetingId: meeting.meetingId,
                "user_detail.userId": userDetail?.uuid,
              },
              {
                $set: {
                  "user_detail.$.joinStatus": "YES",
                  "user_detail.$.meetJoined": true,
                  "user_detail.$.sessionId": sessionId,
                },
              },
            );
          }
        }
      } else {
        if (meeting.type === MeetingType.PRIVATE) {
          throw new HttpException(400, "You have no access to join this meeting");
        }

        await validateMeetingWindow();
        validatePassword();

        if (name || email) {
          const existingGuest = await MeetingInvite.findOne({
            meetingId,
            "user_detail.email": email,
          });

          const guest = existingGuest?.user_detail?.find((u: any) => u.email === email);

          if (guest?.joinStatus === "YES") {
            if (!confirm && guest.sessionId && guest.sessionId !== sessionId) {
              return alreadyJoinedResponse(guest.sessionId);
            }

            if (confirm) {
              await MeetingInvite.updateOne(
                {
                  meetingId,
                  "user_detail.email": email,
                },
                {
                  $set: {
                    "user_detail.$.joinStatus": "YES",
                    "user_detail.$.name": name ?? "Guest",
                    "user_detail.$.meetJoined": true,
                    "user_detail.$.sessionId": sessionId,
                  },
                },
              );
            }
          } else {
            await MeetingInvite.findOneAndUpdate(
              { meetingId },
              {
                $push: {
                  user_detail: {
                    name: name ?? "Guest",
                    email: email ?? null,
                    type: "GUEST",
                    joinStatus: "YES",
                    meetJoined: true,
                    sessionId,
                    source: "EXTERNAL",
                  },
                },
              },
              { upsert: true },
            );
          }
        }
      }

      meeting = await this.getMeetingByMeetingId(meetingId);
      meeting.isHost = isHost;

      if (meeting.status === MeetingStatus.START) {
        const currTime = moment().utc().valueOf();
        const endTime = moment(meeting.endUtc).valueOf();
        meeting.remainingTimeOfMeeting = moment(endTime).diff(currTime, "millisecond");
      }

      return meeting;
    } catch (error: any) {
      console.error("MeetingRepository ~ joinMeetingValidationLegacy ~ error:", error);
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async joinMeetingValidation(requestData: any, userData?: IUser) {
    try {
      const { meetingId, userDetail } = requestData;

      const meeting = await this.getMeetingByMeetingId(meetingId);

      if (!meeting) {
        throw new HttpException(400, "Meeting does not exist.");
      }
      const isStartedMeeting = `${meeting?.status ?? ""}`.toUpperCase() === MeetingStatus.START;

      const meetingStatus = await this.checkInBetweenTime(meeting);
      if (meetingStatus.status === false && !isStartedMeeting) {
        throw new HttpException(400, JSON.stringify(meetingStatus));
      }

      const isHost = meeting?.createdById === userDetail?.uuid;
      let remainingTimeOfMeeting: number | null = null;

      if (isStartedMeeting) {
        const currTime = moment().utc().valueOf();
        const endTime = moment(meeting.endUtc).valueOf();
        remainingTimeOfMeeting = moment(endTime).diff(currTime, "millisecond");
      }

      return {
        meetingId: meeting?.meetingId ?? null,
        allowHost: meeting?.allowHost ?? null,
        companyId: meeting?.companyId ?? null,
        createdById: meeting?.createdById ?? null,
        duration: meeting?.duration ?? null,
        endUtc: meeting?.endUtc ?? null,
        hostName: meeting?.hostName ?? null,
        isHostJoined: meeting?.isHostJoined ?? false,
        mode: meeting?.mode ?? null,
        name: meeting?.name ?? null,
        passwordRequired: meeting?.password ? true : false,
        startUtc: meeting?.startUtc ?? null,
        status: meeting?.status ?? null,
        timezone: meeting?.timezone ?? null,
        type: meeting?.type ?? null,
        isHost,
        remainingTimeOfMeeting,
        videoFeatures: meeting?.videoFeatures ?? null,
      };
    } catch (error: any) {
      const errorMessage = error?.response?.message || error?.message;

      console.warn("MeetingRepository ~ joinMeetingValidation ~ error:", errorMessage);

      throw new HttpException(422, errorMessage);
    }
  }

  public static async meetingPasswordValidation(requestData: any, userData?: IUser) {
    try {
      console.log("MeetingRepository ~ meetingPasswordValidation ~ requestData:", requestData);

      const { meetingId, password } = requestData;

      const meeting = await this.getMeetingByMeetingId(meetingId);
      if (!meeting) {
        throw new HttpException(400, "Meeting does not exist.");
      }

      const meetingStatus = await this.checkInBetweenTime(meeting);
      if (meetingStatus.status === false) {
        throw new HttpException(400, JSON.stringify(meetingStatus));
      }

      const savedPassword = `${meeting?.password ?? ""}`;
      const providedPassword = `${password ?? ""}`;

      if (!savedPassword || savedPassword === providedPassword) {
        return {
          meetingId: meeting?.meetingId ?? null,
          passwordRequired: !!savedPassword,
          isPasswordValid: true,
        };
      }

      throw new HttpException(400, "Invalid password.");
    } catch (error: any) {
      console.error("MeetingRepository ~ meetingPasswordValidation ~ error:", error);

      if (error instanceof HttpException) {
        throw error;
      }
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async checkInBetweenTime(meeting, allowHost = "N") {
    allowHost = "N"; // Set static NO for now
    const currTime = moment().utc().valueOf();
    const startTime = moment.utc(meeting.startUtc).valueOf();
    const endTime = moment.utc(meeting.endUtc).valueOf();
    const isStartedMeeting = `${meeting?.status ?? ""}`.toUpperCase() === MeetingStatus.START;

    const responseObj: any = { status: true };
    if (meeting.type == "SCHEDULED" && !isStartedMeeting) {
      if (currTime < startTime) {
        responseObj.screen = 0;
        responseObj.status = false;
        responseObj.message = `This meeting has not yet started. Meeting will start at ${meeting.startUtc} UTC`;
        responseObj.data = {
          start_utc_time: meeting.startUtc,
          start_local_time: CommonHelper.convertToLocal(meeting?.startUtc, meeting?.timezone),
          timezone: meeting?.timezone,
        };
      }
    }
    if (currTime >= endTime && !isStartedMeeting) {
      responseObj.screen = 0;
      responseObj.status = false;
      ((responseObj.message = `Meeting link has been expired as the meeting is already ended`),
        (responseObj.data = {
          start_utc_time: meeting.startUtc,
          start_local_time: CommonHelper.convertToLocal(meeting?.startUtc, meeting?.timezone),
          timezone: meeting?.timezone,
        }));
    }
    return responseObj;
  }

  public static async sendMeetingInvitesLegacy(requestData: any, userData: IUser): Promise<any> {
    try {
      const { meetingId, members } = requestData;
      const getMeetingDetail = await Meeting.findOne({
        meetingId: meetingId,
      });

      if (getMeetingDetail) {
        const invitedMembers = members?.length
          ? await Promise.all(
              members.map(async ({ user_uuid, email, name, type }) => ({
                userId: [MeetJoineeTypes.USER, MeetJoineeTypes.ADMIN].includes(type)
                  ? user_uuid
                  : await CommonHelper.generateUUIDv5(`${email}${meetingId}`),
                hash: await CommonHelper.generateLengthBasedTimeString(8),
                email,
                name,
                type,
                joinStatus: getMeetingDetail.type == "INSTANT" && type == MeetJoineeTypes.ADMIN ? "YES" : "NO",
                meetJoined: getMeetingDetail.type == "INSTANT" && type == MeetJoineeTypes.ADMIN,
                source: [MeetJoineeTypes.USER, MeetJoineeTypes.ADMIN].includes(type) ? "INTERNAL" : "EXTERNAL",
              })),
            )
          : [];

        const meetingInvites = await MeetingInvite.findOneAndUpdate(
          { meetingId },
          { $set: { user_detail: invitedMembers } },
          { upsert: true, lean: true, new: true },
        );

        let meetingDetail: any = {
          name: getMeetingDetail?.name,
          status: getMeetingDetail?.status,
          duration: getMeetingDetail?.duration,
          startUtc: getMeetingDetail?.startUtc,
        };

        if (meetingInvites && meetingInvites?.user_detail) {
          meetingDetail.members = meetingInvites.user_detail;
        }
        const meetMembers: Array<object> = (meetingDetail?.members ?? []).filter(
          (member: any) => member?.type != "ADMIN",
        );

        // normalize meetMembers: convert userId -> uuid
        const normalizedMembers = (meetMembers || []).map((m: any) => ({
          ...m,
          uuid: m?.userId,
        }));

        const payloadOfEvent = {
          chatId: meetingId,
          action: "add",
          userID: userData.userUuid,
          members: normalizedMembers,
          socketUser: null,
        };

        NatsController.publishEvent("chat.update.member.from.channel", payloadOfEvent);

        return meetingDetail;
      } else {
        throw new HttpException(422, `Meeting does not exist!`);
      }
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async sendMeetingInvites(requestData: any, userData: IUser): Promise<any> {
    try {
      const { meetingId, members } = requestData;
      const getMeetingDetail = await Meeting.findOne({
        meetingId: meetingId,
      });

      if (getMeetingDetail) {
        const invitedMembers = members?.length
          ? await Promise.all(
              members.map(async ({ user_uuid, email, name, type }) => ({
                userId: [MeetJoineeTypes.USER, MeetJoineeTypes.ADMIN].includes(type)
                  ? user_uuid
                  : await CommonHelper.generateUUIDv5(`${email}${meetingId}`),
                hash: await CommonHelper.generateLengthBasedTimeString(8),
                email,
                name,
                type,
                joinStatus: getMeetingDetail.type == "INSTANT" && type == MeetJoineeTypes.ADMIN ? "YES" : "NO",
                meetJoined: getMeetingDetail.type == "INSTANT" && type == MeetJoineeTypes.ADMIN,
                invited: true,
                source: [MeetJoineeTypes.USER, MeetJoineeTypes.ADMIN].includes(type) ? "INTERNAL" : "EXTERNAL",
              })),
            )
          : [];

        const existingInviteDoc = await MeetingInvite.findOne({ meetingId }).select("user_detail").lean();

        const getMemberKey = (member: any) =>
          member?.userId || (member?.email ? String(member.email).toLowerCase().trim() : null);

        const existingMembers = existingInviteDoc?.user_detail ?? [];
        const existingMemberKeys = new Set(existingMembers.map((member: any) => getMemberKey(member)).filter(Boolean));

        const uniqueIncomingMembersMap = new Map();
        for (const member of invitedMembers) {
          const memberKey = getMemberKey(member);
          if (!memberKey || uniqueIncomingMembersMap.has(memberKey)) continue;
          uniqueIncomingMembersMap.set(memberKey, member);
        }

        const uniqueIncomingMembers = Array.from(uniqueIncomingMembersMap.values());
        const incomingMemberKeys = new Set(
          uniqueIncomingMembers.map((member: any) => getMemberKey(member)).filter(Boolean),
        );

        const meetingCreatorId = getMeetingDetail?.createdById;
        const removableMembers = existingMembers.filter((member: any) => {
          const memberKey = getMemberKey(member);
          if (!memberKey) return false;

          const isMeetingCreator =
            !!meetingCreatorId && (member?.userId === meetingCreatorId || member?.uuid === meetingCreatorId);

          if (isMeetingCreator) return false;

          return !incomingMemberKeys.has(memberKey);
        });

        const removableUserIds = removableMembers.map((member: any) => member?.userId).filter(Boolean);
        const removableEmails = removableMembers
          .filter((member: any) => !member?.userId)
          .map((member: any) =>
            String(member?.email || "")
              .toLowerCase()
              .trim(),
          )
          .filter(Boolean);

        const newInvitedMembers = uniqueIncomingMembers.filter((member: any) => {
          const memberKey = getMemberKey(member);
          return memberKey && !existingMemberKeys.has(memberKey);
        });

        let meetingInvites: any = existingInviteDoc;
        const upsertInviteBase = {
          $setOnInsert: {
            meetingId,
            companyId: getMeetingDetail?.companyId ?? null,
            siteId: getMeetingDetail?.siteId ?? null,
          },
        };

        if (!existingInviteDoc) {
          meetingInvites = await MeetingInvite.findOneAndUpdate({ meetingId }, upsertInviteBase, {
            upsert: true,
            lean: true,
            new: true,
          });
        }

        const pullConditions: any[] = [];
        if (removableUserIds.length > 0) {
          pullConditions.push({ userId: { $in: removableUserIds } });
        }
        if (removableEmails.length > 0) {
          pullConditions.push({ email: { $in: removableEmails } });
        }

        if (pullConditions.length > 0) {
          meetingInvites = await MeetingInvite.findOneAndUpdate(
            { meetingId },
            {
              ...upsertInviteBase,
              $pull: {
                user_detail: pullConditions.length === 1 ? pullConditions[0] : { $or: pullConditions },
              },
            },
            { upsert: true, lean: true, new: true },
          );
        }

        if (newInvitedMembers.length > 0) {
          meetingInvites = await MeetingInvite.findOneAndUpdate(
            { meetingId },
            {
              ...upsertInviteBase,
              $push: { user_detail: { $each: newInvitedMembers } },
            },
            { upsert: true, lean: true, new: true },
          );
        }

        const meetingDetail: any = {
          name: getMeetingDetail?.name,
          status: getMeetingDetail?.status,
          duration: getMeetingDetail?.duration,
          startUtc: getMeetingDetail?.startUtc,
          members: meetingInvites?.user_detail ?? existingMembers,
        };

        const normalizeForEvent = (list: any[]) =>
          (list || [])
            .filter((member: any) => member?.type != "ADMIN")
            .map((member: any) => ({
              ...member,
              uuid: member?.userId ?? member?.uuid,
            }));

        const normalizedAddedMembers = normalizeForEvent(newInvitedMembers);
        const normalizedRemovedMembers = normalizeForEvent(removableMembers);

        const addPayloadOfEvent = {
          chatId: meetingId,
          action: "add",
          userID: userData.userUuid,
          members: normalizedAddedMembers,
          socketUser: null,
        };

        const removePayloadOfEvent = {
          chatId: meetingId,
          action: "remove",
          userID: userData.userUuid,
          members: normalizedRemovedMembers,
          socketUser: null,
        };

        if (normalizedAddedMembers.length > 0) {
          NatsController.publishEvent("chat.update.member.from.channel", addPayloadOfEvent);
        }

        if (normalizedRemovedMembers.length > 0) {
          NatsController.publishEvent("chat.update.member.from.channel", removePayloadOfEvent);
        }

        return meetingDetail;
      } else {
        throw new HttpException(422, `Meeting does not exist!`);
      }
    } catch (error: any) {
      console.error("MeetingRepository ~ sendMeetingInvites ~ error:", error);
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async deleteMeeting(queryParams: any, userData: IUser): Promise<any> {
    try {
      const meetingId = String(queryParams?.meetingId ?? "").trim();

      if (!meetingId) {
        throw new HttpException(422, `Meeting ID is required`);
      }

      await MeetingRepository.fiveMinutesBeforeMeetingValidation(meetingId);

      const userCompanyUuid = String(userData?.companyUuid ?? "").trim();
      const existingMeeting = await Meeting.findOne({ meetingId }).select("companyId").lean();

      if (!existingMeeting) {
        throw new HttpException(404, "Meeting not found");
      }

      if (String(existingMeeting?.companyId ?? "") !== userCompanyUuid) {
        throw new HttpException(403, "You have no access to delete this meeting");
      }

      const meetingInvites = await MeetingInvite.findOne({ meetingId }).select("user_detail").lean();

      const meetingDeleteResult = await Meeting.findOneAndDelete({
        meetingId,
        companyId: userCompanyUuid,
      });

      const getCalendarAccess = await Calendar.findOne({
        userId: userData?.userUuid,
        companyId: userData?.companyUuid,
      }).select("-_id googleAccessToken outlookAccessToken googleCalendarId outlookCalendarId");

      if (!meetingDeleteResult) {
        throw new HttpException(404, "Meeting not found");
      }

      await Promise.all([MeetingInvite.deleteOne({ meetingId }), VideoRecording.deleteMany({ meetingId })]);

      const resultObj: any = meetingDeleteResult.toObject?.() || meetingDeleteResult;

      resultObj.members = meetingInvites?.user_detail ?? [];

      if (getCalendarAccess) {
        resultObj.googleAccessToken = getCalendarAccess.googleAccessToken;
        resultObj.outlookAccessToken = getCalendarAccess.outlookAccessToken;
        resultObj.googleCalendarId = getCalendarAccess.googleCalendarId;
        resultObj.outlookCalendarId = getCalendarAccess.outlookCalendarId;
      }

      if (meetingInvites) {
        const socketId = meetingInvites?.user_detail?.map((user: any) => user.userId) || [];

        NatsController.publishEvent("socket.emitSocketId", {
          socketId: socketId,
          emitter: "meeting-update",
          payload: {},
        });
      }

      if (meetingDeleteResult) {
        NatsController.publishEvent("chat.destroy.chat", {
          chatId: meetingId,
        });
      }

      return resultObj;
    } catch (error: any) {
      console.error("MeetingRepository ~ deleteMeeting ~ error:", error);
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async saveRecording(requestData: any): Promise<any> {
    try {
      const { meetingId, fileName, duration, fileSize } = requestData;

      // const updatedMeeting = await Meeting.findOneAndUpdate(
      //   {
      //     meetingId: meetingId,
      //   },
      //   {
      //     $set: {
      //       recordingFileName: fileName,
      //     },
      //   },
      //   {
      //     new: true,
      //   },
      // );

      // const recordingExist = await VideoRecording.findOne({
      //   meetingId,
      // });

      // if (recordingExist) {
      //   throw new HttpException(
      //     404,
      //     "Recording already exists for this meeting.",
      //   );
      // }

      const updatedMeeting = await Meeting.findOne(
        { meetingId },
        { companyId: 1, siteId: 1, createdById: 1, _id: 0 },
      ).lean();

      if (!updatedMeeting) return;

      await VideoRecording.create({
        ...updatedMeeting,
        meetingId,
        name: fileName,
        recordingDuration: duration,
        recordingSize: fileSize,
      });

      return true;
    } catch (error: any) {
      console.error("MeetingRepository ~ saveRecording ~ error:", error);
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async videoRecordingList(requestData: any, userData: IUser): Promise<any> {
    try {
      const recordingType = requestData.recordingType;
      const page = requestData.page || 1;
      const limit = requestData.limit || 10;
      const filterDate = requestData?.filter_date || [];
      const timezone = CommonHelper.getTimezoneName(requestData?.timezone || (userData as any)?.timezone);

      const sort = requestData?.sort || { key: "createdAt", desc: true };
      const sortBy = sort.key === "created_at" ? "createdAt" : sort.key || "createdAt";
      const sortOrder = sort.desc === undefined ? -1 : sort.desc ? -1 : 1;

      let matchCondition: any = {
        companyId: userData?.companyUuid,
      };

      if (recordingType === "USER") {
        matchCondition.createdById = userData?.userUuid;
      } else if (recordingType === "ALL") {
        matchCondition.$or = [
          { createdById: userData?.userUuid },
          { sharedVideoReceiverIds: { $in: [userData.userUuid] } },
        ];
      } else if (recordingType === "SHARED") {
        matchCondition.sharedVideoReceiverIds = { $in: [userData.userUuid] };
      } else if (recordingType !== "ALL") {
        throw new Error("Invalid recording type. Allowed values: ALL, USER.");
      }

      if (filterDate?.from || filterDate?.to) {
        const utcDateRange = CommonHelper.getUtcDateRangeFromLocalDates(
          {
            from: filterDate?.from || filterDate?.to,
            to: filterDate?.to || filterDate?.from,
          },
          timezone,
        );

        if (utcDateRange) {
          matchCondition.createdAt = {
            $gte: utcDateRange.fromDate,
            $lte: utcDateRange.toDate,
          };
        }
      }

      // const aggregationPipeline: any[] = [
      //     { $match: matchCondition },
      //     { $sort: { [sortBy]: sortOrder } },
      //     { $skip: (page - 1) * limit },
      //     { $limit: limit },
      //     {
      //         $lookup: {
      //             from: "meetings",
      //             localField: "meetingId",
      //             foreignField: "meetingId",
      //             as: "meeting",
      //         },
      //     },
      //     {
      //         $unwind: {
      //             path: "$meeting",
      //             preserveNullAndEmptyArrays: true,
      //         },
      //     },
      //     {
      //         $lookup: {
      //             from: "meeting_invites",
      //             localField: "meeting.meetingId",
      //             foreignField: "meetingId",
      //             as: "meeting.members",
      //         },
      //     },
      //     {
      //         $addFields: {
      //             fileUrl: {
      //                 $concat: [
      //                     secret.MAIN_API_URL,
      //                     "/api/media/direct/",
      //                     "$meetingId",
      //                     "/video_recording/",
      //                     "$name",
      //                 ],
      //             },
      //         },
      //     },
      // ];

      // const videoRecordingList = await VideoRecording.aggregate(
      //     aggregationPipeline
      // );
      // const totalItems = await VideoRecording.countDocuments(matchCondition);
      // const totalPages = Math.ceil(totalItems / limit);

      // return {
      //     limit,
      //     currentPage: page,
      //     totalItems,
      //     totalPages,
      //     rows: videoRecordingList,
      // };

      const result = await VideoRecording.aggregate([
        { $match: matchCondition },
        { $sort: { [sortBy]: sortOrder } },
        { $skip: (page - 1) * limit },
        { $limit: limit },
        {
          $lookup: {
            from: "meetings",
            localField: "meetingId",
            foreignField: "meetingId",
            pipeline: [
              {
                $project: {
                  _id: 0,
                  meetingId: 1,
                  createdById: 1,
                  name: 1,
                  createdAt: 1,
                },
              },
            ],
            as: "meeting",
          },
        },
        {
          $unwind: {
            path: "$meeting",
            preserveNullAndEmptyArrays: true,
          },
        },
        {
          $lookup: {
            from: "meeting_invites",
            localField: "meeting.meetingId",
            foreignField: "meetingId",
            pipeline: [
              {
                $project: {
                  _id: 0,
                  user_detail: 1,
                },
              },
            ],
            as: "meeting.members",
          },
        },
        {
          $addFields: {
            "meeting.members": {
              $reduce: {
                input: "$meeting.members",
                initialValue: [],
                in: {
                  $concatArrays: ["$$value", "$$this.user_detail"],
                },
              },
            },
          },
        },
        {
          $project: {
            _id: 1,
            meetingId: 1,
            companyId: 1,
            createdById: 1,
            sharedVideoReceiverIds: 1,
            name: 1,
            recordingDuration: 1,
            recordingSize: 1,
            meeting: 1,
            createdAt: 1,
          },
        },
      ]);

      const totalItems = await VideoRecording.countDocuments(matchCondition);
      const totalPages = Math.ceil(totalItems / limit);

      return {
        limit,
        currentPage: page,
        totalItems,
        totalPages,
        rows: result,
      };
    } catch (error: any) {
      console.error("MeetingRepository ~ videoRecordingList ~ error:", error);
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async getMeetingSummary(requestData: any, userData: IUser): Promise<any> {
    try {
      const companyId = userData.companyUuid;

      const now = moment();
      const weekStartDate = now.clone().startOf("week").toDate();
      const weekEndDate = now.clone().endOf("week").toDate();

      let meetingCond: any = { companyId };
      if (userData?.role === "ADMIN") {
        meetingCond.createdById = userData?.userUuid;
      }

      const summary: any = await Meeting.aggregate([
        { $match: meetingCond },
        {
          $facet: {
            instant: [
              { $match: { type: "INSTANT" } },
              {
                $group: {
                  _id: null,
                  count: { $sum: 1 },
                  records: { $push: "$$ROOT" },
                },
              },
            ],
            scheduled: [
              { $match: { type: "SCHEDULED" } },
              {
                $group: {
                  _id: null,
                  count: { $sum: 1 },
                  records: { $push: "$$ROOT" },
                },
              },
            ],
          },
        },
      ]);

      const formattedSummary = {
        instant: {
          count: summary[0]?.instant[0]?.count || 0,
          records: summary[0]?.instant[0]?.records || [],
        },
        scheduled: {
          count: summary[0]?.scheduled[0]?.count || 0,
          records: summary[0]?.scheduled[0]?.records || [],
        },
      };

      const weeklyMeetings = await Meeting.aggregate([
        {
          $match: {
            companyId,
            startUtc: { $gte: weekStartDate, $lte: weekEndDate },
          },
        },
        {
          $project: {
            startUtc: 1,
            type: 1,
            status: 1,
            timezone: 1,
          },
        },
      ]);

      const graphData: any[] = Array.from({ length: 7 }, (_, i) => ({
        instant: 0,
        scheduled: 0,
        day_index: i,
      }));

      for (const item of weeklyMeetings) {
        const tz = item.timezone || "UTC"; // fallback
        const localStart = CommonHelper.convertToLocal(item.startUtc, tz);

        const localDayIndex = moment.tz(localStart, tz).day(); // 0â€“6 (Sunâ€“Sat)

        if (item.type === "INSTANT") graphData[localDayIndex].instant++;
        if (item.type === "SCHEDULED") graphData[localDayIndex].scheduled++;
      }

      const dayLabels: string[] = [];
      for (let i = 0; i < 7; i++) {
        dayLabels.push(now.clone().startOf("week").add(i, "days").format("ddd, DD"));
      }

      return {
        success: true,
        message: "Meeting summary retrieved successfully.",
        data: {
          call_stats: {
            total_meetings: formattedSummary.instant.count + formattedSummary.scheduled.count,
            instant_meetings: formattedSummary.instant.count,
            scheduled_meetings: formattedSummary.scheduled.count,
          },
          graph_data: {
            labels: dayLabels,
            datasets: [
              {
                label: "Instant Meetings",
                data: graphData.map((d) => d.instant),
                backgroundColor: "#26C3F6",
              },
              {
                label: "Scheduled Meetings",
                data: graphData.map((d) => d.scheduled),
                backgroundColor: "#6952BF",
              },
            ],
          },
        },
      };
    } catch (error: any) {
      console.error("MeetingRepository ~ getMeetingSummary ~ error:", error);
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async dashboard(requestData: any, queryParams: any, userData: IUser): Promise<any> {
    try {
      const year = new Date().getFullYear();
      const startOfYear = new Date(`${year}-01-01T00:00:00Z`);
      const endOfYear = new Date(`${year + 1}-01-01T00:00:00Z`);

      const match = {
        startUtc: {
          $gte: startOfYear,
          $lt: endOfYear,
        },
        companyId: String(requestData.company_uuid),
      };
      const meetings = await Meeting.find(match).lean();

      const monthlyData = Array.from({ length: 12 }, (_, index) => ({
        label: new Date(0, index).toLocaleString("default", { month: "short" }),
        total: 0,
        instants: 0,
        scheduled: 0,
      }));

      meetings.forEach((meeting) => {
        const monthIndex = new Date(meeting.startUtc).getMonth();
        const type = meeting.type;

        monthlyData[monthIndex].total += 1;
        if (type === "INSTANT") {
          monthlyData[monthIndex].instants += 1;
        } else if (type === "SCHEDULED") {
          monthlyData[monthIndex].scheduled += 1;
        }
      });

      const result = {
        meetingGraph: {
          title: `Yearly Meeting Summary for ${year}`,
          data: monthlyData,
        },
      };

      return result;
    } catch (error: any) {
      console.error("MeetingRepository ~ dashboard ~ error:", error);
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async endOngoingMeeting(requestData: any, userData: IUser): Promise<boolean> {
    try {
      const meeting: any = await Meeting.findOne({
        meetingId: requestData?.meetingId,
      });

      if (!meeting) {
        throw new HttpException(400, `Meeting does not exist!`);
      }

      if (meeting?.createdById !== userData?.userUuid) {
        throw new HttpException(403, `You have no access to end this meeting`);
      }

      // if (meeting?.endUtc) {
      //   throw new HttpException(400, `Meeting has already ended`);
      // }

      meeting.endUtc = moment().format("YYYY-MM-DD HH:mm:ss");
      await meeting.save();

      return true;
    } catch (error: any) {
      console.error("MeetingRepository ~ endOngoingMeeting ~ error:", error);

      throw new HttpException(error?.status || 422, error?.message || "Unable to end meeting");
    }
  }

  public static async webhookEndOngoingMeeting(requestData: any, userData: IUser): Promise<boolean> {
    try {
      const meeting = await Meeting.findOne({
        meetingId: requestData?.meetingId,
      });

      // Check if owner has hit the request
      if (meeting) {
        // if (meeting?.endUtc) { throw new HttpException(400, `Meeting has already expired`) }
        if (meeting?.createdById !== userData?.userUuid) {
          throw new HttpException(400, `You have no access to end this meeting`);
        }
      } else {
        throw new HttpException(400, `Meeting does not exist!`);
      }

      await Meeting.updateOne(
        { meetingId: requestData?.meetingId },
        {
          $set: {
            endUtc: moment().format("YYYY-MM-DD HH:mm:ss"),
            status: "COMPLETED",
          },
        },
      );

      return true;
    } catch (error: any) {
      console.error("MeetingRepository ~ webhookEndOngoingMeeting ~ error:", error);
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async generatePrivateMeetingLink(requestData: any, userData: IUser): Promise<boolean> {
    try {
      let responseObj: any = {
        success: false,
        message: "",
      };
      const meeting = await Meeting.findOne({
        createdById: userData?.userUuid,
      });

      if (meeting) {
        ((responseObj.success = true), (responseObj.message = "Meeting link already generated"));
      }
      const timezone = CommonHelper.getTimezoneName(requestData?.timezone);
      const uuid = CommonHelper.generateMeetingUID();
      const startUtc = moment.utc().toDate();
      const endUtc = moment.utc(startUtc).add(1, "year").toDate();
      const meetingData = {
        createdById: userData.userUuid,
        companyId: userData.companyUuid,
        meetingId: uuid,
        type: "PERMANENT",
        timezone,
        startUtc,
        endUtc,
        privateLink: `${process.env.MAIN_API_URL}/meeting/${uuid}`,
        // endTime: moment(endLocal).format("YYYY-MM-DD HH:mm:ss"),
      };

      const newMeeting = new Meeting(meetingData);
      await newMeeting.save();
      responseObj.success = true;
      responseObj.message = "Link generate successfully";
      return responseObj;
    } catch (error: any) {
      console.error("MeetingRepository ~ generatePrivateMeetingLink ~ error:", error);
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async getPermanentMeeting(requestData: any, userData: IUser): Promise<any> {
    try {
      const responseObj: any = {
        success: false,
        message: "The private meeting link has not been generated yet",
      };
      const [getMeetingDetail]: any = await Meeting.aggregate([
        {
          $match: {
            companyId: userData?.companyUuid,
            createdById: userData?.userUuid,
            type: "PERMANENT",
          },
        },
        {
          $addFields: {
            videoLink: {
              $concat: [process.env.MAIN_API_URL, "/video-meet?meetCode=", { $toString: "$meetingId" }],
            },
          },
        },
        { $limit: 1 }, // ensure only one object is returned
      ]);

      if (!getMeetingDetail) {
        return responseObj;
      }

      return getMeetingDetail;
    } catch (error: any) {
      console.error("MeetingRepository ~ getPermanentMeeting ~ error:", error);
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async calendarMeetings(requestData: any, queryParams: any, userData: IUser): Promise<any> {
    try {
      const listType = requestData.listType;
      const page = requestData.page || 1;
      const limit = requestData.limit || 10;
      const sort = requestData?.sort
        ? requestData?.sort
        : {
            key: "createdAt",
            desc: true,
          };
      const filters = requestData?.filters || [];
      const filterDate = requestData?.filter_date || [];
      const sortBy = sort?.key ? (sort?.key == "created_at" ? "createdAt" : sort?.key) : "createdAt";
      const sortOrder = sort?.desc === undefined ? "DESC" : sort?.desc ? "DESC" : "ASC";
      const sortObj: any = {
        [sortBy]: sortOrder === "ASC" ? 1 : -1,
      };
      let queryConditions = {};
      let sortOptions = {};
      let todayDate = new Date();

      switch (listType) {
        case "upcoming":
          queryConditions = {
            status: {
              $in: ["PENDING", "START"],
            },
            type: "SCHEDULED",
            startUtc: {
              $gt: todayDate,
            },
            createdById: userData.userUuid,
          };
          break;

        case "past":
          queryConditions = {
            // type: "SCHEDULED",
            startUtc: {
              $lt: todayDate,
            },
            createdById: userData.userUuid,
          };
          break;

        case "invited":
          const meetingInvites = await MeetingInvite.find(
            {
              user_detail: {
                $elemMatch: { userId: userData?.userUuid },
              },
            },
            {
              meetingId: 1,
              _id: 0,
            },
          ).lean();

          const meetingIds = meetingInvites.map((item) => item.meetingId);

          queryConditions = {
            meetingId: { $in: meetingIds },
          };
          break;

        // default:
        //     throw new Error("Invalid listType. Allowed values: upcoming, past.");
      }

      for (let filter of filters) {
        if (filter.key === "hostName") {
          queryConditions["hostName"] = { $regex: filter.value, $options: "i" };
        } else {
          queryConditions[filter.key] = filter.value;
        }
      }

      const fromDate = new Date(`${filterDate?.from}T00:00:00.000Z`);
      const toDate = new Date(`${filterDate?.to}T23:59:59.999Z`);

      if (filterDate?.from && filterDate?.to) {
        queryConditions["startUtc"] = {
          $gte: fromDate,
          $lte: toDate,
        };
      }

      if (userData?.companyUuid) {
        queryConditions = {
          ...queryConditions,
          companyId: userData?.companyUuid,
        };
      }

      const meetings = await Meeting.aggregate([
        {
          $match: queryConditions,
        },
        { $sort: { createdAt: -1 } },
        { $skip: 0 },
        { $limit: 10 },
        {
          $lookup: {
            from: "meeting_invites",
            let: { meetId: "$meetingId" },
            pipeline: [
              {
                $match: {
                  $expr: {
                    $eq: ["$meetingId", "$$meetId"],
                  },
                },
              },
            ],

            as: "meeting_invites",
          },
        },
        {
          $unwind: {
            path: "$meeting_invites",
            preserveNullAndEmptyArrays: true,
          },
        },
        {
          $addFields: {
            members: "$meeting_invites.user_detail",
          },
        },
        {
          $project: {
            meeting_invites: 0,
          },
        },
      ]);
      //.select("uuid name startUtc endUtc startLocal endLocal status type") // Fetch only required fields

      const updatedMeetings = meetings.map((meeting) => ({
        ...meeting,
        type: meeting?.startUtc && new Date(meeting.startUtc) > new Date() ? "upcoming" : "past",
        startTimeLocal: CommonHelper.convertToLocal(meeting?.startUtc, meeting?.timezone),
        endTimeLocal: CommonHelper.convertToLocal(meeting?.endUtc, meeting?.timezone),
      }));
      if (meetings) {
        const totalItems = await Meeting.countDocuments(queryConditions);
        const totalPages = Math.ceil(totalItems / limit);

        const response = {
          limit,
          currentPage: page,
          totalItems,
          totalPages,
          rows: updatedMeetings,
        };

        return response;
      }
    } catch (error: any) {
      console.error("MeetingRepository ~ calendarMeetings ~ error:", error);
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async saveAccessToken(requestData: any, userData: IUser): Promise<any> {
    try {
      const { type, token } = requestData;
      const { userUuid, companyUuid, siteUuid } = userData;
      let calendarRequestObj: any = {
        userId: userUuid,
        companyId: companyUuid,
        siteUuid: siteUuid,
      };
      if (type == "google") {
        calendarRequestObj.googleAccessToken = token;
      } else if (type == "outlook") {
        calendarRequestObj.outlookAccessToken = token;
      }
      const saveAccessToken = await Calendar.findOneAndUpdate(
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
      return saveAccessToken;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async getCalendarAccess(userData: IUser): Promise<any> {
    try {
      const { userUuid, companyUuid, siteUuid } = userData;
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

  public static async recordMeeting(requestData: any, userData: IUser): Promise<any> {
    try {
      const { meetingId, recordingStartTime, recordingEndTime } = requestData;
      const updateData: any = {};
      const normalizedStartTime =
        typeof recordingStartTime === "string" ? recordingStartTime.trim() : recordingStartTime;
      const normalizedEndTime = typeof recordingEndTime === "string" ? recordingEndTime.trim() : recordingEndTime;

      if (normalizedStartTime !== undefined && normalizedStartTime !== null && normalizedStartTime !== "") {
        const parsedStartTime = new Date(normalizedStartTime);
        if (Number.isNaN(parsedStartTime.getTime())) {
          throw new HttpException(422, "recordingStartTime must be a valid datetime.");
        }
        updateData.recordingStartUtc = parsedStartTime;
      }

      if (normalizedEndTime !== undefined && normalizedEndTime !== null && normalizedEndTime !== "") {
        const parsedEndTime = new Date(normalizedEndTime);
        if (Number.isNaN(parsedEndTime.getTime())) {
          throw new HttpException(422, "recordingEndTime must be a valid datetime.");
        }
        updateData.recordingEndUtc = parsedEndTime;
      }

      if (!Object.keys(updateData).length) {
        throw new HttpException(422, "Either recordingStartTime or recordingEndTime is required.");
      }

      const updatedMeeting = await Meeting.findOneAndUpdate(
        {
          meetingId: meetingId,
        },
        {
          $set: updateData,
        },
        {
          returnDocument: "after",
          new: true,
          lean: true,
        },
      );

      if (!updatedMeeting) {
        throw new HttpException(404, "Meeting not found.");
      }

      return updatedMeeting;
    } catch (error: any) {
      if (error instanceof HttpException) {
        throw error;
      }
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async hashDecodeUserInfo(requestData: any): Promise<any> {
    try {
      const { hash } = requestData;
      const userInfo: any = await MeetingInvite.findOne({
        user_detail: {
          $elemMatch: { hash: hash },
        },
      }).select("user_detail");

      let specificUser: any = {};
      if (userInfo && userInfo.user_detail) {
        for (let user of userInfo.user_detail) {
          if (user?.hash && user?.hash === hash.toString()) {
            specificUser = user;
          }
        }
      }
      return specificUser;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async getMeetingAccess(userData: IUser): Promise<any> {
    try {
      const { userUuid, companyUuid, siteUuid } = userData;
      const getCalendarAccess = await Calendar.findOne({
        userId: userUuid,
        companyId: companyUuid,
      }).select("-_id googleAccessToken outlookAccessToken googleCalendarId outlookCalendarId");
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

  public static async sendMeetingReminder(userData: IUser): Promise<any> {
    try {
      const now = new Date();
      const fiveMinutesLater = new Date(now.getTime() + 5 * 60 * 1000);

      const meetings = await Meeting.find({
        startUtc: { $gte: now, $lte: fiveMinutesLater },
        status: { $ne: "Cancelled" },
        reminderStatus: false,
      }).lean();

      if (!meetings.length) {
        console.log("No upcoming meetings in next 5 minutes.");
        return [];
      }

      const meetingIds = meetings.map((m) => m.meetingId);

      const meetingMap: Record<
        string,
        {
          name: string;
          meetingId: string;
          companyId: string;
          startUtc: Date;
          creatorId: string;
          invitees: string[];
        }
      > = {};

      for (const meeting of meetings) {
        meetingMap[meeting.meetingId] = {
          name: meeting.name,
          meetingId: meeting.meetingId,
          companyId: meeting.companyId,
          startUtc: meeting.startUtc,
          creatorId: meeting.createdById,
          invitees: [],
        };
      }

      const invites = await MeetingInvite.find(
        { meetingId: { $in: meetingIds } },
        { meetingId: 1, user_detail: 1 },
      ).lean();

      invites.forEach((invite) => {
        const emails = (invite.user_detail || []).map((user) => user.email).filter(Boolean);

        if (meetingMap[invite.meetingId]) {
          meetingMap[invite.meetingId].invitees = emails;
        }
      });

      await Meeting.updateMany({ meetingId: { $in: meetingIds } }, { $set: { reminderStatus: true } });

      const reminders = Object.values(meetingMap);

      return reminders;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async meetingFeedbackSave(requestData: any, userData: IUser): Promise<boolean> {
    try {
      const meeting = await Meeting.findOne({
        meetingId: requestData?.meetingId,
      });

      // Check if owner has hit the request
      if (!meeting) {
        throw new HttpException(400, `Meeting does not exist!`);
      }

      const payload: any = {
        name: requestData?.name.trim(),
        email: requestData?.email.toLowerCase().trim(),
        rating: Number(requestData?.rating),
        created_at: new Date(),
      };

      if (requestData?.feedback?.trim()) {
        payload.feedback = requestData.feedback.trim();
      }

      await Meeting.updateOne({ meetingId: requestData?.meetingId }, { $push: { feedback: { $each: [payload] } } });
      return true;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async meetingSharedVideo(requestData: any, userData: IUser): Promise<boolean> {
    try {
      const meeting = await Meeting.findOne({
        meetingId: requestData?.meetingId,
      });

      // Check if owner has hit the request
      if (!meeting) {
        throw new HttpException(422, `This Meeting ID does not exist`);
      }

      await VideoRecording.updateOne(
        { meetingId: requestData?.meetingId },
        {
          $set: {
            videoSharedBy: requestData?.senderUserDetail,
            sharedVideoReceiverIds: requestData?.recevierId,
          },
        },
      );

      // const records = requestData?.recevierId.map(id => ({
      //     meetingId: requestData?.meetingId,
      //     recevierId: id,
      //     senderId: userData?.userUuid,
      //     senderUserDetail: requestData?.senderUserDetail,
      //     videoRecordingId: requestData?.videoRecordingId,
      //     }));

      //     await SharedMeetingVideo.insertMany(records);
      return true;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async meetingSharedVideoList(requestData: any, userData: IUser): Promise<any> {
    try {
      const page = requestData.page || 1;
      const limit = requestData.limit || 25;
      const sort = requestData?.sort
        ? requestData?.sort
        : {
            key: "createdAt",
            desc: true,
          };
      const sortBy = sort?.key ? (sort?.key == "created_at" ? "createdAt" : sort?.key) : "createdAt";
      const sortOrder = sort?.desc === undefined ? "DESC" : sort?.desc ? "DESC" : "ASC";
      const sortObj: any = {
        [sortBy]: sortOrder === "ASC" ? 1 : -1,
      };
      let queryConditions = {};

      queryConditions = {
        recevierId: userData.userUuid,
      };

      const meetings = await SharedMeetingVideo.aggregate([
        {
          $match: queryConditions,
        },
        {
          $sort: sortObj,
        },
        {
          $skip: (page - 1) * limit,
        },
        {
          $limit: limit,
        },
        {
          $lookup: {
            from: "SharedMeetingVideo",
            localField: "meetingId",
            foreignField: "meetingId",
            as: "videoList",
          },
        },
      ]);

      const totalItems = await SharedMeetingVideo.countDocuments(queryConditions);
      const totalPages = Math.ceil(totalItems / limit);

      const response = {
        limit,
        currentPage: page,
        totalItems,
        totalPages,
        rows: meetings,
      };

      return response;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async fiveMinutesBeforeMeetingValidation(meetingId: string) {
    const now = new Date();
    const fiveMinutesFromNow = moment(now).add(5, "minutes").toDate();

    const checkMeetingEditRestriction = await Meeting.findOne({
      meetingId: meetingId,
      MeetingType: "SCHEDULED",
      startUtc: { $gt: now, $lte: fiveMinutesFromNow },
    });

    if (checkMeetingEditRestriction) {
      throw new HttpException(
        409,
        `This meeting cannot be compromised as it is scheduled to begin within the next 5 minutes.`,
      );
    }
    return true;
  }

  public static async videoCompanyList(requestData: any, userData: any): Promise<object> {
    try {
      const companyCounts = await Meeting.aggregate([
        {
          $group: {
            _id: "$companyId",
            total_records: { $sum: 1 },
          },
        },
        {
          $project: {
            _id: 0,
            company_uuid: "$_id",
            total_records: 1,
          },
        },
      ]);

      return companyCounts;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  public static async leaveMeeting(requestData: any) {
    try {
      const { type, sessionId, meetingId } = requestData;
      const meeting = await this.getMeetingByMeetingId(meetingId);
      if (!meeting) {
        throw new HttpException(404, "Meeting does not exist.");
      }
      // HOST LEAVE
      if (type === "host") {
        if (meeting.sessionId !== sessionId) {
          throw new HttpException(403, "Invalid host session");
        }
        const updatedMeeting = await Meeting.findOneAndUpdate(
          { meetingId, sessionId },
          { $set: { isHostJoined: false } },
          { new: true },
        );
        if (!updatedMeeting) {
          throw new HttpException(500, "Failed to update host status");
        }
      }
      // USER / GUEST LEAVE
      else if (type === "user" || type === "guest") {
        const result = await MeetingInvite.updateOne(
          {
            meetingId,
            "user_detail.sessionId": sessionId,
          },
          {
            $set: {
              "user_detail.$.joinStatus": "NO",
            },
          },
        );

        if (result.matchedCount === 0) {
          throw new HttpException(404, "Participant not found in meeting");
        }

        if (result.modifiedCount === 0) {
          throw new HttpException(500, "Failed to update participant status");
        }
      } else {
        throw new HttpException(400, "Invalid type. Must be host, user or guest.");
      }

      return {
        status: 200,
        message: "User left the meeting successfully",
      };
    } catch (error: any) {
      if (error instanceof HttpException) {
        throw error;
      }
      throw new HttpException(500, error?.message || "Internal server error");
    }
  }

  public static async OngoingMeetingUpdateLegacy(requestData: any) {
    try {
      const { userId, meetingId, sessionId, action } = requestData;

      const meeting = await this.getMeetingByMeetingId(meetingId);
      if (!meeting) {
        throw new HttpException(404, "Meeting does not exist.");
      }

      const result = await MeetingInvite.findOneAndUpdate(
        { meetingId, "user_detail.userId": userId },
        {
          $set: {
            "user_detail.$.joinStatus": action == "join" ? "YES" : "NO",
            "user_detail.$.sessionId": action == "join" ? sessionId : null,
          },
        },
        { new: true },
      );

      if (action != "join") {
        await Meeting.findOneAndUpdate({ meetingId }, { sessionId: null });
      }

      if (result) {
        NatsController.publishEvent("socket.emitSocketId", {
          socketId: userId,
          emitter: "meeting-update",
          payload: {},
        });
      }
    } catch (error: any) {
      if (error instanceof HttpException) {
        throw error;
      }
      throw new HttpException(500, error?.message || "Internal server error");
    }
  }

  public static async OngoingMeetingUpdate(requestData: any) {
    try {
      const {
        userId,
        meetingId,
        sessionId,
        action,
        name = "",
        email = "",
        extension = "",
        type = "USER",
        source = "INTERNAL",
      } = requestData;

      const meeting = await this.getMeetingByMeetingId(meetingId);
      if (!meeting) {
        throw new HttpException(404, "Meeting does not exist.");
      }

      let result: any = null;

      if (action === "join") {
        const existingUser = await MeetingInvite.findOne({
          meetingId,
          "user_detail.userId": userId,
        }).lean();

        if (existingUser) {
          result = await MeetingInvite.findOneAndUpdate(
            { meetingId, "user_detail.userId": userId },
            {
              $set: {
                "user_detail.$.extension": extension,
                "user_detail.$.joinStatus": "YES",
                "user_detail.$.sessionId": sessionId ?? null,
                "user_detail.$.meetJoined": true,
              },
            },
            { new: true },
          );
        } else {
          result = await MeetingInvite.findOneAndUpdate(
            { meetingId },
            {
              $setOnInsert: {
                meetingId,
                companyId: meeting?.companyId ?? null,
                siteId: meeting?.siteId ?? null,
              },
              $push: {
                user_detail: {
                  userId,
                  name,
                  email,
                  extension,
                  type,
                  source,
                  joinStatus: "YES",
                  meetJoined: true,
                  sessionId: sessionId ?? null,
                },
              },
            },
            { new: true, upsert: true },
          );
        }

        if (meeting?.createdById === userId) {
          await Meeting.updateOne({ meetingId, createdById: userId }, { $set: { isHostJoined: true } });
        }
      } else if (action === "leave") {
        result = await MeetingInvite.findOneAndUpdate(
          { meetingId, "user_detail.userId": userId },
          {
            $set: {
              "user_detail.$.joinStatus": "NO",
              "user_detail.$.sessionId": null,
            },
          },
          { new: true },
        );

        if (meeting?.createdById === userId) {
          await Meeting.updateOne({ meetingId, createdById: userId }, { $set: { isHostJoined: false } });
        }
        // await Meeting.findOneAndUpdate({ meetingId }, { sessionId: null });
      } else if (action === "start") {
        await Meeting.findOneAndUpdate({ meetingId }, { status: MeetingStatus.START });

        result = await MeetingInvite.findOne({ meetingId });
      } else if (action === "end") {
        await Meeting.findOneAndUpdate(
          { meetingId },
          {
            $set: {
              status: MeetingStatus.COMPLETED,
              endUtc: moment().format("YYYY-MM-DD HH:mm:ss"),
            },
          },
        );

        result = await MeetingInvite.findOne({ meetingId });
      }

      if (result) {
        const socketId = result?.user_detail?.map((user: any) => user.userId) || [];

        NatsController.publishEvent("socket.emitSocketId", {
          socketId: socketId,
          emitter: "meeting-update",
          payload: {},
        });
      }

      return;
    } catch (error: any) {
      console.error("MeetingRepository ~ OngoingMeetingUpdate ~ error:", error);
      return;
    }
  }

  public static async meetingStatsDashboard(requestData: any, userData: any): Promise<any> {
    try {
      const { company_uuid, start, end } = requestData;

      /* ================= DATE HANDLING ================= */

      const currentYear = new Date().getFullYear();

      const startDate = start ? new Date(start) : new Date(`${currentYear}-01-01`);

      const endDate = end ? new Date(end) : new Date(`${currentYear + 1}-01-01`);

      const dateFilter = { $gte: startDate, $lt: endDate };

      /* ================= BASE MATCH ================= */

      let objectId: any = null;

      if (company_uuid) {
        objectId = new mongoose.Types.ObjectId(company_uuid);
      }
      const meetingsMatch: any = {
        createdAt: dateFilter,
      };

      if (objectId) {
        meetingsMatch.$or = [{ companyId: objectId }, { companyId: String(objectId) }];
      }

      const meetingsPipeline: PipelineStage[] = [
        { $match: meetingsMatch },
        {
          $group: {
            _id: { month: { $month: "$createdAt" } },

            total: { $sum: 1 },

            instant: { $sum: { $cond: [{ $eq: ["$type", "INSTANT"] }, 1, 0] } },
            scheduled: {
              $sum: { $cond: [{ $eq: ["$type", "SCHEDULED"] }, 1, 0] },
            },
            open: { $sum: { $cond: [{ $eq: ["$type", "OPEN"] }, 1, 0] } },
            private: { $sum: { $cond: [{ $eq: ["$type", "PRIVATE"] }, 1, 0] } },
            permanent: {
              $sum: { $cond: [{ $eq: ["$type", "PERMANENT"] }, 1, 0] },
            },
          },
        },
      ];

      const result = await Meeting.aggregate(meetingsPipeline);

      return result;
    } catch (error: any) {
      throw new HttpException(422, error.message);
    }
  }

  public static async getStats(requestData: any, userData: any): Promise<any> {
    try {
      const now = new Date();
      const companyId = userData?.companyUuid || userData?.companyId;
      const timezone = CommonHelper.getTimezoneName(requestData?.timezone || userData?.timezone);
      const filterDate = requestData?.filter_date || requestData?.filterDate;
      const utcDateRange = CommonHelper.getUtcDateRangeFromLocalDates(filterDate, timezone);
      const matchConditions: any = {
        companyId,
        $or: [{ createdById: userData?.userUuid }, { "meeting_invites.user_detail.userId": userData?.userUuid }],
      };

      if (utcDateRange) {
        matchConditions.startUtc = {
          $gte: utcDateRange.fromDate,
          $lte: utcDateRange.toDate,
        };
      }

      const pipeline = [
        {
          $lookup: {
            from: "meeting_invites",
            let: { meetingId: "$meetingId" },
            pipeline: [
              {
                $match: {
                  $expr: { $eq: ["$meetingId", "$$meetingId"] },
                },
              },
            ],
            as: "meeting_invites",
          },
        },

        {
          $match: matchConditions,
        },

        // inject runtime date into pipeline
        {
          $addFields: {
            now: new Date(),
          },
        },

        {
          $group: {
            _id: null,

            upcomingMeetings: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $gt: ["$startUtc", "$now"] },
                      { $in: ["$status", ["PENDING", "START"]] },
                      { $eq: ["$type", "SCHEDULED"] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },

            pastMeetings: {
              $sum: {
                $cond: [{ $lt: ["$endUtc", "$now"] }, 1, 0],
              },
            },

            onGoingMeetings: {
              $sum: {
                $cond: [
                  {
                    $and: [{ $lte: ["$startUtc", "$now"] }, { $gt: ["$endUtc", "$now"] }],
                  },
                  1,
                  0,
                ],
              },
            },

            totalMeetings: { $sum: 1 },
          },
        },
      ];

      const recordingMeeting = await VideoRecording.countDocuments({
        companyId,
        $or: [{ createdById: userData?.userUuid }, { sharedVideoReceiverIds: { $in: [userData?.userUuid] } }],
      });

      const response = await Meeting.aggregate(pipeline);

      return {
        upcomingMeetings: 0,
        pastMeetings: 0,
        onGoingMeetings: 0,
        totalMeetings: 0,
        ...response[0],
        recordingMeeting,
      };
    } catch (error) {
      throw new HttpException(error?.status || error?.statusCode || 422, `${error?.message}`);
    }
  }

  public static async globalSearchMeeting(requestData: any, userData: any): Promise<any[]> {
    try {
      const companyId = userData?.companyUuid || userData?.companyId;
      const userId = userData?.userUuid || userData?.userId;
      const searchText = requestData?.searchText?.trim();
      const limit = Number(requestData?.limit) || 2;

      if (!companyId || !userId) {
        throw new HttpException(401, `Missing required headers`);
      }

      if (!searchText) {
        throw new HttpException(422, `searchText is required`);
      }

      const invitedMeetingIds = await MeetingInvite.find(
        {
          companyId,
          user_detail: { $elemMatch: { userId } },
        },
        { meetingId: 1, _id: 0 },
      ).lean();

      const invitedIds = invitedMeetingIds.map((invite) => invite.meetingId);
      const escapedSearchText = MeetingRepository.escapeRegex(searchText);

      return await Meeting.aggregate([
        {
          $match: {
            companyId,
            name: { $regex: escapedSearchText, $options: "i" },
            $or: [{ createdById: userId }, { meetingId: { $in: invitedIds } }],
          },
        },
        {
          $project: {
            _id: { $toString: "$_id" },
            meetingId: 1,
            name: 1,
          },
        },
        {
          $sort: {
            updatedAt: -1,
          },
        },
        {
          $limit: limit,
        },
      ]);
    } catch (error) {
      throw new HttpException(error?.status || error?.statusCode || 422, `${error?.message}`);
    }
  }

  public static async meetingStatsAdmin(requestData: any, userData: any): Promise<any> {
    try {
      const page = Number(requestData?.page) || 1;
      const limit = Number(requestData?.limit) || 10;
      const skip = (page - 1) * limit;

      const graphType = String(requestData?.graphType || "MONTHLY")
        .toUpperCase()
        .trim();

      const sort = requestData?.sort || {
        key: "createdAt",
        desc: true,
      };

      const filters = requestData?.filters || [];
      const companyId = requestData?.company_uuid;

      const timezone = CommonHelper.getTimezoneName(requestData?.timezone);

      const sortBy = sort?.key ? (sort?.key === "created_at" ? "createdAt" : sort?.key) : "createdAt";

      const sortOrder = sort?.desc === undefined ? "DESC" : sort?.desc ? "DESC" : "ASC";

      const sortObj: any = {
        [sortBy]: sortOrder === "ASC" ? 1 : -1,
      };

      const queryConditions: any = {};

      if (companyId) {
        queryConditions.companyId = companyId;
      }

      for (const filter of filters) {
        if (!filter?.key) continue;

        if (filter.key === "hostName") {
          queryConditions.hostName = {
            $regex: filter.value,
            $options: "i",
          };
        } else if (filter.key === "date") {
          if (filter?.value?.from && filter?.value?.to) {
            const utcDateRange = CommonHelper.getUtcDateRangeFromLocalDates(filter.value, timezone);

            if (utcDateRange) {
              const existingStartUtc = queryConditions.startUtc || {};

              queryConditions.startUtc = {
                ...existingStartUtc,
                $gte:
                  existingStartUtc.$gte && existingStartUtc.$gte > utcDateRange.fromDate
                    ? existingStartUtc.$gte
                    : utcDateRange.fromDate,
                $lte:
                  existingStartUtc.$lte && existingStartUtc.$lte < utcDateRange.toDate
                    ? existingStartUtc.$lte
                    : utcDateRange.toDate,
              };
            }
          }
        } else if (filter.value !== undefined && filter.value !== null && filter.value !== "") {
          queryConditions[filter.key] = filter.value;
        }
      }

      const now = new Date();

      const isDailyGraph = graphType === "DAILY";

      const graphDateExpression = isDailyGraph
        ? {
            $dateToString: {
              format: "%Y-%m-%d",
              date: "$startUtc",
              timezone,
            },
          }
        : {
            $dateToString: {
              format: "%b %Y",
              date: "$startUtc",
              timezone,
            },
          };

      const graphSortExpression = isDailyGraph
        ? {
            $dateToString: {
              format: "%Y-%m-%d",
              date: "$startUtc",
              timezone,
            },
          }
        : {
            $dateToString: {
              format: "%Y-%m",
              date: "$startUtc",
              timezone,
            },
          };

      const meetingsAgg = await Meeting.aggregate([
        {
          $match: queryConditions,
        },

        {
          $lookup: {
            from: "meeting_invites",
            let: {
              meetId: "$meetingId",
            },
            pipeline: [
              {
                $match: {
                  $expr: {
                    $eq: ["$meetingId", "$$meetId"],
                  },
                },
              },
              {
                $project: {
                  _id: 0,
                  user_detail: 1,
                },
              },
            ],
            as: "meeting_invites",
          },
        },
        {
          $addFields: {
            members: {
              $ifNull: [
                {
                  $arrayElemAt: ["$meeting_invites.user_detail", 0],
                },
                [],
              ],
            },
          },
        },

        {
          $addFields: {
            membersCount: {
              $size: {
                $ifNull: ["$members", []],
              },
            },

            durationValue: {
              $ifNull: ["$duration", 0],
            },

            isActiveNow: {
              $cond: [
                {
                  $and: [{ $lte: ["$startUtc", now] }, { $gt: ["$endUtc", now] }],
                },
                1,
                0,
              ],
            },

            isRecorded: {
              $cond: [
                {
                  $or: [{ $ne: ["$recordingFileName", null] }],
                },
                1,
                0,
              ],
            },
            company_uuid_obj: {
              $cond: {
                if: { $eq: [{ $type: "$companyId" }, "objectId"] },
                then: "$companyId",
                else: {
                  $cond: {
                    if: {
                      $regexMatch: {
                        input: { $toString: "$companyId" },
                        regex: /^[0-9a-fA-F]{24}$/,
                      },
                    },
                    then: { $toObjectId: "$companyId" },
                    else: null,
                  },
                },
              },
            },

            graphLabel: graphDateExpression,
            graphSortKey: graphSortExpression,
          },
        },

        {
          $lookup: {
            from: "companies",
            localField: "company_uuid_obj",
            foreignField: "_id",
            as: "company_detail",
          },
        },
        {
          $unwind: {
            path: "$company_detail",
            preserveNullAndEmptyArrays: true,
          },
        },

        {
          $facet: {
            cards: [
              {
                $group: {
                  _id: null,

                  totalMeetings: {
                    $sum: 1,
                  },

                  activeNow: {
                    $sum: "$isActiveNow",
                  },

                  totalParticipants: {
                    $sum: "$membersCount",
                  },

                  totalDuration: {
                    $sum: "$durationValue",
                  },

                  avgDuration: {
                    $avg: "$durationValue",
                  },

                  recordedMeetings: {
                    $sum: "$isRecorded",
                  },
                },
              },
              {
                $project: {
                  _id: 0,
                  totalMeetings: 1,
                  activeNow: 1,
                  totalParticipants: 1,
                  totalDuration: 1,
                  avgDuration: {
                    $round: ["$avgDuration", 0],
                  },
                  recordingRate: {
                    $cond: [
                      { $gt: ["$totalMeetings", 0] },
                      {
                        $round: [
                          {
                            $multiply: [
                              {
                                $divide: ["$recordedMeetings", "$totalMeetings"],
                              },
                              100,
                            ],
                          },
                          0,
                        ],
                      },
                      0,
                    ],
                  },
                },
              },
            ],

            chart: [
              {
                $group: {
                  _id: {
                    label: "$graphLabel",
                    sortKey: "$graphSortKey",
                  },

                  meetings: {
                    $sum: 1,
                  },

                  participants: {
                    $sum: "$membersCount",
                  },

                  totalDuration: {
                    $sum: "$durationValue",
                  },

                  avgDuration: {
                    $avg: "$durationValue",
                  },
                },
              },
              {
                $sort: {
                  "_id.sortKey": 1,
                },
              },
              {
                $project: {
                  _id: 0,
                  label: "$_id.label",
                  meetings: 1,
                  participants: 1,
                  totalDuration: 1,
                  avgDuration: {
                    $round: ["$avgDuration", 0],
                  },
                },
              },
            ],

            rowsCount: [
              {
                $group: {
                  _id: "$companyId",
                },
              },
              {
                $count: "total",
              },
            ],

            rows: [
              {
                $group: {
                  _id: "$companyId",

                  tenant: {
                    $first: {
                      $ifNull: ["$company_detail.name", "Unknown"],
                    },
                  },

                  meetings: {
                    $sum: 1,
                  },

                  participants: {
                    $sum: "$membersCount",
                  },

                  totalDuration: {
                    $sum: "$durationValue",
                  },

                  avgDuration: {
                    $avg: "$durationValue",
                  },
                  recordedMeetings: {
                    $sum: "$isRecorded",
                  },
                },
              },
              {
                $project: {
                  _id: 0,
                  companyId: "$_id",
                  tenant: 1,
                  meetings: 1,
                  participants: 1,

                  totalHours: {
                    $round: [
                      {
                        $divide: ["$totalDuration", 60],
                      },
                      0,
                    ],
                  },

                  avgDuration: {
                    $round: ["$avgDuration", 0],
                  },

                  recordingRate: {
                    $cond: [
                      { $gt: ["$meetings", 0] },
                      {
                        $round: [
                          {
                            $multiply: [
                              {
                                $divide: ["$recordedMeetings", "$meetings"],
                              },
                              100,
                            ],
                          },
                          0,
                        ],
                      },
                      0,
                    ],
                  },
                },
              },
              {
                $sort: {
                  meetings: -1,
                },
              },
              {
                $skip: skip,
              },
              {
                $limit: limit,
              },
            ],
          },
        },
      ]);

      const result = meetingsAgg?.[0] || {};

      const cards = result?.cards?.[0] || {
        totalMeetings: 0,
        activeNow: 0,
        totalParticipants: 0,
        totalDuration: 0,
        avgDuration: 0,
        recordingRate: 0,
      };

      const totalItems = result?.rowsCount?.[0]?.total || 0;
      const totalPages = Math.ceil(totalItems / limit);

      return {
        cards: {
          totalMeetings: cards.totalMeetings,
          activeNow: cards.activeNow,
          totalParticipants: cards.totalParticipants,
          avgDuration: `${cards.avgDuration}m`,
          recordingRate: `${cards.recordingRate}%`,
        },

        chart: {
          graphType,
          rows: result?.chart || [],
        },

        rows: {
          limit,
          currentPage: page,
          totalItems,
          totalPages,
          data: (result?.rows || []).map((row: any) => ({
            companyId: row.companyId,
            tenant: row.tenant,
            meetings: row.meetings,
            participants: row.participants,
            totalHours: `${row.totalHours}h`,
            avgDuration: `${row.avgDuration}m`,
            recordingRate: `${row.recordingRate}%`,
          })),
        },
      };
    } catch (error: any) {
      throw new HttpException(422, error.message);
    }
  }
}
