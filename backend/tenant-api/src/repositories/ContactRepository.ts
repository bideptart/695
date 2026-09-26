import getSequelizeInstance from "@/config/database";
import { User } from "@/globalRequest";
import { IContact, IContactBody } from "@/interfaces/requests/IContactInterface";
import { Contact } from "@/models/ContactModel";

export class ContactRepository {
    static list = async (tenantDbName: string, request: IContact, authUser: User): Promise<any> => {
        try {
            const sequelizeInstance = getSequelizeInstance(tenantDbName);
            // Initialize the CallsHistory model
            const ContactModel = Contact(sequelizeInstance);

            const { limit = 100, page = 1, sort = request?.sort ? request?.sort : { key: "created_at", desc: true } } = request;
            const sortBy = sort?.key || "created_at";
            const sortOrder = sort?.desc ? "DESC" : "ASC";

            const offset = (page - 1) * limit;

            const where = {
                user_uuid: authUser.userUuid
            };

            const queryObject: any = { where, limit, offset, order: [[sortBy, sortOrder]] };

            const { count, rows } = await ContactModel.findAndCountAll(queryObject);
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
            throw new Error(`Failed to fetch contact info. ${error?.message}`);
        }
    }

    static bulkUpsert = async (tenantDbName: string, request: IContactBody, authUser: User): Promise<any> => {
        try {
            const sequelizeInstance = getSequelizeInstance(tenantDbName);
            // Initialize the CallsHistory model
            const ContactModel = Contact(sequelizeInstance);

            const { uuid = null, name, user_uuid, email, phone, address, country, state, city, zip, profile } = request;
            let contact = null;
            if (uuid) {
                contact = await ContactModel.update({ name, user_uuid, email, phone: phone.replace("+", ""), address, country, state, city, zip, profile }, { where: { uuid } });
            } else {
                contact = await ContactModel.create(request);
            }
            return contact;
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
            throw new Error(`Failed to fetch contact info. ${error?.message}`);
        }
    }

    static upsert = async (tenantDbName: string, request: IContactBody, authUser: User): Promise<any> => {
        try {
            const sequelizeInstance = getSequelizeInstance(tenantDbName);
            // Initialize the CallsHistory model
            const ContactModel = Contact(sequelizeInstance);

            const { uuid = null, name, user_uuid, email, phone, address, country, state, city, zip, profile } = request;
            let contact = null;
            if (uuid) {
                contact = await ContactModel.update({ name, user_uuid, email, phone: phone.replace("+", ""), address, country, state, city, zip, profile }, { where: { uuid } });
            } else {
                contact = await ContactModel.create(request);
            }
            return contact;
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
            throw new Error(`Failed to fetch contact info. ${error?.message}`);
        }
    }

    static remove = async (tenantDbName: string, uuid: string): Promise<any> => {
        try {
            const sequelizeInstance = getSequelizeInstance(tenantDbName);
            // Initialize the CallsHistory model
            const ContactModel = Contact(sequelizeInstance);

            let response = await ContactModel.destroy({
                where: { uuid },
            });
            return response;
        } catch (error) {
            console.error("Error fetching users:", error);
            throw new Error(`Failed to fetch contact info. ${error?.message}`);
        }
    }

    static markFav = async (tenantDbName: string, uuid: string): Promise<any> => {
        try {
            const sequelizeInstance = getSequelizeInstance(tenantDbName);
            // Initialize the CallsHistory model
            const ContactModel = Contact(sequelizeInstance);

            let response = await ContactModel.findOne({ where: { uuid } })
            if (response) {
                response.favourite = response.favourite === 0 ? 1 : 0;
                await response.save();
            }
            return response;
        } catch (error) {
            console.error("Error fetching users:", error);
            throw new Error(`Failed to fetch contact info. ${error?.message}`);
        }
    }
    static info = async (tenantDbName: string, phone: string): Promise<any> => {
        try {
            const sequelizeInstance = getSequelizeInstance(tenantDbName);
            // Initialize the CallsHistory model
            const ContactModel = Contact(sequelizeInstance);

            let response = await ContactModel.findOne({ where: { phone: phone.replace("+", "") } });
            return { name: response.name, profile: response.profile };
        } catch (error) {
            console.error("Error fetching users:", error);
            throw new Error(`Failed to fetch contact info. ${error?.message}`);
        }
    }
}
