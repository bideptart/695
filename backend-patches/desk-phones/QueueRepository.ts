import DatabaseManager from "@/config/DatabaseManager";
import { HttpException } from "@/exceptions/HttpException";
import CommonHelper from "@/helpers/CommonHelper";
import { ICallQueueList, ICreateQueue, IPaginatedQueueList, IQueueAgentStatus, IQueueList, IQueueUuId, IRoleBasedQueue } from "@/interfaces/IQueueRequest";
import { NatsController } from "@/nats/NatsController";
import { IMemberState } from "@/interfaces/IQueueRequest";
import { MEMBERSHIP_ACTIONS, agentName, agentStatusForMember, agentUpdateFor, applyToMembers, carryMarkers, tierUpdateFor } from "@/services/queueMembership";
import { IUser } from "@/RequestWithUser";
import mongoose, { PipelineStage, Types } from "mongoose";

export class QueueRepository {
    private static async getMainQueueModels(): Promise<{
        QueueModel: any;
        QueueTemplateModel: any;
        QueueAgentModel: any;
        QueueMemberModel: any;
        QueueTierModel: any;
    }> {
        const mainDB = await DatabaseManager.getInstance().getMainDB();
        return {
            QueueModel: mainDB.models.queues,
            QueueTemplateModel: mainDB.models.queue_templates,
            QueueAgentModel: mainDB.models.Agent,
            QueueMemberModel: mainDB.models.Member,
            QueueTierModel: mainDB.models.Tier,
        };
    }

    public static async templateUpsert(requestData: ICreateQueue, userData: IUser): Promise<object> {
        try {
            const { QueueTemplateModel } = await this.getMainQueueModels();
            if (!requestData) throw new HttpException(422, `No data received.`);
            const { name, extension, manager, members, description, settings, agentDisposition, script } = requestData;
            const companyId = userData?.company_uuid;
            const domain = userData?.domain;

            if (requestData?.uuid && !Types.ObjectId.isValid(requestData?.uuid)) {
                throw new HttpException(422, `The provided Queue Template ID is invalid.`);
            }

            const [nameDuplicate, extDuplicate] = await Promise.all([
                QueueTemplateModel.exists({
                    name,
                    company_uuid: companyId,
                    _id: {
                        $ne: requestData?.uuid
                    }
                }),
                QueueTemplateModel.exists({
                    extension,
                    company_uuid: companyId,
                    _id: {
                        $ne: requestData?.uuid
                    }
                })
            ]);

            if (nameDuplicate) throw new HttpException(422, `Call Queue template name already exists.`);
            if (extDuplicate) throw new HttpException(422, `Extension already taken for this Queue template.`);

            const filter: Record<string, unknown> = requestData?.uuid ? {
                _id: requestData.uuid,
                company_uuid: companyId
            } : {
                _id: new Types.ObjectId(),
                company_uuid: companyId
            };

            const queueTemplateDetail = await QueueTemplateModel.findOneAndUpdate(
                filter,
                {
                    $set: {
                        name,
                        extension,
                        manager,
                        agentDisposition,
                        members,
                        settings,
                        description,
                        script,
                        domain
                    },
                    $setOnInsert: {
                        company_uuid: companyId,
                        user_uuid: userData?.user_uuid
                    }
                },
                {
                    upsert: true,
                    returnDocument: "after",
                    runValidators: true
                }
            );

            if (!queueTemplateDetail) throw new HttpException(404, "Failed to save Queue template detail.");

            return {
                messages: "Call Queue template saved successfully."
            };
        } catch (error: any) {
            if (error instanceof HttpException) throw error;
            throw new HttpException(422, error.message || "Internal Server Error");
        }
    }

