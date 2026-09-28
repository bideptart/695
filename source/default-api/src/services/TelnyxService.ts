import { IDidProviderRequest, IFaxDidPurchaseRequest } from "@/interfaces/IDidProvider";
import CommonHelper from "@/helpers/CommonHelper";
import { sleep } from "@/utils/commonUtils";
import Telnyx from "telnyx";

class TelnyxSearchError extends Error {
    public readonly status: number;

    constructor(status: number, message: string) {
        super(message);
        this.name = "TelnyxSearchError";
        this.status = status;
    }
}

export class TelnyxService {
    private static readonly AVAILABLE_NUMBER_SEARCH_RETRY_ATTEMPTS = 3;
    private static readonly AVAILABLE_NUMBER_SEARCH_RETRY_BASE_DELAY_MS = 400;
    private static readonly AVAILABLE_NUMBER_SEARCH_RETRY_MAX_DELAY_MS = 1600;

    public static async reserveFaxDidNumber(didNumber: string, company_uuid: string, user_uuid: string): Promise<any> {
        try {
            const telnyxDetails = await CommonHelper.getTelnyxDetails(company_uuid);
            const apiKey = String(telnyxDetails?.telnyx_api_key ?? "").trim();
            if (!apiKey) {
                throw new TelnyxSearchError(422, "Fax configuration not found for company.");
            }

            const client = new Telnyx({ apiKey });
            const reservation = await client.numberReservations.create({
                phone_numbers: [{ phone_number: didNumber }],
                customer_reference: user_uuid,
            });

            if (!reservation?.data?.id) {
                throw new TelnyxSearchError(502, "Service did not return a reservation id.");
            }

            return reservation.data;
        } catch (error: any) {
            if (error instanceof TelnyxSearchError) {
                throw error;
            }

            const providerError = error?.raw?.errors?.[0] || error?.rawErrors?.[0] || error?.errors?.[0];
            const status = this.getProviderStatusCode(error) || 502;
            throw new TelnyxSearchError(status, providerError?.detail || "Service reservation failed.");
        }
    }

    public static async availableDidNumbers(requestData: IDidProviderRequest, company_uuid: string): Promise<any[]> {
        try {
            const telnyxDetails = await CommonHelper.getTelnyxDetails(company_uuid);
            const telnyxApiKey = String(telnyxDetails?.telnyx_api_key ?? "").trim();
            if (!telnyxApiKey) {
                throw new TelnyxSearchError(422, "Service configuration error. Please contact support.");
            }

            const client = new Telnyx({ apiKey: telnyxApiKey });
            const didFilter = String(requestData?.did_filter_type ?? "").trim().toLowerCase();
            const filters: Record<string, unknown> = {
                country_code: String(requestData.country_code).trim().toUpperCase(),
                phone_number_type: String(requestData.number_type).trim().toLowerCase(),
                best_effort: true,
                exclude_held_numbers: true,
                quickship: true,
                reservable: true,
                limit: 20,
                features: didFilter === "fax" ? ["fax"] : ["sms", "mms", "voice", "emergency"],
            };

            if (requestData.locality) {
                filters.locality = requestData.locality;
            }
            if (requestData.administrative_area && requestData.rate_center) {
                filters.administrative_area = requestData.administrative_area;
                filters.rate_center = requestData.rate_center;
            }
            if (requestData.national_destination_code) {
                filters.national_destination_code = requestData.national_destination_code;
            }
            if (requestData.state) {
                filters.administrative_area = requestData.state;
            }

            let response: any;
            try {
                response = await this.listAvailablePhoneNumbersWithRetry(client, filters);
            } catch (searchError: any) {
                const hasDetailedLocationFilters = Boolean(
                    requestData.locality
                    || requestData.national_destination_code
                    || (requestData.administrative_area && requestData.rate_center),
                );
                if (!hasDetailedLocationFilters || !this.isRetryableAvailableNumberSearchError(searchError)) {
                    throw searchError;
                }

                const relaxedFilters = { ...filters };
                delete relaxedFilters.locality;
                delete relaxedFilters.national_destination_code;
                delete relaxedFilters.rate_center;
                delete relaxedFilters.administrative_area;
                if (requestData.state) {
                    relaxedFilters.administrative_area = requestData.state;
                }
                response = await this.listAvailablePhoneNumbersWithRetry(client, relaxedFilters);
            }

            if (!Array.isArray(response?.data)) {
                return [];
            }

            return response.data.map(({ cost_information, ...rest }: any) => ({
                ...rest,
                features: (rest.features ?? [])
                    .map((feature: any) => typeof feature === "string" ? feature : feature?.name)
                    .filter(Boolean)
                    .filter((name: string) => didFilter === "fax" ? name === "fax" : name !== "fax"),
            }));
        } catch (error: any) {
            throw this.toSearchError(error);
        }
    }

