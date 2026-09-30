import { Model, Sequelize } from "sequelize";
interface IDepartmentModel {
    id: number;
    uuid: string;
    site: string;
    name: string;
    members: any;
    manager: any;
    description: string;
    extension?: string;
    caller_id: string | null;
    forward_call_actions: JSON | null;
    missed_call_sms_settings: string | null;
    created_by: string;
    created_at: Date;
    updated_at: Date;
}
interface IDepartmentInterfaceAttributes extends Omit<IDepartmentModel, "id" | "uuid" | "created_at" | "missed_call_sms_settings" | "updated_at"> {
}
declare class DepartmentModel extends Model<IDepartmentModel, IDepartmentInterfaceAttributes> implements IDepartmentModel {
    id: number;
    uuid: string;
    site: string;
    name: string | null;
    members: any;
    manager: any;
    description: string;
    caller_id: string | null;
    extension: string;
    forward_call_actions: JSON | null;
    missed_call_sms_settings: string;
    created_by: string;
    readonly created_at: Date;
    readonly updated_at: Date;
}
export declare const Department: (sequelizeInstance: Sequelize) => typeof DepartmentModel;
export default Department;
