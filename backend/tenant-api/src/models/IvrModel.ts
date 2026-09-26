import { IvrInterfaceAttributes, IvrInterface } from "@/models/modelInterfaces/IvrInterface";
import { Model, DataTypes, Sequelize } from "sequelize";

class Ivr
    extends Model<IvrInterface, IvrInterfaceAttributes>
    implements IvrInterface {
    public id!: number;
    public uuid!: string;
    public created_by!: string | null;
    public name!: string | null;
    public greetings!: string | null;
    public settings!: string | null;
    public greeting_short!: string | null;
    public invalid_sound!: string | null;
    public no_input_sound!: string | null;
    public max_failures!: number | null;
    public max_timeouts!: number | null;
    public timeout_limit!: number | null;
    public exec_on_max_failures!: string | null;
    public exec_on_max_timeouts!: string | null;
    public ivr_option!: JSON | null;
    public generic_keys!: string | null;
    public extension!: string | null;
    public language!: string | null;
    public site!: string | null;
    public did_number!: string | null;
    public readonly created_at!: Date;
    public readonly updated_at!: Date;
}

// Function to initialize the model with a dynamic Sequelize instance
export const initIvrModel = (sequelizeInstance: Sequelize) => {
    Ivr.init(
        {
            id: {
                type: DataTypes.INTEGER.UNSIGNED,
                autoIncrement: true,
                primaryKey: true,
            },
            uuid: {
                type: DataTypes.STRING(36),
                defaultValue: DataTypes.UUIDV4,
                allowNull: false,
                unique: true,
            },
            created_by: {
                type: DataTypes.STRING(36),
                allowNull: true,
            },
            name: {
                type: DataTypes.STRING(30),
                allowNull: true,
            },
            greetings: {
                type: DataTypes.TEXT,
                allowNull: true,
            },
            settings: {
                type: DataTypes.TEXT,
                allowNull: true,
            },
            greeting_short: {
                type: DataTypes.STRING(40),
                allowNull: true,
            },
            invalid_sound: {
                type: DataTypes.STRING(40),
                allowNull: true,
            },
            no_input_sound: {
                type: DataTypes.STRING(40),
                allowNull: true,
            },
            max_failures: {
                type: DataTypes.INTEGER,
                allowNull: true,
            },
            max_timeouts: {
                type: DataTypes.INTEGER,
                allowNull: true,
            },
            timeout_limit: {
                type: DataTypes.INTEGER,
                allowNull: true,
            },
            exec_on_max_failures: {
                type: DataTypes.TEXT,
                allowNull: true,
            },
            exec_on_max_timeouts: {
                type: DataTypes.TEXT,
                allowNull: true,
            },
            ivr_option: {
                type: DataTypes.JSON,
                allowNull: true,
            },
            generic_keys: {
                type: DataTypes.TEXT,
                allowNull: true,
            },
            language: {
                type: DataTypes.TEXT,
                allowNull: true,
            },
            site: {
                type: DataTypes.TEXT,
                allowNull: true,
            },
            did_number: {
                type: DataTypes.STRING(15),
                allowNull: true,
            },
            extension: {
                type: DataTypes.STRING(6),
                allowNull: true,
            },
            created_at: {
                type: DataTypes.DATE,
                allowNull: false,
                defaultValue: DataTypes.NOW,
            },
            updated_at: {
                type: DataTypes.DATE,
                allowNull: false,
                defaultValue: DataTypes.NOW,
            },
        },
        {
            sequelize: sequelizeInstance,
            tableName: "ivrs",
            timestamps: true,
            createdAt: "created_at",
            updatedAt: "updated_at",
        },
    );

    return Ivr;
};

export default Ivr;
