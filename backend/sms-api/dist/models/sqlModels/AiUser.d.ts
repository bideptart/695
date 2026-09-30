import { Model } from "sequelize";
import { AiUserAttributes, IAiUser } from "./request/IAiUser";
declare class AIUser extends Model<IAiUser, AiUserAttributes> implements IAiUser {
    id: number;
    uuid: string | null;
    company_uuid: string | null;
    ai_user_id: string | null;
    api_key: string | null;
    readonly created_at: Date;
    readonly updated_at: Date;
}
export default AIUser;
