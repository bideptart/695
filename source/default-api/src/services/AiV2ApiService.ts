import { IAuth } from "@/interfaces/IRequest";
import axios, { AxiosRequestConfig, AxiosResponse } from "axios";

export class AiV2ApiError extends Error {
    service: string;
    data?: any;

    constructor(
        message: string,
        public statusCode: number,
        data?: any,
    ) {
        super(message);
        this.service = "AI_API_V2";
        this.name = "AiV2ApiError";
        this.data = data;
    }
}

const aiV2Api = axios.create();

function aiApiBaseUrl() {
    const explicitBaseUrl = String(process.env.AI_API_V2_BASE_URL || "").trim();

    if (explicitBaseUrl) {
        return explicitBaseUrl.replace(/\/+$/, "");
    }

    return `http://localhost:${process.env.AI_API_V2_PORT || 5190}`;
}

function buildUserHeaders(user?: IAuth | any) {
    const fullName = [user?.first_name, user?.last_name]
        .filter(Boolean)
        .join(" ")
        .trim();

    return {
        "X-Internal-Token": process.env.AI_API_INTERNAL_TOKEN || "",
        "X-DB-Name": user?.db_name || "",
        "X-User-uuid": user?.uuid || "",
        "X-User-company_uuid": user?.company_uuid || "",
        "X-User-site_uuid": user?.site_uuid || "",
        "X-User-website_uuid": user?.website_uuid || "",
        "X-User-extension": user?.extension || "",
        "X-User-role": user?.role || "",
        "X-User-caller_id": user?.caller_id || "",
        "X-User-name": fullName,
        "X-User-email": user?.email || "",
    };
}

export class AiV2ApiService {
    static callAiApi = async (
        endpoint: string,
        method: string = "POST",
        data?: any,
        user?: IAuth | any,
    ): Promise<AxiosResponse<any>> => {
        try {
            const normalizedEndpoint = String(endpoint || "").replace(/^\/+/, "");
            const config: AxiosRequestConfig = {
                method,
                url: `${aiApiBaseUrl()}/api/v2/${normalizedEndpoint}`,
                headers: buildUserHeaders(user),
                timeout: Number(process.env.AI_API_V2_TIMEOUT_MS || 30000),
                data: ["POST", "PATCH", "PUT", "DELETE"].includes(method)
                    ? data
                    : undefined,
            };

            const response = await aiV2Api(config);

            if (!response || !response.data) {
                throw new AiV2ApiError("No response from AI API v2.", 500);
            }

            return response;
        } catch (error: any) {
            if (error instanceof AiV2ApiError) {
                throw error;
            }

            if (error.response) {
                const responseData = error.response.data;
                const responseMessage =
                    responseData?.message ||
                    responseData?.error?.message ||
                    (typeof responseData === "string" ? responseData : "") ||
                    error.message ||
                    "AI API v2 request failed.";

                throw new AiV2ApiError(
                    responseMessage,
                    error.response.status,
                    responseData,
                );
            }

            if (error.request) {
                throw new AiV2ApiError(
                    error.message || "AI API v2 did not receive a response.",
                    500,
                );
            }

            throw new AiV2ApiError(
                `AI API v2 call failed: ${error.message}`,
                500,
            );
        }
    };
}
