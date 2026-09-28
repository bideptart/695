
import DatabaseManager from "@/config/DatabaseManager";
import { HttpException } from "@/exceptions/HttpException";
import { INoteDispositionSaveRequest, INoteListRequest } from "@/interfaces/ICallNotesRequest";
import { ICampaignNumber } from "@/models/interfaces/ICampaignNumber";
import { IUser } from "@/RequestWithUser";
import mongoose, { Types } from "mongoose";
import { BaseTenantRepository } from "./BaseTenantRepository";
import { NatsController } from "@/nats/NatsController";

export class CallNotesWithDispositionRepository extends BaseTenantRepository {

    public static async callNoteList(requestData: INoteListRequest, userData: IUser): Promise<any> {
        try {
            const tenantDB = await this.getTenantDBFromUser(userData);
            const CallNotesWithDispositionModel = tenantDB.models.call_notes_with_disposition;

            const page = requestData.page ?? 1;
            const limit = requestData.limit ?? 10;
            const skip = (page - 1) * limit;

            const sort = requestData.sort ?? { key: "created_at", desc: true };
            const sortKey = sort.key || "created_at";
            const sortOrder = sort.desc ? -1 : 1;

            const phone = requestData?.phone ?? "all";
            const search = requestData?.search ?? null;

            const match: any = {
                "notes.0": { $exists: true }
            };


            match.contactPhone = phone

            if (search) {
                match.name = {
                    $regex: search,
                    $options: "i",
                };
            }

            const totalItems = await CallNotesWithDispositionModel.countDocuments(match);

            const rows = await CallNotesWithDispositionModel.find(
                match
            )
                .sort({ [sortKey]: sortOrder })
                .skip(skip)
                .limit(limit)
                .lean();

            const totalPages = Math.ceil(totalItems / limit);

            return {
                limit,
                currentPage: page,
                totalItems,
                totalPages,
                rows,
            };
        } catch (error: any) {
            throw new HttpException(422, error.message);
        }
    }

