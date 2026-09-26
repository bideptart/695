import getSequelizeInstance from "@/config/database";
import { User } from "@/globalRequest";
import { ICallHandling, ICallHandlingBody } from "@/interfaces/requests/ICallHandlingInterface";
import { CallHandling } from "@/models/CallHandlingModel";
import { Op } from "sequelize";

export class CallHandlingRepository {

    static list = async (tenantDbName: string, request: ICallHandling, authUser: User): Promise<any> => {
        try {
            const sequelizeInstance = getSequelizeInstance(tenantDbName);
            // Initialize the CallsHistory model
            const CallHandlingModel = CallHandling(sequelizeInstance);

            const { limit = 100, page = 1, sort, filter = [] } = request;

            const offset = (page - 1) * limit;

            const where = {
                created_by: authUser.userUuid
            };

            if (filter.length) {
                filter.forEach(({ key, value }: { key: string, value: string }): void => {
                    if (key === 'name') {
                        where[key] = { [Op.like]: `%${value}%` }
                    } else {
                        where[key] = value
                    }
                })
            }

            const queryObject: any = { where, limit, offset, order: [[sort?.key ?? "created_at", sort?.desc ?? "desc"]] };

            const { count, rows } = await CallHandlingModel.findAndCountAll(queryObject);
            const totalPages = Math.ceil(count / limit);

            return {
                limit,
                currentPage: page,
                totalItems: count,
                totalPages,
                rows,
            };
        } catch (error) {
            console.error("Error fetching users:", error);
            throw new Error(`Failed to fetch call_handling info. ${error?.message}`);
        }
    }

    static upsert = async (tenantDbName: string, request: ICallHandlingBody, authUser: User): Promise<any> => {
        try {
            const sequelizeInstance = getSequelizeInstance(tenantDbName);
            // Initialize the CallsHistory model
            const CallHandlingModel = CallHandling(sequelizeInstance);

            const { uuid = null, name, forward_call_actions } = request;
            let call_handling = null;
            if (uuid) {
                await CallHandlingModel.update({ name, forward_call_actions }, { where: { uuid } });
                return { uuid }
            } else {
                call_handling = await CallHandlingModel.create({ name, forward_call_actions, created_by: authUser?.userUuid ?? "" });
            }

            return call_handling;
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
            throw new Error(`Failed to fetch call_handling info. ${error?.message}`);
        }
    }

    static remove = async (tenantDbName: string, uuid: string): Promise<any> => {
        try {
            const sequelizeInstance = getSequelizeInstance(tenantDbName);
            // Initialize the CallsHistory model
            const handlingModel = CallHandling(sequelizeInstance);

            let response = await handlingModel.destroy({
                where: { uuid },
            });
            return response;
        } catch (error) {
            console.error("Error fetching users:", error);
            throw new Error(`Failed to fetch handling info. ${error?.message}`);
        }
    }

    static info = async (tenantDbName: string, uuid: string): Promise<any> => {
        try {
            const sequelizeInstance = getSequelizeInstance(tenantDbName);
            // Initialize the CallsHistory model
            const CallHandlingModel = CallHandling(sequelizeInstance);

            let response = await CallHandlingModel.findOne({ where: { uuid } });
            return { response };
        } catch (error) {
            console.error("Error fetching users:", error);
            throw new Error(`Failed to fetch call_handling info. ${error?.message}`);
        }
    }
}
