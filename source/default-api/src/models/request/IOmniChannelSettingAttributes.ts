import { Optional } from "sequelize";

export interface IOmniChannelSettingAttributes {
    id?: number;
    uuid?: string | null;
    company_uuid: string | null;
    site_uuid: string | null;
    user_uuid: string | null;
    channel_setting: string | null;
    created_at: Date;
    updated_at: Date;
}

export interface OmniChannelSettingAttributes extends Optional<IOmniChannelSettingAttributes, | "id" | "uuid" | "created_at" | "updated_at"> { }