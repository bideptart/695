import { Optional } from "sequelize";

export interface ICompanyLicense {
    id: number;
    uuid: string;
    user_uuid?: string | null;
    company_uuid: string;
    is_license_revoked: boolean;
    created_at: Date;
    updated_at: Date;
}

// Define the optional attributes for creating records
export interface CompanyLicenseCreationAttributes extends Optional<ICompanyLicense, "id" | "uuid" | "user_uuid" | "company_uuid" | "is_license_revoked" | "created_at" | "updated_at"> { }