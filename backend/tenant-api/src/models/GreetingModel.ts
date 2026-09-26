import { Model, DataTypes, Sequelize } from "sequelize";
import { GreetingInterface, GreetingInterfaceAttributes } from "./modelInterfaces/GreetingInterface";

class Greeting
    extends Model<GreetingInterface, GreetingInterfaceAttributes>
    implements GreetingInterface {
    public id!: number;
    public uuid!: string;
    public user_uuid!: string | null;
    public name!: string | null;
    public filename!: string | null;
    public duration!: number | null;
    public size!: number | null;
    public type!: string | null;
    public is_default!: boolean;
    public readonly created_at!: Date;
    public readonly updated_at!: Date;
}

// Function to initialize the model with a dynamic Sequelize instance
export const initGreetingModel = (sequelizeInstance: Sequelize) => {
    Greeting.init(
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
            user_uuid: {
                type: DataTypes.STRING(36),
                allowNull: true,
            },
            name: {
                type: DataTypes.STRING(36),
                allowNull: true,
            },
            filename: {
                type: DataTypes.STRING(30),
                allowNull: true,
            },
            duration: {
                type: DataTypes.INTEGER,
                allowNull: true,
            },
            size: {
                type: DataTypes.INTEGER,
                allowNull: true,
            },
            type: {
                type: DataTypes.STRING(50),
                allowNull: true,
            },
            is_default: {
                type: DataTypes.BOOLEAN,
                defaultValue: true,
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
            tableName: "ivrfiles",
            timestamps: true,
            createdAt: "created_at",
            updatedAt: "updated_at",
        },
    );

    return Greeting;
};

export default Greeting;
