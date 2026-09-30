import { Model } from "sequelize";
import { AgencyCreationAttributes, IAgencyAttributes } from "./request/IAgencyAttributes";
declare class Agency extends Model<IAgencyAttributes, AgencyCreationAttributes> implements IAgencyAttributes {
    id: number;
    tenant_uuid: string | null;
    agency_id: string | null;
    invited_agency_id: string | null;
    tenant_name: string | null;
    tenant_unique_name: string | null;
    agency_name: string | null;
    email: string | null;
    phone: string | null;
    db_name: string | null;
    is_direct_agency: number | null;
    readonly created_at: Date;
    readonly updated_at: Date;
    toJSON(): {
        id: number;
        tenant_uuid: string | null;
        agency_id: string | null;
        invited_agency_id: string | null;
        tenant_name: string | null;
        tenant_unique_name: string | null;
        agency_name: string | null;
        email: string | null;
        phone: string | null;
        db_name: string | null;
        is_direct_agency: number | null;
        created_at: Date;
        updated_at: Date;
    };
}
export default Agency;