    public static async upsert(requestData: ICreateQueue, userData: IUser): Promise<object> {
        try {
            const { QueueModel, QueueAgentModel, QueueTierModel } = await this.getMainQueueModels();
            if (!requestData) throw new HttpException(422, `No data received.`);
            const { name, extension, manager, description, settings, agentDisposition, script, site } = requestData;
            let { members }: any = requestData;
            const companyId = userData?.company_uuid;
            const domain = userData?.domain;

            // Deduplicate Members
            const uniqueMembers = Array.from(
                new Map(members.map((m: any) => [m.value, m])).values()
            );

            // members = members.map(val => ({
            //     ...val,
            //     user_uuid: new mongoose.Types.ObjectId(val.user_uuid)
            // }));

            // Validation
            if (requestData?.uuid && !Types.ObjectId.isValid(requestData?.uuid)) {
                throw new HttpException(422, `The provided Queue ID is invalid.`);
            }

            // Parallel Duplicate Checks
            const [nameDuplicate, extDuplicate] = await Promise.all([
                QueueModel.exists({
                    name,
                    company_uuid: companyId,
                    type: 'QUEUE',
                    _id: {
                        $ne: requestData?.uuid
                    }
                }),
                QueueModel.exists({
                    extension,
                    company_uuid: companyId,
                    type: 'QUEUE',
                    _id: {
                        $ne: requestData?.uuid
                    }
                })
            ]);

            if (nameDuplicate) throw new HttpException(422, `Call Queue name already exists.`);
            if (extDuplicate) throw new HttpException(422, `Extension already taken for this Call Queue.`);

            const filter: Record<string, unknown> = requestData?.uuid ? {
                _id: requestData.uuid,
                company_uuid: companyId
            } : {
                _id: new Types.ObjectId(),
                company_uuid: companyId
            };

            // Only add _id to the filter if we are performing an UPDATE

            /* A person suspended (or removed, within their restore window) keeps
               their seat with a suspended_member marker. The website sends the
               roster back without it, so carry it over; otherwise a routine
               re-save of the queue would put them back on the ring. */
            if (requestData?.uuid) {
                const existing: any = await QueueModel.findOne({ _id: requestData.uuid, company_uuid: companyId }).select("members").lean();
                members = carryMarkers(existing?.members, members);
            }


            // Upsert Queue (Handles both Create & Update)
            const queueDetail = await QueueModel.findOneAndUpdate(
                filter, // Use the dynamic filter here
                {
                    $set: {
                        name,
                        extension,
                        manager,
                        agentDisposition,
                        members: members,
                        settings,
                        description,
                        script,
                        domain,
                        site_uuid: site
                    },
                    $setOnInsert: {
                        // If a new doc is created, MongoDB generates a new ObjectId for _id automatically
                        // because we didn't pass a null/undefined _id in the filter.
                        company_uuid: companyId,
                        user_uuid: userData?.user_uuid
                    }
                }, {
                upsert: true,
                returnDocument: "after",
                runValidators: true
            }
            );

            if (!queueDetail) throw new HttpException(404, "Failed to save Queue detail.");

            // --- SYNCHRONIZE TIERS & AGENTS (Runs for both New and Updated Queues) ---
            const queueKey = `${extension}@${domain}`;

            /* Remember what each person on this queue was doing before the rows
               are rebuilt. Saving a queue used to put every member On Break /
               Idle, so an admin fixing a greeting silently took the whole team
               off the phones until each person changed their own status again.
               An existing member keeps their status; only a newcomer starts
               fresh, and a newcomer starts Available (person-level presence
               moves them to break or logged out when they really are). */
            const previousAgentRows: any[] = await QueueAgentModel.find(
                { queue_uuid: queueDetail._id },
                { name: 1, status: 1, state: 1, last_status_change: 1, last_bridge_end: 1, no_answer_count: 1 },
            ).lean();
            const previousByName = new Map<string, any>(
                previousAgentRows.map((row: any) => [String(row?.name || ""), row]),
            );

            // Use a Promise.all to clear and re-populate everything in parallel for speed
            await Promise.all([
                QueueTierModel.deleteMany({
                    queue: queueKey
                }),
                QueueAgentModel.deleteMany({
                    queue_uuid: queueDetail._id
                })
            ]);

            if (uniqueMembers?.length) {
                // Prepare Tier Data
                const tierOps = members.map((member: any, index: number) => ({
                    queue: queueKey,
                    agent: `${member?.extension}@${domain}`,
                    position: index,
                    // The member's own tier. This was a constant 1, so the agent
                    // service - which widens the ring by this level - could never
                    // find a second ring to widen to.
                    level: Math.min(3, Math.max(1, Math.floor(Number(member?.tier) || 1))),
                    state: 'Ready'
                }));

                // Prepare Agent Data
                const agentOps = members.map((member: any) => ({
                    queue_uuid: queueDetail._id,
                    user_detail: member,
                    type: 'callback',
                    name: `${member?.extension}@${domain}`,
                    contact: `user/${member?.extension}_web@${domain},user/${member?.extension}@${domain}`, // browser and desk phone ring together
                    /* A suspended member is always Logged Out (the agent service
                       must not ring them). Anyone else keeps the status they had
                       on this queue a moment ago; a newcomer starts Available. */
                    ...(member?.suspended_member
                        ? agentStatusForMember(member)
                        : (() => {
                            const previous = previousByName.get(`${member?.extension}@${domain}`);
                            if (previous && previous.status) {
                                return {
                                    status: previous.status,
                                    state: previous.state || "Waiting",
                                    ...(previous.last_status_change != null ? { last_status_change: previous.last_status_change } : {}),
                                    ...(previous.last_bridge_end != null ? { last_bridge_end: previous.last_bridge_end } : {}),
                                    ...(previous.no_answer_count != null ? { no_answer_count: previous.no_answer_count } : {}),
                                };
                            }
                            return { status: "Available", state: "Waiting" };
                        })()),
                    ...(member?.suspended_member ? { suspended_member: member.suspended_member } : {})
                }));

                // Bulk Insert
                await Promise.all([
                    QueueTierModel.insertMany(tierOps, {
                        ordered: false
                    }),
                    QueueAgentModel.insertMany(agentOps)
                ]);
            }

            return {
                messages: "Call Queue saved successfully."
            };

        } catch (error: any) {
            console.error("Queue Repo Error:", error);
            if (error instanceof HttpException) throw error;
            throw new HttpException(422, error.message || "Internal Server Error");
        }
    }

