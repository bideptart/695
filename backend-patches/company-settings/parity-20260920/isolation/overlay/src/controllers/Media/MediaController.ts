import { Request, Response } from "express";
import { BaseController } from "@/base/BaseController";
import { ResponseModel } from "@/base/ResponseModel";
import { MediaApiError, MediaApiService } from "@/services/MediaApiService";
import path from "path";
import { getMimeType } from "@/utils/commonUtils";
import axios from "axios";
import Company from "@/models/Company";
import Plan from "@/models/Plan";
import { VideoApiService } from "@/services/VideoApiService";
import { TenantApiService } from "@/services/TenantApiService";
import RoleResolverService from "@/services/RoleResolverService";
import { authorizeUpload } from "@/helpers/mediaUploadAuthorization";
import { randomUUID } from "crypto";
import {
    fileBelongsToCaller,
    isAdminRole,
    isLibraryType,
    libraryDeleteDecision,
} from "@/helpers/mediaOwnership";

export class MediaController extends BaseController {
    public getUploadSignedUrl = async (
        request: Request,
        response: Response,
    ): Promise<any> => this.issueUploadUrl(request, response, false);

    // Mounted ONLY behind PrivateCallAuth. User requests cannot select this mode.
    public getInternalUploadSignedUrl = async (
        request: Request,
        response: Response,
    ): Promise<any> => this.issueUploadUrl(request, response, true);

