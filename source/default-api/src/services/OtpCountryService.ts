import Country from "@/models/Country";
import { SecurityAlertApiService } from "@/services/SecurityAlertApiService";

let otpCountryBootstrapPromise: Promise<any> | null = null;
let otpCountryBootstrapCompleted = false;

const createServiceError = (
    message: string,
    statusCode = 422,
): Error & { statusCode: number } => {
    const error = new Error(message) as Error & { statusCode: number };
    error.statusCode = statusCode;
    return error;
};

const normalizeOtpCountry = (value?: unknown): string | null => {
    if (typeof value !== "string") {
        return null;
    }

    const trimmed = value.trim().toUpperCase();

    if (!trimmed) {
        return null;
    }

    return trimmed === "UK" ? "GB" : trimmed;
};

export class OtpCountryService {
    public static normalizeCountry(...values: unknown[]): string | null {
        for (const value of values) {
            const normalizedValue = normalizeOtpCountry(value);

            if (normalizedValue) {
                return normalizedValue;
            }
        }

        return null;
    }

    public static async ensureSeeded(force = false): Promise<any> {
        if (otpCountryBootstrapCompleted && !force) {
            return true;
        }

        if (otpCountryBootstrapPromise && !force) {
            return otpCountryBootstrapPromise;
        }

        otpCountryBootstrapPromise = (async () => {
            try {
                const countries = await Country.findAll({
                    attributes: [
                        "id",
                        "countrycode",
                        "alpha2code",
                        "countryprefix",
                        "currency",
                        "countryname",
                    ],
                    order: [["countryname", "ASC"]],
                    raw: true,
                });

                if (!countries?.length) {
                    throw createServiceError("No countries found for OTP bootstrap");
                }

                const result = await SecurityAlertApiService.bootstrapOtpCountries({
                    countries: countries.map((country: any) => ({
                        source_id: country?.id,
                        countrycode: country?.countrycode || null,
                        alpha2code: country?.alpha2code || null,
                        countryprefix: country?.countryprefix || null,
                        currency: country?.currency || null,
                        countryname: country?.countryname || null,
                    })),
                });

                otpCountryBootstrapCompleted = true;
                return result;
            } catch (error) {
                otpCountryBootstrapCompleted = false;
                throw error;
            } finally {
                otpCountryBootstrapPromise = null;
            }
        })();

        return otpCountryBootstrapPromise;
    }

    public static async listCountries(): Promise<any> {
        await this.ensureSeeded();
        return SecurityAlertApiService.listOtpCountries();
    }

    public static async saveCountries(
        requestData: any,
        actorUuid?: string | null,
    ): Promise<any> {
        await this.ensureSeeded();

        return SecurityAlertApiService.saveOtpCountries({
            ...requestData,
            actor_uuid: actorUuid || null,
        });
    }

    public static async checkCountry(country: unknown): Promise<any> {
        const normalizedCountry = this.normalizeCountry(country);

        if (!normalizedCountry) {
            throw createServiceError("Country is required");
        }

        await this.ensureSeeded();

        return SecurityAlertApiService.checkOtpCountry({
            country: normalizedCountry,
        });
    }

    public static async assertCountryAllowed(
        ...values: unknown[]
    ): Promise<any> {
        const normalizedCountry = this.normalizeCountry(...values);

        if (!normalizedCountry) {
            throw createServiceError("Country is required");
        }

        const result = await this.checkCountry(normalizedCountry);

        if (!result?.allowed) {
            throw createServiceError(
                result?.message || "OTP service is not available for this country",
            );
        }

        return result;
    }
}