    public static async templateList(requestData: any, userData: IUser): Promise<IPaginatedQueueList> {
        try {
            const { QueueTemplateModel } = await this.getMainQueueModels();
            const page = Number(requestData?.page) || 1;
            const limit = Number(requestData?.limit) || 25;
            const search = requestData?.search?.toString()?.trim() || "";
            const skip = (page - 1) * limit;

            const matchStage: Record<string, any> = {
                company_uuid: userData?.company_uuid,
                type: 'QUEUE'
            };

            if (search) {
                matchStage.$or = [{
                    name: {
                        $regex: search,
                        $options: "i"
                    }
                },
                {
                    extension: {
                        $regex: search,
                        $options: "i"
                    }
                }
                ];
            }

            const pipeline: PipelineStage[] = [{
                $match: matchStage
            },
            {
                $facet: {
                    rows: [{
                        $sort: {
                            created_at: -1
                        }
                    },
                    {
                        $skip: skip
                    },
                    {
                        $limit: limit
                    },
                    {
                        $project: {
                            _id: 1,
                            name: 1,
                            extension: 1,
                            description: 1,
                            manager: 1,
                            members: 1,
                            site: 1,
                            settings: 1,
                            created_at: 1
                        }
                    }
                    ],
                    total: [{
                        $count: "count"
                    }],
                },
            },
            {
                $project: {
                    rows: 1,
                    total: {
                        $ifNull: [{
                            $arrayElemAt: ["$total.count", 0]
                        }, 0]
                    },
                },
            },
            ];

            const [result] = await QueueTemplateModel.aggregate(pipeline);

            const rows: IQueueList[] = result?.rows || [];
            const total: number = result?.total || 0;

            return {
                rows,
                total,
                page,
                limit,
                totalPages: total > 0 ? Math.ceil(total / limit) : 0,
            };
        } catch (error: any) {
            throw new HttpException(422, error?.message || "Internal Server Error");
        }
    }

