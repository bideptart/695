import getSequelizeInstance from "@/config/database";
import { IvrFilesByFilenameRequest, IvrFilesCaller, IvrFilesDeleteRequest, IvrFilesListRequest, IvrFilesRequest, UpdateIvrFilesRequest } from "@/interfaces/requests/IvrFilesRequest";
import Greeting, { initGreetingModel } from "@/models/GreetingModel";
import { HttpException } from "@/exceptions/HttpException";
import { libraryDeleteDecision, normaliseLibraryType } from "@/helpers/mediaOwnership";
import { Op } from "sequelize";

export class IvrFilesRepository {
    static createGreeting = async (
        tenantDbName: string,
        tenantUserUuid: string,
        greetingData: IvrFilesRequest,
    ): Promise<Greeting | null> => {
        const sequelizeInstance = getSequelizeInstance(tenantDbName);
        const transaction = await sequelizeInstance.transaction();

        // Initialize the Model with appropriate Sequelize Instance
        const Greeting = initGreetingModel(sequelizeInstance);

        try {
            const newRingGroup = await Greeting.create(
                {
                    user_uuid: tenantUserUuid,
                    name: greetingData.name,
                    filename: greetingData.filename,
                    duration: greetingData.duration,
                    size: greetingData.size,
                    /* The client's choice when it is greeting / prompt / voicemail,
                       else "greeting". Never anything outside the library. */
                    type: normaliseLibraryType(greetingData?.type),
                    is_default: (greetingData?.is_default ?? false)
                },
                { transaction },
            );

            // Commit the transaction
            await transaction.commit();

            return newRingGroup;
        } catch (error) {
            // Rollback the transaction in case of any errors
            await transaction.rollback();
            console.error("Error creating Greeting: ", error);
            return null;
        }
    };

    static updateGreeting = async (
        tenantDbName: string,
        tenantUserUuid: string,
        greetingData: UpdateIvrFilesRequest,
    ): Promise<Greeting | null | boolean> => {
        const sequelizeInstance = getSequelizeInstance(tenantDbName);
        const transaction = await sequelizeInstance.transaction();

        // Initialize the Model with appropriate Sequelize Instance
        const Greeting = initGreetingModel(sequelizeInstance);

        try {
            const checkGreetingExist = await Greeting.findOne({
                where: {
                    uuid: greetingData?.greeting_uuid
                }
            });

            if (!checkGreetingExist) throw new HttpException(422, `Greeting does not exist`);

            await Greeting.update(
                {
                    name: greetingData?.name
                },
                {
                    where: {
                        uuid: greetingData?.greeting_uuid
                    }
                }
            )

            // Commit the transaction
            await transaction.commit();

            return true;
        } catch (error) {
            // Rollback the transaction in case of any errors
            await transaction.rollback();
            throw new HttpException(422, error.message);
        }
    };

    static greetingList = async (
        tenantDbName: string,
        tenantUserUuid: string,
        greetingData: IvrFilesListRequest,
    ): Promise<any | null> => {
        const page = greetingData.page || 1;
        const limit = greetingData.limit || 10;
        const sort = greetingData?.sort
            ? greetingData?.sort
            : { key: "created_at", desc: true };
        const sortBy = sort?.key || "created_at";
        const sortOrder = sort?.desc ? "DESC" : "ASC";
        const type = greetingData?.type ?? "all";
        const search = greetingData?.search ?? null;

        const where = {} as any;

        if (type != "all") {
            where.type = type;
        }

        if (search) {
            where.name = { [Op.like]: `%${search}%` };
        }

        const sequelizeInstance = getSequelizeInstance(tenantDbName);

        // Initialize the Model with appropriate Sequelize Instance
        const Greeting = initGreetingModel(sequelizeInstance);

        const { count, rows: greetings } = await Greeting.findAndCountAll({
            distinct: true,
            attributes: ["uuid", "user_uuid", "name", "filename", "duration", "size", "is_default", "type", "created_at",],
            where,
            limit,
            offset: (page - 1) * limit,
            order: [[sortBy, sortOrder]],
        });

        const totalPages = Math.ceil(count / limit);

        return {
            limit,
            currentPage: page,
            totalItems: count,
            totalPages,
            rows: greetings,
        };
    };

    /* The row for one file name, or null. The bucket key is
       `<company>/<folder>/<filename>` and `filename` is unique per upload, so this
       is how the file-delete route finds out who uploaded a file. */
    static findByFilename = async (
        tenantDbName: string,
        request: IvrFilesByFilenameRequest,
    ): Promise<Greeting | null> => {
        const filename = String(request?.filename ?? "").trim();
        if (!filename) return null;

        const sequelizeInstance = getSequelizeInstance(tenantDbName);
        const Greeting = initGreetingModel(sequelizeInstance);

        return Greeting.findOne({
            attributes: ["uuid", "user_uuid", "name", "filename", "type", "is_default", "created_at"],
            where: { filename },
        });
    };

    /**
     * Delete one row, if the caller may.
     *
     * The rule (helpers/mediaOwnership.ts): an admin may delete any recording in
     * the company; anyone else only what they uploaded; stock recordings never.
     * Returns the row that was removed so the caller can take the file down too.
     */
    static deleteGreeting = async (
        tenantDbName: string,
        caller: IvrFilesCaller,
        greetingData: IvrFilesDeleteRequest,
    ): Promise<any> => {
        const sequelizeInstance = getSequelizeInstance(tenantDbName);

        // Initialize the Model with appropriate Sequelize Instance
        const Greeting = initGreetingModel(sequelizeInstance);

        const row = await Greeting.findOne({
            attributes: ["uuid", "user_uuid", "name", "filename", "type", "is_default"],
            where: { uuid: greetingData?.uuid },
        });
        if (!row) {
            throw new HttpException(422, `No record found with the given UUID`);
        }

        const decision = libraryDeleteDecision(
            { uuid: caller?.user_uuid, role: caller?.role },
            { user_uuid: row.user_uuid, is_default: row.is_default },
        );
        if (!decision.allowed) {
            throw new HttpException(403, decision.reason);
        }

        const transaction = await sequelizeInstance.transaction();
        try {
            const deleted = await Greeting.destroy({
                where: { uuid: row.uuid },
                transaction,
            });
            if (deleted === 0) {
                throw new HttpException(422, `No record found with the given UUID`);
            }
            await transaction.commit();
            return {
                deleted,
                uuid: row.uuid,
                filename: row.filename,
                type: row.type,
                user_uuid: row.user_uuid,
            };
        } catch (error) {
            await transaction.rollback();
            if (error instanceof HttpException) throw error;
            throw new HttpException(422, `${error?.message}`);
        }
    };
}
