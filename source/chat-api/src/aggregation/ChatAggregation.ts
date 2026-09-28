import { HttpException } from "@/exceptions/HttpException";
import { PipelineStage } from "mongoose";

export class ChatAggregation {

    static async queryOnCollection(query: object): Promise<PipelineStage.Match> {
        try {
            return {
                $match: query
            }
        } catch (error) {
            throw new HttpException(422, `${error?.message}`);
        }
    }

    static async lookupForMessages(): Promise<PipelineStage.Lookup> {
        return {
            $lookup: {
                from: "messages", // same collection
                let: { parentId: "$messageId" }, // pass matched messageId
                pipeline: [
                    {
                        $match: {
                            $expr: {
                                $and: [
                                    { $eq: ["$parentMsgId", "$$parentId"] },
                                    { $eq: ["$isDeleted", false] }
                                ]
                            }
                        }
                    },
                    { $count: "replyCount" } // count replies
                ],
                as: "replies"
            }
        }
    }

    static async addCountForThreadMsgs(): Promise<PipelineStage.AddFields> {
        return {
            $addFields: {
                threadReplyCount: {
                    $ifNull: [
                        {
                            $arrayElemAt: [
                                "$replies.replyCount",
                                0
                            ]
                        },
                        0
                    ]
                }
            }
        }
    }

    static async projectResp(): Promise<PipelineStage.Project> {
        return { $project: { replies: 0 } }
    }

    static async facetOnList(page: number, limit: number): Promise<PipelineStage.Facet> {
        try {
            return {
                $facet: {
                    data: [
                        { $sort: { createdAt: 1 } },
                        { $skip: (page - 1) * limit || 0 },
                        { $limit: limit || 10 },
                    ],
                    totalCount: [
                        { $count: "count" },
                    ],
                },
            }
        } catch (error) {
            throw new HttpException(422, `${error?.message}`);
        }
    }

    static async projectList(): Promise<PipelineStage.Project> {
        return {
            $project: {
                data: 1,
                total: { $arrayElemAt: ["$totalCount.count", 0] },
            },
        }
    }
}