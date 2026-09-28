import { Optional } from "sequelize";

export interface IDeviceSecurityAttributes {
    id?: number;
    uuid?: string | null;
    company_uuid: string | null;
    user_uuid: string | null;
    domain: string | null;
    extension: string | null;
    ip_address: string | null;
    user_agent: string | null;
    version: string | null;
    token: string | null;
    source: string | null;
    device_id: string | null;
    device_token: string | null;
    device_type: "A" | "I" | "W" | "D";
    device_token_voip: string | null;
    created_at: Date;
    updated_at: Date;
}

export interface DeviceSecurityAttributes extends Optional<IDeviceSecurityAttributes, | "id" | "uuid" | "created_at" | "updated_at"> { }