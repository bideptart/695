export type PhoneNumberType = "local" | "toll_free" | "mobile" | "national";

export interface IDidProviderRequest {
    country_code: string;
    number_type: PhoneNumberType;
    national_destination_code?: number | null;
    state?: string | null;
    locality?: string | null;
    administrative_area?: string | null;
    rate_center?: string | null;
    did_filter_type?: string | null;
}

export interface IFaxDidPurchaseRequest {
    did_number: string;
    country_name: string;
    country_iso: string;
    package_uuid: string;
    city?: string | null;
    state?: string | null;
    did_type?: string | null;
    features?: string[];
    reservation_id?: string | null;
}
