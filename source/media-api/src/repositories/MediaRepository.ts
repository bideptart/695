import secret from "@/config/secret";
import { HttpException } from "@/exceptions/HttpException";
import { getContentTypeByFileName } from "@/utils/commonUtils";
import {
    DeleteObjectCommand,
    GetObjectCommand,
    ListObjectsV2Command,
    PutObjectCommand,
    S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import path from "path";
import { v4 as uuidv4 } from "uuid";

/* Configure S3 Client for Wasabi */
const s3 = new S3Client({
    region: secret.WASABI_BUCKET_REGION,
    endpoint: secret.WASABI_ENDPOINT,
    credentials: {
        accessKeyId: secret.WASABI_KEYS,
        secretAccessKey: secret.WASABI_SECRETS,
    },
});

export class MediaRepository {
    public static async getUploadSignedUrl(requestData: any): Promise<object> {
        try {
            const subDir: string = requestData?.uuid;
            const type: string = requestData?.type;
            const extension: string = path.extname(requestData?.file_name);
            const mimeType = getContentTypeByFileName(requestData?.file_name);
            const fileName: string = type == "recording" || type == "call_screenshot_log" || type == "video_recording" ? `${requestData?.file_name}` : `${uuidv4()}${extension}`;
            const uploadMime = mimeType.split("/")[0];
            /** const filePath = type == "video_recording" ? `video_recordings/${subDir}/${type}/${fileName}` : `${subDir}/${type}/${fileName}`; **/
            const filePath = `${subDir}/${type}/${fileName}`;

            const mediaType = [
                "profile",
                "greeting",
                "voicemail",
                "recording",
                "company_logo",
                "resource",
                "sms_media",
                "support",
                "porting_doc",
                "call_screenshot_log",
                "contact",
                "chat",
                "video_recording",
                "prompt",
                "mms",
                "ai",
                "slider_image",
                "fax",
                "reports", /*MCM_REPORT_MAIL_V1 scheduled report CSVs: random name, read only through default-api's signed-in media route */
            ];

            if (mediaType.includes(type) === false) {
                throw new HttpException(422, `Invalid type`);
            }

            const uploadMimeAr = ["image", "audio", "video", "text", "application"];
            const recordingMimeAr = ["audio", "application"];
            if (uploadMimeAr.includes(uploadMime) === false) {
                throw new HttpException(422, `Invalid file type.`);
            }
            if (
                (type == "profile" && uploadMime != "image") ||
                (type == "company_logo" && uploadMime != "image") ||
                (type == "call_screenshot_log" && uploadMime != "image")
            ) {
                throw new HttpException(422, `Invalid image type`);
            }
            if (
                (type == "greeting" && uploadMime != "audio") ||
                (type == "voicemail" && uploadMime != "audio")
            ) {
                throw new HttpException(422, `Invalid audio type`);
            }
            if (
                type == "recording" &&
                recordingMimeAr.includes(uploadMime) === false
            ) {
                throw new HttpException(422, `Invalid audio or zip type`);
            }
            if (type === "ai" && extension.toLowerCase() !== ".pdf") {
                throw new HttpException(422, `AI files must be PDF`);
            }

            try {
                const command = new PutObjectCommand({
                    Bucket: secret.WASABI_BUCKET,
                    Key: filePath,
                });

                const url = await getSignedUrl(s3, command, { expiresIn: 3600 });

                const getBucketSize = await this.getBucketSize({
                    uuid: requestData?.uuid,
                });

                return { url, file_name: fileName, get_bucket_size: getBucketSize };
            } catch (error: any) {
                console.error("🚀 ~ MediaRepository ~ uploadFile ~ error ~ PutObjectCommand:", error);
                throw new HttpException(422, error?.message);
            }
        } catch (error: any) {
            console.error("🚀 ~ MediaRepository ~ uploadFile ~ error:", error);
            throw new HttpException(422, `${error?.message}`);
        }
    }

    public static async getPresignedUrl(requestData: any): Promise<any> {
        try {
            const { uuid, type, file_name } = requestData;

            if (
                uuid == undefined ||
                uuid == null ||
                uuid == "" ||
                uuid == "undefined"
            ) {
                throw new HttpException(422, `UUID not found`);
            }
            if (
                type == undefined ||
                type == null ||
                type == "" ||
                type == "undefined"
            ) {
                throw new HttpException(422, `Type not found`);
            }
            if (
                file_name == undefined ||
                file_name == null ||
                file_name == "" ||
                file_name == "undefined"
            ) {
                throw new HttpException(422, `File name not found`);
            }

            /** const filePath: string = type == "video_recording" ? `video_recordings/${uuid}/${type}/${file_name}` : `${uuid}/${type}/${file_name}`; **/
            const filePath: string = `${uuid}/${type}/${file_name}`;

            const command = new GetObjectCommand({
                Bucket: secret.WASABI_BUCKET,
                Key: filePath,
            });
            const url = await getSignedUrl(s3, command, { expiresIn: 3600 });

            return { url };
        } catch (error: any) {
            console.error("🚀 ~ MediaRepository ~ getPresignedUrl ~ error:", error);
            throw new HttpException(422, error?.message);
        }
    }

    public static async getDefaultPresignedUrl(requestData: any): Promise<any> {
        try {
            const { type, file_name } = requestData;

            if (
                type == undefined ||
                type == null ||
                type == "" ||
                type == "undefined"
            ) {
                throw new HttpException(422, `Type not found`);
            }
            if (
                file_name == undefined ||
                file_name == null ||
                file_name == "" ||
                file_name == "undefined"
            ) {
                throw new HttpException(422, `File name not found`);
            }

            const filePath: string = `default/${type}/${file_name}`;

            const command = new GetObjectCommand({
                Bucket: secret.WASABI_BUCKET,
                Key: filePath,
            });
            const url = await getSignedUrl(s3, command, { expiresIn: 3600 });
            return { url };
        } catch (error: any) {
            console.error("🚀 ~ MediaRepository ~ getDefaultPresignedUrl ~ error:", error);
            throw new HttpException(422, error?.message);
        }
    }

    public static async deleteFile(requestedData: any): Promise<object> {
        try {
            const { uuid, type, file_name } = requestedData;
            const filePath = `${uuid}/${type}/${file_name}`;
            const command = new DeleteObjectCommand({
                Bucket: secret.WASABI_BUCKET,
                Key: filePath,
            });

            return await s3.send(command);
        } catch (error: any) {
            console.error("🚀 ~ MediaRepository ~ deleteFile ~ error:", error);
            throw new HttpException(422, error?.message);
        }
    }

    public static async getBucketSize(requestedData: any): Promise<object> {
        try {
            const { uuid, type } = requestedData;

            /* prefix to calculate size only for a specific folder */
            const prefix = uuid && type ? `${uuid}/${type}/` : uuid;

            let continuationToken: string | undefined = undefined;
            let totalSize = 0;
            let totalObjects = 0;

            do {
                const command = new ListObjectsV2Command({
                    Bucket: secret.WASABI_BUCKET,
                    Prefix: prefix,
                    ContinuationToken: continuationToken,
                });

                const response = await s3.send(command);

                if (response.Contents) {
                    response.Contents.forEach((obj) => {
                        totalSize += obj.Size ?? 0;
                        totalObjects++;
                    });
                }

                continuationToken = response.NextContinuationToken;
            } while (continuationToken);

            return {
                total_objects: totalObjects,
                total_size_bytes: totalSize,
                total_size_mb: (totalSize / (1024 * 1024)).toFixed(2),
                total_size_gb: (totalSize / (1024 * 1024 * 1024)).toFixed(2),
            };
        } catch (error: any) {
            console.error("🚀 ~ MediaRepository ~ getBucketSize ~ error:", error);
            throw new HttpException(422, error?.message);
        }
    }
}
