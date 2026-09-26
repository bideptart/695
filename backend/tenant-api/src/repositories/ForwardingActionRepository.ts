import getSequelizeInstance from "@/config/database";
import { Department } from "@/models/DepartmentModel";
import { initIvrModel } from "@/models/IvrModel";
import { Sequelize } from "sequelize";

export class ForwardingActionRepository {

    private static siteFilter = (sequelizeInstance: Sequelize, siteUuid: string) => {
        const escapedSiteUuid = sequelizeInstance.escape(siteUuid);

        return Sequelize.literal(
            `(site = ${escapedSiteUuid} OR JSON_UNQUOTE(JSON_EXTRACT(CASE WHEN JSON_VALID(site) THEN site ELSE '{}' END, '$.value')) = ${escapedSiteUuid})`,
        );
    };

    static forwardingActionList = async (tenantDbName, request, authUser): Promise<any> => {
        try {
            const sequelizeInstance = getSequelizeInstance(tenantDbName);
            const { limit = 100, page = 1, sort, site_uuid, type } = request;

            const offset = (page - 1) * limit;
            let where: any = {};
            let queryObject: any;
            let responseData: any = { count: 0, rows: [] };

            queryObject = { where, limit, offset, order: [[sort?.key ?? "created_at", sort?.desc ?? "desc"]] };
            if (type == 'DEPARTMENT') {
                const DepartmentModel = Department(sequelizeInstance);
                queryObject.where = {
                    site: ForwardingActionRepository.siteFilter(sequelizeInstance, site_uuid),
                };
                const { count, rows } = await DepartmentModel.findAndCountAll(queryObject);
                responseData.count = count;
                responseData.rows = rows;
            } else if (type == 'IVR') {
                const IvrModel = initIvrModel(sequelizeInstance);
                queryObject.where = {
                    site: ForwardingActionRepository.siteFilter(sequelizeInstance, site_uuid),
                };
                const { count, rows } = await IvrModel.findAndCountAll(queryObject);
                responseData.count = count;
                responseData.rows = rows;
            }

            const totalPages = Math.ceil(responseData?.count / limit);

            return {
                limit,
                currentPage: page,
                totalItems: responseData?.count,
                totalPages,
                rows: responseData?.rows,
            };
        } catch (error) {
            console.error("Error fetching users:", error);
            throw new Error(`Failed to fetch info. ${error?.message}`);
        }
    }

    static upsert = async (tenantDbName, request, authUser): Promise<any> => {
        try {
            const sequelizeInstance = getSequelizeInstance(tenantDbName);
            const DepartmentModel = Department(sequelizeInstance);

            const { uuid = null, name, members, manager, description, caller_id, timeout, forward_call_actions, site } = request;
            let model = null;
            if (uuid) {
                await DepartmentModel.update({ name, members, manager, description, forward_call_actions, caller_id, site }, { where: { uuid } });
                model = await DepartmentModel.findOne({
                    where: {
                        uuid
                    }
                })
            } else {
                model = await DepartmentModel.create({ name, members, manager, created_by: authUser?.userUuid ?? "", description, forward_call_actions, caller_id, site });
            }
            return model;
        } catch (error) {
            if (error.name === "SequelizeUniqueConstraintError") {
                // Handle Sequelize unique constraint errors
                const uniqueField = error.errors?.[0]?.path; // Field causing the error
                const errorMessage = uniqueField
                    ? `${uniqueField} must be unique.`
                    : "A unique constraint error occurred.";
                throw new Error(errorMessage);
            }
            console.error("Error fetching users:", error);
            throw new Error(`Failed to fetch info. ${error?.message}`);
        }
    }

    static remove = async (tenantDbName, uuid): Promise<any> => {
        try {
            const sequelizeInstance = getSequelizeInstance(tenantDbName);
            // Initialize the CallsHistory model
            const handlingModel = Department(sequelizeInstance);

            let response = await handlingModel.destroy({
                where: { uuid },
            });
            return response;
        } catch (error) {
            console.error("Error fetching users:", error);
            throw new Error(`Failed to fetch info. ${error?.message}`);
        }
    }

    static info = async (tenantDbName, uuid): Promise<any> => {
        try {
            const sequelizeInstance = getSequelizeInstance(tenantDbName);
            // Initialize the CallsHistory model
            const DepartmentModel = Department(sequelizeInstance);

            let response = await DepartmentModel.findOne({ where: { uuid } });
            return { response };
        } catch (error) {
            console.error("Error fetching users:", error);
            throw new Error(`Failed to fetch info. ${error?.message}`);
        }
    }
}