    public static async buyFaxDidNumber(requestData: IFaxDidPurchaseRequest, company_uuid: string): Promise<any> {
        const telnyxDetails = await CommonHelper.getTelnyxDetails(company_uuid);
        const apiKey = String(telnyxDetails?.telnyx_api_key ?? "").trim();
        const connectionId = String(telnyxDetails?.telnyx_fax_connection_id ?? "").trim();

        if (!apiKey || !connectionId) {
            throw new TelnyxSearchError(422, "Fax configuration not found for company.");
        }

        const client = new Telnyx({ apiKey });
        const reservationId = String(requestData.reservation_id ?? "").trim();

        if (reservationId) {
            const reservationResponse = await client.numberReservations.retrieve(reservationId);
            const reservation = reservationResponse?.data;
            const reservedNumber = reservation?.phone_numbers?.find(
                (item: any) => item?.phone_number === requestData.did_number,
            );
            const expiresAt = Date.parse(String(reservedNumber?.expired_at ?? ""));
            const inactiveStatuses = ["expired", "failed", "released", "unavailable", "canceled", "cancelled"];
            const status = String(reservedNumber?.status ?? reservation?.status ?? "").toLowerCase();

            if (!reservation?.id || !reservedNumber || inactiveStatuses.includes(status) || (Number.isFinite(expiresAt) && expiresAt <= Date.now())) {
                throw new TelnyxSearchError(410, "The reserved number is no longer available. Please reserve it again.");
            }
        }

        const order = await client.numberOrders.create({
            phone_numbers: [{ phone_number: requestData.did_number }],
            connection_id: connectionId,
            customer_reference: `company_uuid_${company_uuid}`,
        });

        if (!order?.data?.id) {
            throw new TelnyxSearchError(502, "Fax did not return an order id.");
        }

        return order.data;
    }

    public static async releaseFaxDidNumber(phoneNumberId: string, company_uuid: string): Promise<void> {
        const telnyxDetails = await CommonHelper.getTelnyxDetails(company_uuid);
        const apiKey = String(telnyxDetails?.telnyx_api_key ?? "").trim();
        const resolvedPhoneNumberId = String(phoneNumberId ?? "").trim();

        if (!apiKey || !resolvedPhoneNumberId) {
            return;
        }

        const client = new Telnyx({ apiKey });
        await client.phoneNumbers.delete(resolvedPhoneNumberId);
    }

    private static extractTelnyxErrorCode(error: any): string | undefined {
        const firstProviderError = error?.rawErrors?.[0] || error?.errors?.[0] || error?.response?.data?.errors?.[0] || null;
        const rawMessage = String(error?.message ?? "").trim();
        const serializedError = String(error?.raw ?? "").trim();
        const hasProviderCode = `${rawMessage} ${serializedError}`.includes("10007");

        return String(firstProviderError?.code ?? error?.code ?? (hasProviderCode ? "10007" : "")).trim() || undefined;
    }

