import { Model, Sequelize } from "sequelize";
import { GreetingInterface, GreetingInterfaceAttributes } from "./modelInterfaces/GreetingInterface";
declare class Greeting extends Model<GreetingInterface, GreetingInterfaceAttributes> implements GreetingInterface {
    id: number;
    uuid: string;
    user_uuid: string | null;
    name: string | null;
    filename: string | null;
    duration: number | null;
    size: number | null;
    type: string | null;
    is_default: boolean;
    readonly created_at: Date;
    readonly updated_at: Date;
}
export declare const initGreetingModel: (sequelizeInstance: Sequelize) => typeof Greeting;
export default Greeting;
