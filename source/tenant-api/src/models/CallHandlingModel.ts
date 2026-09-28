import { Model, DataTypes, Sequelize } from "sequelize";

interface ICallHandlingModel {
    id: number;
    uuid: string;
    name: string;
    forward_call_actions: string;
    created_by: string;
    created_at: Date;
    updated_at: Date;
}

interface ICallHandlingInterfaceAttributes extends Omit<ICallHandlingModel, "id" | "uuid" | "created_at" | "updated_at"> { }

class CallHandlingModel
    extends Model<ICallHandlingModel, ICallHandlingInterfaceAttributes>
    implements ICallHandlingModel {
    public id!: number;
    public uuid!: string;
    public name!: string | null;
    public forward_call_actions!: string | null;
    public created_by!: string | null;
    public readonly created_at!: Date;
    public readonly updated_at!: Date;
}

// Function to initialize the model with a dynamic Sequelize instance
export const CallHandling = (sequelizeInstance: Sequelize) => {
    CallHandlingModel.init(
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
            name: {
                type: DataTypes.STRING(50),
                allowNull: false,
            },
            forward_call_actions: {
                type: DataTypes.JSON(),
                allowNull: false,
                get() {
                    const value = this.getDataValue('forward_call_actions');
                    try {
                        return value && typeof value === 'string' ? JSON.parse(value) : value;
                    } catch (e) {
                        return value;
                    }
                },
            },
            created_by: {
                type: DataTypes.STRING(36),
                allowNull: false,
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
            tableName: "call_forwarding_template",
            timestamps: true,
            createdAt: "created_at",
            updatedAt: "updated_at",
        },
    );

    return CallHandlingModel;
};

export default CallHandling;
