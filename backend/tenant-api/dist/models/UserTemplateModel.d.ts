import { Model, Sequelize } from "sequelize";
interface IUserTemplateModel {
    id: number;
    uuid: string;
    name: string;
    settings: string;
    greetings: string;
    created_by: string;
    created_at: Date;
    updated_at: Date;
}
interface IUserTemplateInterfaceAttributes extends Omit<IUserTemplateModel, "id" | "uuid" | "created_at" | "updated_at"> {
}
declare class UserTemplateModel extends Model<IUserTemplateModel, IUserTemplateInterfaceAttributes> implements IUserTemplateModel {
    id: number;
    uuid: string;
    name: string | null;
    settings: string;
    greetings: string;
    created_by: string | null;
    readonly created_at: Date;
    readonly updated_at: Date;
}
export declare const UserTemplate: (sequelizeInstance: Sequelize) => typeof UserTemplateModel;
export default UserTemplate;
