import { Model, Sequelize } from "sequelize";
interface ICallHandlingModel {
    id: number;
    uuid: string;
    name: string;
    forward_call_actions: string;
    created_by: string;
    created_at: Date;
    updated_at: Date;
}
interface ICallHandlingInterfaceAttributes extends Omit<ICallHandlingModel, "id" | "uuid" | "created_at" | "updated_at"> {
}
declare class CallHandlingModel extends Model<ICallHandlingModel, ICallHandlingInterfaceAttributes> implements ICallHandlingModel {
    id: number;
    uuid: string;
    name: string | null;
    forward_call_actions: string | null;
    created_by: string | null;
    readonly created_at: Date;
    readonly updated_at: Date;
}
export declare const CallHandling: (sequelizeInstance: Sequelize) => typeof CallHandlingModel;
export default CallHandling;