    private issueUploadUrl = async (
        request: Request,
        response: Response,
        internal: boolean,
    ): Promise<any> => {
        try {
            const auth = (request as any).auth;
            const decision = authorizeUpload(request.body, auth, internal);
            if (decision.ok === false) {
                return response.status(decision.status).send(
                    new ResponseModel({
                        success: false,
                        error: { message: decision.message },
                    }),
                );
            }
            if (decision.companyLogo && !internal) {
                let role: string | null = null;
                try { role = (await RoleResolverService.resolveCaller(auth)).systemRole; } catch { /* fail closed */ }
                if (role !== "ADMIN") return response.status(403).send(new ResponseModel({
                    success: false, error: { message: "Only a Company Admin can upload the company logo." },
                }));
            }
            const requestData = decision.payload;
            // These storage categories preserve caller-supplied names upstream.
            // Browser uploads must create a new object, never overwrite a call's
            // existing recording by guessing its file name. Machine names stay.
            if (!internal && ["recording", "video_recording"].includes(requestData.type)) {
                requestData.file_name = `${randomUUID()}${path.extname(requestData.file_name)}`;
            }

            const company = await Company.findOne({
                where: { uuid: requestData?.uuid },
                attributes: ["uuid", "plan_uuid", "extra_storage_space"],
            });

            if (!company) {
                return response.status(404).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: "Invalid UUID",
                        },
                    }),
                );
            }

            const plan = await Plan.findOne({
                where: { uuid: company.plan_uuid },
                attributes: ["uuid", "free_storage"],
            });

            if (!plan) {
                return response.status(404).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: "Plan not found",
                        },
                    }),
                );
            }

            // Tenant identity, resource type and company/plan must all be valid
            // before the storage service can create a signed upload address.
            const mediaApiResponse = await MediaApiService.callMediaApi("upload/url", "POST", requestData);

            const planFreeStorage = Number(plan.free_storage ?? 0);
            const extraStorageSpace = Number(company.extra_storage_space ?? 0);
            const totalAllowedStorage = planFreeStorage + extraStorageSpace;

            const totalSizeGbRaw = mediaApiResponse?.data?.data?.result?.get_bucket_size?.total_size_gb;
            const totalSizeGb = Number(totalSizeGbRaw);
            const normalizedTotalSizeGb = Number.isFinite(totalSizeGb) ? totalSizeGb : 0;

            /* MCM_PROFILE_UPLOAD_QUOTA_EXEMPT_V1 (15 Sep 2026)
               The figure above is the company's WHOLE bucket prefix - every
               recording, voicemail, fax and MMS - and the quota is the plan's
               free_storage plus extra_storage_space. A profile photo is one
               person's avatar (an image the website caps at 2 MB) and must not
               be refused because the company's recordings have filled the
               plan. Only the literal type "profile" is exempt; media-api has
               already checked the type and mime, and the storage figures are
               still returned below. Logged so an over-quota company stays
               visible in the logs. */
            const uploadType = String(requestData?.type || "").trim().toLowerCase();
            const quotaExempt = uploadType === "profile";
            if (quotaExempt && normalizedTotalSizeGb > totalAllowedStorage) {
                console.warn(
                    `[PROFILE_UPLOAD_OVER_QUOTA] avatar allowed past the storage quota company=${requestData.uuid} used_gb=${normalizedTotalSizeGb} allowed_gb=${totalAllowedStorage}`,
                );
            }
            if (!quotaExempt && normalizedTotalSizeGb > totalAllowedStorage) {
                return response.status(422).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: "Storage limit exceeded",
                            details: {
                                total_allowed_gb: totalAllowedStorage,
                                total_used_gb: normalizedTotalSizeGb,
                            },
                        },
                    }),
                );
            }

            const responsePayload = {
                ...mediaApiResponse.data,
                data: {
                    ...(mediaApiResponse.data?.data ?? {}),
                    result: {
                        ...(mediaApiResponse?.data?.data?.result ?? {}),
                        storage: {
                            plan_free_storage_gb: planFreeStorage,
                            extra_storage_gb: extraStorageSpace,
                            total_allowed_gb: totalAllowedStorage,
                            total_used_gb: normalizedTotalSizeGb,
                        },
                    },
                },
            };

            return response.status(200).json(responsePayload);
        } catch (error: any) {
            if (error instanceof MediaApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service,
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

    public getUploadSignedUrlProsody = async (
        request: Request,
        response: Response,
    ): Promise<any> => {
        try {
            const requestedData = request.body;

            const meetingId = requestedData?.uuid.replace(
                /^(dev_|qa_|live_)/,
                "",
            );

            const videoApiResponse: any = await VideoApiService.callVideoApi(
                `meeting/detail/${meetingId}`,
                "POST",
                requestedData,
            );

            const videoAPIData = videoApiResponse?.data?.data?.result;

            if (videoAPIData.length > 0) {
                const mediaRequestData = {
                    file_name: requestedData?.file_name,
                    type: "video_recording",
                    uuid: videoAPIData[0]?.companyId,
                };

                const mediaApiResponse = await MediaApiService.callMediaApi(
                    "upload/url",
                    "POST",
                    mediaRequestData,
                );

                const company = await Company.findOne({
                    where: { uuid: videoAPIData[0]?.companyId },
                    attributes: ["uuid", "plan_uuid", "extra_storage_space"],
                });

                if (!company) {
                    return response.status(404).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: "Invalid UUID",
                            },
                        }),
                    );
                }

                const plan = await Plan.findOne({
                    where: { uuid: company.plan_uuid },
                    attributes: ["uuid", "free_storage"],
                });

                if (!plan) {
                    return response.status(404).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: "Plan not found",
                            },
                        }),
                    );
                }

                const planFreeStorage = Number(plan.free_storage ?? 0);
                const extraStorageSpace = Number(
                    company.extra_storage_space ?? 0,
                );
                const totalAllowedStorage = planFreeStorage + extraStorageSpace;

                const totalSizeGbRaw =
                    mediaApiResponse?.data?.data?.result?.get_bucket_size
                        ?.total_size_gb;
                const totalSizeGb = Number(totalSizeGbRaw);
                const normalizedTotalSizeGb = Number.isFinite(totalSizeGb)
                    ? totalSizeGb
                    : 0;

                if (normalizedTotalSizeGb > totalAllowedStorage) {
                    return response.status(422).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: "Storage limit exceeded",
                                details: {
                                    total_allowed_gb: totalAllowedStorage,
                                    total_used_gb: normalizedTotalSizeGb,
                                },
                            },
                        }),
                    );
                }

                const responsePayload = {
                    ...mediaApiResponse.data,
                    data: {
                        ...(mediaApiResponse.data?.data ?? {}),
                        result: {
                            ...(mediaApiResponse?.data?.data?.result ?? {}),
                            storage: {
                                plan_free_storage_gb: planFreeStorage,
                                extra_storage_gb: extraStorageSpace,
                                total_allowed_gb: totalAllowedStorage,
                                total_used_gb: normalizedTotalSizeGb,
                            },
                        },
                    },
                };

                return response.status(200).json(responsePayload);
            } else {
                return response.status(422).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: "Invalid uuid",
                        },
                    }),
                );
            }
        } catch (error: any) {
            if (error instanceof MediaApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service,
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

    public getMediaFile = async (
        request: Request,
        response: Response,
    ): Promise<any> => {
        try {
            const requestedParams: any = request?.params;
            const { uuid, type, file_name } = requestedParams;

            /* The company id comes from the URL, so without this check any
             * signed-in user could read any other company's files simply by
             * putting that company's id in the path - recordings, message
             * attachments, meeting recordings, MMS. Authentication was being
             * mistaken for authorisation: the caller was proved to be somebody,
             * never proved to be somebody entitled to this file.
             *
             * Every caller in the product passes its own company id already -
             * all eight front-end call sites were checked before this landed -
             * so refusing a mismatch costs nothing legitimate.
             *
             * It refuses rather than quietly substituting the caller's own id,
             * because silently returning a different file than the one asked
             * for is the kind of behaviour that takes days to explain. */
            const callerCompanyUuid = String(
                (request as any)?.auth?.company_uuid ?? "",
            ).trim();
            const requestedCompanyUuid = String(uuid ?? "").trim();

            if (!callerCompanyUuid || callerCompanyUuid !== requestedCompanyUuid) {
                return response.status(403).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: "That file does not belong to your company.",
                        },
                    }),
                );
            }

            const mediaApiResponse = await MediaApiService.callMediaApi(
                `${uuid}/${type}/${file_name}`,
                "GET",
            );

            const fileExtension = path.extname(file_name).substring(1);
            if (fileExtension === "zip") {
                const contentType =
                    getMimeType(fileExtension) || "application/octet-stream";
                response.setHeader(
                    "Content-Disposition",
                    `attachment; filename="${file_name}"`,
                );
                response.setHeader("Content-Type", `"${contentType}"`);

                const fileBuffer = await axios.get(
                    mediaApiResponse?.data?.data?.result?.url,
                    { responseType: "arraybuffer" },
                );
                return response.send(fileBuffer.data);
            }

            return response.redirect(mediaApiResponse?.data?.data?.result?.url);
            // return response.status(200).json(mediaApiResponse.data);
        } catch (error: any) {
            if (error instanceof MediaApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service,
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

    public getDirectMediaFile = async (
        request: Request,
        response: Response,
    ): Promise<any> => {
        try {
            const requestedParams: any = request?.params;
            const { uuid, type, file_name } = requestedParams;
            const mediaApiResponse = await MediaApiService.callMediaApi(
                `direct/${uuid}/${type}/${file_name}`,
                "GET",
            );

            const base64File = mediaApiResponse?.data?.data?.result?.file;
            const contentType =
                mediaApiResponse?.data?.data?.result?.content_type;

            if (!base64File) {
                return response.status(422).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `No file data found`,
                        },
                    }),
                );
            }

            const base64Data = base64File.split(",")[1] || base64File; // Remove Base64 prefix if present
            const fileBuffer = Buffer.from(base64Data, "base64");

            response.setHeader("Content-Type", contentType);
            response.setHeader("Content-Length", fileBuffer.length.toString());
            return response.send(fileBuffer);
        } catch (error: any) {
            if (error instanceof MediaApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service,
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

    public getDefaultMediaFile = async (
        request: Request,
        response: Response,
    ): Promise<any> => {
        try {
            const requestedParams: any = request?.params;
            const { type, file_name } = requestedParams;
            const mediaApiResponse = await MediaApiService.callMediaApi(
                `default/${type}/${file_name}`,
                "GET",
            );

            const fileExtension = path.extname(file_name).substring(1);
            if (fileExtension === "zip") {
                const contentType =
                    getMimeType(fileExtension) || "application/octet-stream";
                response.setHeader(
                    "Content-Disposition",
                    `attachment; filename="${file_name}"`,
                );
                response.setHeader("Content-Type", `"${contentType}"`);

                const fileBuffer = await axios.get(
                    mediaApiResponse?.data?.data?.result?.url,
                    { responseType: "arraybuffer" },
                );
                return response.send(fileBuffer.data);
            }

            return response.redirect(mediaApiResponse?.data?.data?.result?.url);
            // return response.status(200).json(mediaApiResponse.data);
        } catch (error: any) {
            if (error instanceof MediaApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service,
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

    /* Delete one object from the bucket: `<uuid>/<type>/<file_name>`.
     *
     * Who may: the file must be in the caller's own company (or the caller's own
     * folder), and for the audio library (greeting / prompt / voicemail) the
     * caller must be an admin or the person who uploaded it - decided against the
     * library row in the company's database, the same rule the row delete uses.
     * Every other type (profile, recording, fax, ...) is admin-only here: nothing
     * in the website deletes those, and a non-admin has no business removing a
     * call recording. See helpers/mediaOwnership.ts.
     */
    public deleteFile = async (
        request: Request,
        response: Response,
    ): Promise<any> => {
        try {
            const requestData: any = request.body;
            const auth: any = (request as any)?.auth;
            const refuse = (status: number, message: string) =>
                response.status(status).send(
                    new ResponseModel({
                        success: false,
                        error: { message, service: "MEDIA" },
                    }),
                );

            if (!auth?.uuid) {
                return refuse(401, "Authentication required");
            }
            const pathUuid = String(requestData?.uuid ?? "").trim();
            const type = String(requestData?.type ?? "").trim().toLowerCase();
            const fileName = String(requestData?.file_name ?? "").trim();
            if (!pathUuid || !type || !fileName) {
                return refuse(422, "uuid, type and file_name are required");
            }
            if (!fileBelongsToCaller({ uuid: auth.uuid, company_uuid: auth.company_uuid }, pathUuid)) {
                return refuse(403, "You can only delete files that belong to your company");
            }

            if (isLibraryType(type)) {
                let dbName = String(auth?.db_name ?? "").trim();
                if (!dbName) {
                    const company = await Company.findOne({
                        where: { uuid: auth.company_uuid },
                        attributes: ["uuid", "db_name"],
                    });
                    dbName = String(company?.db_name ?? "").trim();
                }
                if (!dbName) {
                    return refuse(403, "Your company has no library to check this file against");
                }
                /* The row, or null for a file the library does not know. A failure to
                   ask is a refusal, not a pass: the whole point is to check. */
                let row: any = null;
                try {
                    const lookup = await TenantApiService.callTenantApi(
                        dbName,
                        "greeting/by-filename",
                        "POST",
                        { filename: fileName },
                        auth,
                    );
                    row = lookup?.data?.data?.result ?? null;
                } catch (lookupError: any) {
                    console.error("media delete: could not read the library row:", lookupError?.message || lookupError);
                    return refuse(503, "Could not check who owns this recording. Try again.");
                }
                const decision = libraryDeleteDecision({ uuid: auth.uuid, role: auth.role }, row);
                if (!decision.allowed) {
                    return refuse(403, decision.reason);
                }
            } else if (!isAdminRole(auth.role)) {
                return refuse(403, `Only an admin can delete ${type} files`);
            }

            const mediaApiResponse = await MediaApiService.callMediaApi(
                "delete",
                "DELETE",
                requestData, // Data if it's a POST request
            );

            return response.status(200).json(mediaApiResponse.data);
        } catch (error: any) {
            if (error instanceof MediaApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service,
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

    public getBucketSize = async (request: Request, response: Response): Promise<any> => {
        try {
            const requestData: any = request.body;
            const mediaApiResponse = await MediaApiService.callMediaApi(
                "get-bucket-size",
                "POST",
                requestData, // Data if it's a POST request
            );

            return response.status(200).json(mediaApiResponse.data);
        } catch (error: any) {
            if (error instanceof MediaApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service,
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
}
