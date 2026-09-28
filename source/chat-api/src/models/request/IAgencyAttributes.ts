import { Optional } from "sequelize";

export interface IAgencyAttributes {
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
}

export interface AgencyCreationAttributes extends Optional<IAgencyAttributes, | "id" | "created_at" | "updated_at"> { }