    public static async list(requestData: any, userData: IUser): Promise<IPaginatedQueueList> {
        try {
            const { QueueModel } = await this.getMainQueueModels();
            const page = Number(requestData?.page) || 1;
            const limit = Number(requestData?.limit) || 25;
            const search = requestData?.search?.toString()?.trim() || "";
            const skip = (page - 1) * limit;

            // 1. Precise Match Stage
            const matchStage: Record<string, any> = {
                company_uuid: userData?.company_uuid,
                type: 'QUEUE'
            };

            // Use a more targeted search if possible; $or with many regex can be slow
            if (search) {
                matchStage.$or = [{
                    name: {
                        $regex: search,
                        $options: "i"
                    }
                },
                {
                    extension: {
                        $regex: search,
                        $options: "i"
                    }
                }
                ];
            }

            // Optimized Pipeline
            const pipeline: PipelineStage[] = [{
                $match: matchStage
            },
            {
                $facet: {
                    rows: [{
                        $sort: {
                            created_at: -1
                        }
                    }, // Use indexed sort field
                    {
                        $skip: skip
                    },
                    {
                        $limit: limit
                    },
                    // Project only necessary fields for the list to save memory
                    {
                        $project: {
                            _id: 1,
                            name: 1,
                            extension: 1,
                            description: 1,
                            manager: 1,
                            members: 1,
                            site_uuid: 1,
                            settings: 1,
                            created_at: 1
                        }
                    }
                    ],
                    total: [{
                        $count: "count"
                    }],
                },
            },
            {
                $project: {
                    rows: 1,
                    total: {
                        $ifNull: [{
                            $arrayElemAt: ["$total.count", 0]
                        }, 0]
                    },
                },
            },
            ];

            // 3. Execution
            const [result] = await QueueModel.aggregate(pipeline);

            const rows: IQueueList[] = result?.rows || [];
            const total: number = result?.total || 0;

            return {
                rows,
                total,
                page,
                limit,
                totalPages: total > 0 ? Math.ceil(total / limit) : 0,
            };

        } catch (error: any) {
            console.error("Aggregation Error:", error);
            throw new HttpException(422, error?.message || "Internal Server Error");
        }
    }

    public static async templateDelete(requestData: IQueueUuId, userData: IUser): Promise<object> {
        try {
            const { QueueTemplateModel } = await this.getMainQueueModels();
            if (!requestData) {
                throw new HttpException(422, `No data received.`);
            }

            if (!Types.ObjectId.isValid(requestData?.uuid) && requestData?.uuid) {
                throw new HttpException(422, `The provided Queue Template ID is invalid.`);
            }

            if (requestData?.uuid && requestData?.uuid !== '') {
                const queueTemplateExists = await QueueTemplateModel.exists({
                    _id: requestData?.uuid
                });
                if (!queueTemplateExists) {
                    throw new HttpException(404, `Queue Template ID does not exist.`);
                }
            }

            const deleted = await QueueTemplateModel.findOneAndDelete({
                _id: new Types.ObjectId(String(requestData?.uuid)),
                company_uuid: String(userData?.company_uuid)
            });

            if (!deleted) {
                throw new HttpException(404, 'Queue template not found');
            }

            return {
                messages: "Queue Template ID deleted successfully."
            }
        } catch (error: any) {
            throw new HttpException(422, error.message);
        }
    }

    public static async delete(requestData: IQueueUuId, userData: IUser): Promise<object> {
        try {
            const { QueueModel } = await this.getMainQueueModels();
            if (!requestData) {
                throw new HttpException(422, `No data received.`);
            }

            if (!Types.ObjectId.isValid(requestData?.uuid) && requestData?.uuid) {
                throw new HttpException(422, `The provided Call Queue ID is invalid.`);
            }

            if (requestData?.uuid && requestData?.uuid !== '') {
                const ivrExists = await QueueModel.exists({
                    _id: requestData?.uuid
                });
                if (!ivrExists) {
                    throw new HttpException(404, `Call Queue ID does not exist.`);
                }
            }

            const deleted = await QueueModel.findOneAndDelete({
                _id: new Types.ObjectId(String(requestData?.uuid)),
                company_uuid: String(userData?.company_uuid)
            });

            if (!deleted) {
                throw new HttpException(404, 'Call Queue  not found');
            }

            return {
                messages: "Call Queue ID deleted successfully."
            }
        } catch (error: any) {
            throw new HttpException(422, error.message);
        }
    }

    public static async templateInfo(requestData: IQueueUuId, userData: IUser): Promise<IQueueList> {
        try {
            const { QueueTemplateModel } = await this.getMainQueueModels();
            if (!requestData) {
                throw new HttpException(422, `No data received.`);
            }
            const { uuid } = requestData;

            if (!uuid || !Types.ObjectId.isValid(uuid)) {
                throw new HttpException(422, `The provided Template Call Queue ID is invalid.`);
            }

            const getData = await QueueTemplateModel.findOne({
                _id: uuid,
                company_uuid: userData?.company_uuid
            })
                .select("_id name extension manager members settings site description agentDisposition script")
                .lean();

            if (!getData) {
                throw new HttpException(404, `Template Call Queue ID does not exist.`);
            }

            return getData;

        } catch (error: any) {
            console.error("Template Queue Info Error:", error);

            // If it's already an HttpException (like our 404 above), re-throw it
            if (error instanceof HttpException) throw error;

            // Otherwise, wrap it in a 422
            throw new HttpException(422, error.message);
        }
    }