    private static getProviderStatusCode(error: any): number {
        return Number(error?.response?.status ?? error?.statusCode ?? error?.status ?? 0);
    }

    private static isRetryableAvailableNumberSearchError(error: any): boolean {
        const statusCode = this.getProviderStatusCode(error);
        const providerErrorCode = this.extractTelnyxErrorCode(error);
        const networkCode = String(error?.code ?? "").trim().toUpperCase();
        const retryableNetworkCodes = new Set([
            "ENOTFOUND",
            "ETIMEDOUT",
            "ECONNREFUSED",
            "ECONNRESET",
            "EAI_AGAIN",
        ]);

        return providerErrorCode === "10007" || statusCode === 429 || statusCode >= 500 || retryableNetworkCodes.has(networkCode);
    }

    private static async listAvailablePhoneNumbersWithRetry(client: Telnyx, filters: Record<string, unknown>): Promise<any> {
        let lastError: any = null;

        for (let attempt = 1; attempt <= this.AVAILABLE_NUMBER_SEARCH_RETRY_ATTEMPTS; attempt++) {
            try {
                return await client.availablePhoneNumbers.list({
                    filter: filters,
                } as any);
            } catch (error: any) {
                console.error("Telnyx available-number search failed:", {
                    type: error?.rawType ?? error?.type ?? error?.name,
                    status: this.getProviderStatusCode(error),
                    code: this.extractTelnyxErrorCode(error),
                    message: String(error?.message ?? "").trim(),
                    provider_errors:
                        error?.rawErrors ??
                        error?.response?.data?.errors ??
                        null,
                });
                lastError = error;
                if (
                    !this.isRetryableAvailableNumberSearchError(error)
                    || attempt === this.AVAILABLE_NUMBER_SEARCH_RETRY_ATTEMPTS
                ) {
                    break;
                }

                const retryDelay = Math.min(
                    this.AVAILABLE_NUMBER_SEARCH_RETRY_BASE_DELAY_MS * Math.pow(2, Math.max(attempt - 1, 0)),
                    this.AVAILABLE_NUMBER_SEARCH_RETRY_MAX_DELAY_MS,
                );
                await sleep(retryDelay);
            }
        }

        throw lastError;
    }

    private static toSearchError(error: any): TelnyxSearchError {
        if (error instanceof TelnyxSearchError) {
            return error;
        }

        const telnyxErrorType = String(error?.rawType ?? error?.type ?? error?.name ?? "");
        const providerErrorCode = this.extractTelnyxErrorCode(error);
        const networkCode = String(error?.code ?? "").toUpperCase();
        let statusCode = this.getProviderStatusCode(error) || 500;
        let message = "An unexpected error occurred. Please try again.";

        if (["AuthenticationError", "TelnyxAuthenticationError"].includes(telnyxErrorType) || statusCode === 401 || statusCode === 403) {
            message = "Service configuration error. Please contact support.";
            statusCode = statusCode === 403 ? 403 : 422;
        } else if (telnyxErrorType === "RateLimitError" || statusCode === 429) {
            message = "The system is busy. Please try your search again in a moment.";
            statusCode = 429;
        } else if (["ENOTFOUND", "ETIMEDOUT", "ECONNREFUSED", "ECONNRESET", "EAI_AGAIN"].includes(networkCode)) {
            message = "Connection to provider lost. Please try again later.";
            statusCode = 503;
        } else if (providerErrorCode === "10007" || statusCode >= 500) {
            message = "Number search service is temporarily unavailable. Please try again shortly.";
            statusCode = 503;
        } else if (telnyxErrorType === "InvalidRequestError" || statusCode === 400 || statusCode === 422) {
            message = "Invalid search criteria. Please check your filters.";
            statusCode = statusCode === 400 ? 400 : 422;
        }

        return new TelnyxSearchError(statusCode, message);
    }
}
