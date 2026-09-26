import { IvrInterfaceAttributes, IvrInterface } from "../models/modelInterfaces/IvrInterface";
import { Model, Sequelize } from "sequelize";
declare class Ivr extends Model<IvrInterface, IvrInterfaceAttributes> implements IvrInterface {
    id: number;
    uuid: string;
    created_by: string | null;
    name: string | null;
    greetings: string | null;
    settings: string | null;
    greeting_short: string | null;
    invalid_sound: string | null;
    no_input_sound: string | null;
    max_failures: number | null;
    max_timeouts: number | null;
    timeout_limit: number | null;
    exec_on_max_failures: string | null;
    exec_on_max_timeouts: string | null;
    ivr_option: JSON | null;
    generic_keys: string | null;
    extension: string | null;
    language: string | null;
    site: string | null;
    did_number: string | null;
    readonly created_at: Date;
    readonly updated_at: Date;
}
export declare const initIvrModel: (sequelizeInstance: Sequelize) => typeof Ivr;
export default Ivr;