    public static async callNoteDispositionSave(requestData: INoteDispositionSaveRequest, userData: IUser): Promise<any> {
        const tenantDB = await this.getTenantDBFromUser(userData);
        const mainDB = await DatabaseManager.getInstance().getMainDB();
        const CallNotesWithDispositionModel = tenantDB.models.call_notes_with_disposition;
        const UserSessionModel = mainDB.models.user_session;
        const LiveCallModel = mainDB.models.LiveCall;

        try {
            const trimmedContactName = typeof requestData?.contactName === "string" ? requestData.contactName.trim() : null;
            const hasUsableContactName = Boolean(trimmedContactName && !/^\+?[\d\s().-]+$/.test(trimmedContactName));
            const safeContactName = hasUsableContactName ? trimmedContactName : null;
            const trimmedContactEmail = requestData?.contactEmail?.trim() || null;
            const trimmedNoteText = requestData?.note?.note?.trim();
            const hasValidNote = Boolean(trimmedNoteText);

            if (requestData?.contactId && requestData?.contactId !== '') {

                if (!Types.ObjectId.isValid(requestData?.contactId) && requestData?.contactId) {
                    throw new HttpException(422, `The provided Contact ID is invalid.`);
                }
            }

            if (requestData?.campaignNumberId && requestData?.campaignNumberId !== '') {

                if (!Types.ObjectId.isValid(requestData?.campaignNumberId) && requestData?.campaignNumberId) {
                    throw new HttpException(422, `The provided Campaign number Id is invalid.`);
                }
            }

            const filter: any = {
                contactPhone: requestData.contactPhone
            };
            if (requestData.sipCallId) { filter.sipCallId = requestData.sipCallId }

            let notesDispositionUpdate: any = {
                company_uuid: userData.company_uuid,
                disposition: requestData.disposition,
                source: requestData.source,
                contactId: requestData?.contactId || null,
                queueUuid: requestData?.queueUuid || null,
                campaignNumberId: requestData?.campaignNumberId || null,
                callbackScheduledDate: requestData?.callbackScheduledDate || null,
                client_uuid: requestData?.client_uuid || null,
                wrap_up_start_time: requestData?.wrap_up_start || null,
                wrap_up_end_time: requestData?.wrap_up_end || null,
                contactName: safeContactName,
                contactPhone: requestData?.contactPhone || null,
                contactEmail: trimmedContactEmail,
            }
            if (requestData?.serviceDetail?.uuid) notesDispositionUpdate.serviceDetail = requestData?.serviceDetail

            const update: any = {
                $set: notesDispositionUpdate
            };

            if (hasValidNote) {
                update.$push = {
                    notes: {
                        $each: [{
                            ...requestData.note,
                            note: trimmedNoteText
                        }]
                    }
                };
            }
            if (["PREVIEW", "PROGRESSIVE", "PREDICTIVE", "QUEUE"].includes(requestData?.serviceDetail?.type)) {
                await LiveCallModel.updateOne(
                    {
                        $or: [
                            { call_uuid: requestData.sipCallId },
                            { b_leg_uuid: requestData.sipCallId }
                        ]
                    },
                    { $set: { wrap_time_sec: (requestData?.wrap_up_end) ? requestData?.wrap_up_end : requestData?.wrap_time_sec || 0 } },
                    { runValidators: true }
                );

            }

            const options = {
                upsert: true,
                returnDocument: "after" as const,
                setDefaultsOnInsert: true
            };

            await CallNotesWithDispositionModel.findOneAndUpdate(filter, update, options);

            if (requestData?.campaignNumberId && requestData?.campaignNumberId !== '') {
                const tenantDB = await this.getTenantDBFromUser(userData);
                const CampaignNumberModel = tenantDB.models.campaign_number;

                const filter = {
                    _id: new mongoose.Types.ObjectId(requestData?.campaignNumberId)
                };

                let campaignSavePayload: Partial<ICampaignNumber> = {
                    company_uuid: String(userData.company_uuid),
                    //_id: new mongoose.Types.ObjectId(requestData?.campaignNumberId) || null,
                    contactEmail: String(trimmedContactEmail),
                };

                // Do not overwrite the campaign contact name with a phone number
                // or with the string "null" when the request has no usable name.
                if (safeContactName) {
                    campaignSavePayload.contactName = safeContactName;
                }

                if (requestData?.callbackScheduledDate) {
                    campaignSavePayload.startExecutionDate = requestData?.callbackScheduledDate;
                    campaignSavePayload.requestStatus = "CALLBACK_SCHEDULED";
                }

                if (requestData?.disposition) {
                    campaignSavePayload.disposition = requestData?.disposition || null;
                }
                const update: any = {
                    $set: campaignSavePayload
                };

                if (hasValidNote) {
                    update.$push = {
                        notes: {
                            $each: [{
                                ...requestData.note,
                                note: trimmedNoteText
                            }]
                        }
                    };
                }

                const options = {
                    upsert: true,
                    returnDocument: "after" as const,
                    setDefaultsOnInsert: true
                };

                await CampaignNumberModel.findOneAndUpdate(filter, update, options);
            }

            NatsController.publishEvent(
                "callcenter.events",
                {
                    type: "agent-wrapup-ended",
                    source: "ui",
                    call_uuid: requestData?.sipCallId || "",
                    sip_call_id: requestData?.sipCallId || "",
                    agent_name: `${userData.extension}@${userData.domain}`,
                    agent_extension: userData.extension,
                    domain: userData.domain,
                    queue: requestData?.queueUuid || "",
                    wrapUpEndDate: requestData?.wrap_up_end,
                },
            );


            return { messages: "Note saved successfully." }
        } catch (error: any) {
            console.error(error);
            throw new HttpException(422, error.message);
        }

    }

}
