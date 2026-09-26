import getSequelizeInstance, { getSequelizeInstanceCache } from "@/config/database";
import { User } from "@/globalRequest";
import { CallHistoryModel } from "@/models/CallHistoryOld";
import { Department } from "@/models/DepartmentModel";
import { col, fn, literal, Op } from "sequelize";

export class UserRepository {
    static userInvolvement = async (tenantDbName, request, authUser): Promise<any> => {
        try {
            const sequelizeInstance = getSequelizeInstance(tenantDbName);

            // Initialize the CallsHistory model
            const DepartmentModel = Department(sequelizeInstance);

            const { limit = 100, page = 1, sort, filter = [], search } = request;

            const offset = (page - 1) * limit;

            // if (filter.length) {
            //     filter.forEach(({ key, value }: { key: string, value: string }): void => {
            //         if (key === 'name') {
            //             where[key] = { [Op.like]: `%${value}%` }
            //         } else {
            //             where[key] = value
            //         }
            //     })
            // }
            let where: any = {
                [Op.or]: [
                    literal(`JSON_CONTAINS(members, JSON_OBJECT('user_uuid', '${authUser.userUuid}'))`),
                    literal(`JSON_EXTRACT(manager, '$.user_uuid') = '${authUser.userUuid}'`)
                ]
            };

            if (search) {
                where = {
                    ...where,
                    name: { [Op.like]: `%${search}%` }
                };
            }

            const queryObject: any = {
                where: where,
                attributes: ['uuid', 'manager', 'members', 'name', 'description', 'extension', 'site'],
                limit,
                offset,
                order: [[sort?.key ?? 'created_at', sort?.desc ?? 'desc']],
            };


            const { count, rows } = await DepartmentModel.findAndCountAll(queryObject);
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
            throw new Error(`Failed to fetch info. ${error?.message}`);
        }
    }

    static tenantCompanyList = async (tenantDbs): Promise<any> => {
        try {
            const results = await Promise.all(
                tenantDbs.map(async (dbName) => {
                    const sequelizeInstance = getSequelizeInstanceCache(dbName);
                    const CallHistory = CallHistoryModel(sequelizeInstance);

                    const record = await CallHistory.findOne({
                        attributes: ['accountcode']
                    });

                    return {
                        dbName,
                        company_uuid: record?.accountcode || null,
                        hasCalls: !!record
                    };
                })
            );

            return results;



        } catch (error) {
            console.error("Error fetching tenant company list:", error);
            throw new Error(`Failed to fetch tenant company list. ${error?.message}`);
        }
    }
}