    public static async info(requestData: IQueueUuId, userData: IUser): Promise<IQueueList> {
        try {
            const { QueueModel } = await this.getMainQueueModels();
            if (!requestData) {
                throw new HttpException(422, `No data received.`);
            }
            const { uuid } = requestData;

            if (!uuid || !Types.ObjectId.isValid(uuid)) {
                throw new HttpException(422, `The provided Call Queue ID is invalid.`);
            }

            const getData = await QueueModel.findOne({
                _id: uuid,
                company_uuid: userData?.company_uuid
            })
                .select("_id name extension manager members settings site_uuid description agentDisposition script")
                .lean();

            if (!getData) {
                throw new HttpException(404, `Call Queue ID does not exist.`);
            }

            return getData;

        } catch (error: any) {
            console.error("Queue Info Error:", error);

            // If it's already an HttpException (like our 404 above), re-throw it
            if (error instanceof HttpException) throw error;

            // Otherwise, wrap it in a 422
            throw new HttpException(422, error.message);
        }
    }

    public static async publicInfo(requestData: { queue_uuid: string }): Promise<object> {
        try {
            const {
                QueueModel,
                QueueAgentModel,
                QueueMemberModel,
                QueueTierModel,
            } = await this.getMainQueueModels();
            if (!requestData) {
                throw new HttpException(422, `No data received.`);
            }

            const { queue_uuid } = requestData;
            if (!queue_uuid || !Types.ObjectId.isValid(queue_uuid)) {
                throw new HttpException(422, `The provided Call Queue ID is invalid.`);
            }

            const queueObjectId = new Types.ObjectId(queue_uuid);
            const queueData: any = await QueueModel.findById(queueObjectId).lean();
            if (!queueData) {
                throw new HttpException(404, `Call Queue ID does not exist.`);
            }

            const queueKey = queueData?.extension && queueData?.domain
                ? `${queueData.extension}@${queueData.domain}`
                : null;
            const mainDB = await DatabaseManager.getInstance().getMainDB();
            const CampaignModel = mainDB.models.campaign;

            const [agents, tiers, members, campaign] = await Promise.all([
                QueueAgentModel.find({ queue_uuid: queueObjectId }).lean(),
                queueKey ? QueueTierModel.find({ queue: queueKey }).lean() : [],
                queueKey ? QueueMemberModel.find({ queue: queueKey }).lean() : [],
                queueData?.campaign_uuid && Types.ObjectId.isValid(queueData.campaign_uuid)
                    ? CampaignModel.findById(queueData.campaign_uuid)
                        .select("_id name campaignStatus campaignType dialMethod queue queue_extension domain")
                        .lean()
                    : null,
            ]);

            return {
                queue: queueData,
                related: {
                    agents,
                    tiers,
                    members,
                    campaign,
                },
            };

        } catch (error: any) {
            console.error("Public Queue Info Error:", error);
            if (error instanceof HttpException) throw error;
            throw new HttpException(422, error.message);
        }
    }

    public static async setAgentQueueStatus(request: IQueueAgentStatus, userData: IUser): Promise<any> {
        try {
            const { QueueModel, QueueAgentModel } = await this.getMainQueueModels();
            const { status, state, campaign_uuid } = request;
            const updateData: Record<string, any> = {};

            if (status) {
                updateData.status = CommonHelper.capitalizeFirstLetter(status);
            }

            if (state) {
                updateData.state = CommonHelper.capitalizeFirstLetter(state);
            }

            if (!Object.keys(updateData).length) {
                throw new HttpException(400, 'Nothing to update');
            }

            let queue_uuid: any = request.queue_uuid;

            if (campaign_uuid) {
                const get_queue = await QueueModel.findOne({ campaign_uuid }, { _id: 1 }).lean();

                if (get_queue) {
                    queue_uuid = get_queue?._id;
                }
            }
            //Fetching user Skills in profile
            // const getUserSkills = await UserModel.findOne({ _id: new mongoose.Types.ObjectId(userData?.userId) }).select('language_preference').lean();
            // updateData['user_detail.skills'] = getUserSkills?.language_preference || ["en"];
            updateData['user_detail.skills'] = ["en"];
            const statusUpdate = await QueueAgentModel.findOneAndUpdate(
                {
                    'user_detail.user_uuid': userData?.user_uuid,
                    queue_uuid: new mongoose.Types.ObjectId(queue_uuid)
                },
                {
                    $set: updateData,
                },
                {
                    returnDocument: "after",
                    runValidators: true
                }
            );


            const updatedDoc = await QueueModel.findOneAndUpdate(
                {
                    'members.user_uuid': userData?.user_uuid,
                    _id: new mongoose.Types.ObjectId(queue_uuid)
                },
                {
                    $set: {
                        //The '$' operator to target the matched member
                        // 'members.$.skills': getUserSkills?.language_preference || ["en"]
                        'members.$.skills': ["en"]
                    },
                },
                {
                    returnDocument: "after",
                    runValidators: true,
                    lean: true
                }
            );

            const queueDetail: any = await QueueModel.findOne({ _id: new mongoose.Types.ObjectId(queue_uuid) });
            if (!queueDetail) {
                throw new Error("Queue not found");
            }

            // const queues = [queueDetail];
            // const userObjectId = new mongoose.Types.ObjectId(userData?.userId);

            return true;

        } catch (error: any) {
            throw new HttpException(422, error?.message);
        }
    }

