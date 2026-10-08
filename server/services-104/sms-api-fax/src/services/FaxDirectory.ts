import { sequelize } from "@/config/database_sql";
import { QueryTypes } from "sequelize";

export interface FaxNumberOwner {
    companyUuid: string;
    userUuid: string | null;
}

export type FaxNumberLookup = (digits: string) => Promise<FaxNumberOwner | null>;

/**
 * Who a fax number belongs to right now, from the numbers table default-api
 * owns. This service keeps no copy: an assignment changed in the portal has to
 * take effect on the next request, not whenever a cache expires.
 */
export const lookupFaxNumber: FaxNumberLookup = async (digits) => {
    if (!digits) return null;
    const rows = await sequelize.query<{ company_uuid: string; user_uuid: string | null }>(
        `SELECT company_uuid, user_uuid
           FROM did_numbers
          WHERE did_number IN (:withPlus, :plain)
            AND is_fax_enabled = 1
            AND deleted_at IS NULL
          LIMIT 1`,
        { replacements: { withPlus: `+${digits}`, plain: digits }, type: QueryTypes.SELECT },
    );
    const row = rows[0];
    if (!row) return null;
    return {
        companyUuid: String(row.company_uuid ?? "").trim(),
        userUuid: String(row.user_uuid ?? "").trim() || null,
    };
};
