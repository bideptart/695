import { Model } from "sequelize";
import { IOmniChannel, OmniChannelAttributes } from "../request/IOmniChannel";
declare class OmaniChannel extends Model<OmniChannelAttributes> implements IOmniChannel {
    id: number;
    uuid: string | null;
    company_uuid: string | null;
    site_uuid: string | null;
    user_uuid: string | null;
    created_by: string;
    name: string | null;
    username: string | null;
    omni_number: string | null;
    type: string | null;
    number_app_id: string | null;
    token: string | null;
    channel_members: JSON;
    created_at: Date;
    updated_at: Date;
}
export default OmaniChannel;