    /**
     * A person's seat in every queue of the company: mark it suspended, restore
     * it exactly, or remove it. Called by default-api when a person is
     * suspended / reactivated / removed / restored / purged. See
     * services/queueMembership.ts for what each action does to the queue
     * record, the agent row and the tier row. Queues are read one by one and
     * each one is finished before the next, so a failure part-way leaves
     * whole queues either done or untouched.
     */
    public static async setMemberState(request: IMemberState, userData: IUser): Promise<object> {
        const { QueueModel, QueueAgentModel, QueueTierModel } = await this.getMainQueueModels();
        const user_uuid = String(request?.user_uuid ?? "").trim();
        const action = String(request?.action ?? "").trim() as any;
        const reason = String(request?.reason ?? action);
        if (!user_uuid) throw new HttpException(422, "user_uuid is required");
        if (!MEMBERSHIP_ACTIONS.includes(action)) throw new HttpException(422, `action must be one of ${MEMBERSHIP_ACTIONS.join(", ")}`);
        const companyId = String(userData?.company_uuid ?? "");
        if (!companyId) throw new HttpException(401, "company is required");
        const now = new Date();

        const queues: any[] = await QueueModel.find({
            company_uuid: companyId,
            $or: [{ "members.user_uuid": user_uuid }, { "members.value": user_uuid }],
        }).select("_id extension domain members").lean();

        const summary = { action, user_uuid, queues_touched: 0, members_changed: 0, agents_changed: 0, tiers_changed: 0, queues: [] as string[] };
        for (const queue of queues) {
            const result = applyToMembers(queue.members, user_uuid, action, now, reason);
            if (result.changed) {
                await QueueModel.updateOne({ _id: queue._id, company_uuid: companyId }, { $set: { members: result.members } });
                summary.members_changed += result.changed;
            }

            const domain = queue.domain || userData?.domain;
            const extensions = Array.from(new Set(
                result.matched.map((m: any) => String(m?.extension ?? "").trim()).concat(String(request?.extension ?? "").trim()).filter(Boolean),
            ));
            const agentFilter: Record<string, any> = { queue_uuid: queue._id, "user_detail.user_uuid": user_uuid };
            const tierFilter: Record<string, any> = {
                queue: agentName(queue.extension, domain),
                agent: { $in: extensions.map((ext) => agentName(ext, domain)) },
            };

            const agentUpdate = agentUpdateFor(action, now, reason);
            const agents = agentUpdate
                ? await QueueAgentModel.updateMany(agentFilter, agentUpdate)
                : await QueueAgentModel.deleteMany(agentFilter);
            summary.agents_changed += Number(agents?.modifiedCount ?? agents?.deletedCount ?? 0);

            if (extensions.length) {
                const tierUpdate = tierUpdateFor(action, now, reason);
                const tiers = tierUpdate
                    ? await QueueTierModel.updateMany(tierFilter, tierUpdate)
                    : await QueueTierModel.deleteMany(tierFilter);
                summary.tiers_changed += Number(tiers?.modifiedCount ?? tiers?.deletedCount ?? 0);
            }

            summary.queues_touched++;
            summary.queues.push(String(queue._id));
        }

        console.log(`QueueRepository.setMemberState ${action} ${user_uuid} (${reason}) company=${companyId}: ${summary.queues_touched} queue(s), ${summary.members_changed} member(s), ${summary.agents_changed} agent row(s), ${summary.tiers_changed} tier row(s)`);
        return summary;
    }

