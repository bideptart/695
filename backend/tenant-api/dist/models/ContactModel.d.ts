import { Model, Sequelize } from "sequelize";
interface IContactModel {
    id: number;
    uuid: string;
    user_uuid: string;
    name: string;
    email: string;
    phone: string;
    address: string;
    country: string;
    state: string;
    city: string;
    zip: string;
    profile: string;
    favourite: number;
    created_at: Date;
    updated_at: Date;
}
interface IContactInterfaceAttributes extends Omit<IContactModel, "id" | "uuid" | "address" | "country" | "state" | "city" | "zip" | "profile" | "favourite" | "created_at" | "updated_at"> {
}
declare class ContactModel extends Model<IContactModel, IContactInterfaceAttributes> implements IContactModel {
    id: number;
    uuid: string;
    user_uuid: string | null;
    name: string | null;
    email: string | null;
    phone: string | null;
    address: string | null;
    country: string | null;
    state: string | null;
    city: string | null;
    zip: string | null;
    profile: string | null;
    favourite: number;
    readonly created_at: Date;
    readonly updated_at: Date;
}
export declare const Contact: (sequelizeInstance: Sequelize) => typeof ContactModel;
export default Contact;
