import { Model, DataTypes, Sequelize } from "sequelize";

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

interface IUserTemplateInterfaceAttributes extends Omit<IUserTemplateModel, "id" | "uuid" | "created_at" | "updated_at"> { }

class UserTemplateModel
    extends Model<IUserTemplateModel, IUserTemplateInterfaceAttributes>
    implements IUserTemplateModel {
    public id!: number;
    public uuid!: string;
    public name!: string | null;
    public settings!: string;
    public greetings!: string;
    public created_by!: string | null;
    public readonly created_at!: Date;
    public readonly updated_at!: Date;
}

// Function to initialize the model with a dynamic Sequelize instance
export const UserTemplate = (sequelizeInstance: Sequelize) => {
    UserTemplateModel.init(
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
            settings: {
                type: DataTypes.JSON(),
                allowNull: false,
                get() {
                    const value = this.getDataValue('settings');
                    try {
                        return value && typeof value === 'string' ? JSON.parse(value) : value;
                    } catch (e) {
                        return value;
                    }
                },
            },
            greetings: {
                type: DataTypes.JSON(),
                allowNull: false,
                get() {
                    const value = this.getDataValue('greetings');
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
            tableName: "user_template",
            timestamps: true,
            createdAt: "created_at",
            updatedAt: "updated_at",
        },
    );

    return UserTemplateModel;
};

export default UserTemplate;