    public static async queueAgentStatus(request: { user_uuid?: unknown; webOnline?: unknown; }): Promise<object> {
        const normalizedUserUuid = String(request?.user_uuid ?? "").trim();

        if (!normalizedUserUuid) {
            throw new HttpException(422, "user_uuid is required");
        }

        if (typeof request?.webOnline !== "boolean") {
            throw new HttpException(422, "webOnline must be true or false");
        }

        const { QueueAgentModel: queueAgentModel } = await this.getMainQueueModels();
        const escapedUserUuid = CommonHelper.escapeRegex(normalizedUserUuid);
        const agentStatus = request.webOnline ? { status: "Available", state: "Waiting" } : { status: "Logged Out", state: "Logged Out" };

        const updateResult = await queueAgentModel.updateMany(
            {
                $or: [
                    { "user_detail.user_uuid": normalizedUserUuid },
                    {
                        user_detail: {
                            $type: "string",
                            $regex: escapedUserUuid,
                        },
                    },
                ],
            },
            {
                $set: agentStatus,
            },
        );

        NatsController.publishEvent("socket.emitSocketId", {
            socketId: normalizedUserUuid,
            emitter: "queue-agent-status",
            payload: {},
        }); 

        return {
            success: true,
            message: "Queue agent status updated successfully",
            matchedCount: updateResult.matchedCount,
            modifiedCount: updateResult.modifiedCount,
            ...agentStatus,
        };
    }

    public static async getQueueInvolvement(request: ICallQueueList, userData: IUser): Promise<object[]> {
        try {
            const { QueueModel } = await this.getMainQueueModels();
            // const company_uuid = new mongoose.Types.ObjectId(userData.companyUuid);
            const company_uuid = userData?.company_uuid;
            const userId = userData?.user_uuid;
            const filters = request?.filter ?? [];
            const search = request?.search;

            const matchStage: any = {
                company_uuid,
                type: 'QUEUE',
                $or: [
                    { 'members.user_uuid': userId },
                    { 'manager.user_uuid': String(userData.user_uuid) },
                ],
            };

            if (filters.length > 0) {
                for (const filter of filters) {
                    matchStage[filter.key] = {
                        $regex: filter.value,
                        $options: 'i',
                    };
                }
            }

            if (search) {
                matchStage.name = {
                    $regex: search,
                    $options: 'i',
                };
            }

            const queueList = await QueueModel.aggregate([
                { $match: matchStage },
                {
                    $lookup: {
                        from: 'agents',
                        let: {
                            queueId: '$_id',
                            userId: userId,
                        },
                        pipeline: [
                            {
                                $match: {
                                    $expr: {
                                        $and: [
                                            { $eq: ['$queue_uuid', '$$queueId'] },
                                            {
                                                $eq: [
                                                    { $toString: '$user_detail.user_uuid' },
                                                    '$$userId',
                                                ],
                                            },
                                        ],
                                    },
                                },
                            },
                            {
                                $project: {
                                    status: 1,
                                    state: 1,
                                },
                            },
                        ],
                        as: 'agent',
                    },
                },
                {
                    $project: {
                        uuid: '$_id',
                        name: 1,
                        site_uuid: 1,
                        manager: 1,
                        members: 1,
                        extension: 1,
                        settings: 1,
                        agent: 1,
                    },
                },
            ]);

            return queueList;
        } catch (error: any) {
            throw new HttpException(422, error?.message);
        }
    }

    public static async getRoleBasedQueue(request: IRoleBasedQueue, userData: IUser): Promise<object | Array<object>> {
        try {
            const { QueueModel } = await this.getMainQueueModels();
            const { filters } = request;
            const query: any = { company_uuid: userData?.company_uuid };

            if (filters?.length > 0) {
                filters.forEach(
                    ({ key, value }: { key: string; value: string }) => {
                        if (key === 'type') {
                            query.type = value;
                        }
                    }
                );
            }

            return await QueueModel.find(query).select('uuid name site_uuid members').lean();
        } catch (error: any) {
            throw new HttpException(422, `${error?.message}`);
        }
    }
}
