import { Model, DataTypes, Sequelize } from "sequelize";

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

interface IDepartmentInterfaceAttributes extends Omit<IDepartmentModel, "id" | "uuid" | "created_at" | "missed_call_sms_settings" | "updated_at"> { }

class DepartmentModel
    extends Model<IDepartmentModel, IDepartmentInterfaceAttributes>
    implements IDepartmentModel {
    public id!: number;
    public uuid!: string;
    public site!: string;
    public name!: string | null;
    public members!: any;
    public manager!: any;
    public description!: string;
    public caller_id!: string | null;
    public extension!: string;
    public forward_call_actions!: JSON | null;
    public missed_call_sms_settings!: string;
    public created_by!: string;
    public readonly created_at!: Date;
    public readonly updated_at!: Date;
}

// Function to initialize the model with a dynamic Sequelize instance
export const Department = (sequelizeInstance: Sequelize) => {
    DepartmentModel.init(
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
            site: {
                type: DataTypes.TEXT,
                allowNull: true,
                defaultValue: null
            },
            name: {
                type: DataTypes.STRING(50),
                allowNull: false,
            },
            manager: {
                type: DataTypes.JSON,
                allowNull: true,
                get() {
                    const value = this.getDataValue('manager');
                    try {
                        return value && typeof value === 'string' ? JSON.parse(value) : value;
                    } catch (e) {
                        return value;
                    }
                },
                set(value) {
                    // Always ensure JSON, not stringified JSON
                    if (typeof value === 'string') {
                        try {
                            this.setDataValue('manager', JSON.parse(value));
                        } catch {
                            this.setDataValue('manager', value);
                        }
                    } else {
                        this.setDataValue('manager', value);
                    }
                }
            },
            members: {
                type: DataTypes.JSON,
                allowNull: true,
                get() {
                    const value = this.getDataValue('members');
                    try {
                        return value && typeof value === 'string' ? JSON.parse(value) : value;
                    } catch (e) {
                        return value;
                    }
                },
                set(value) {
                    // Always ensure JSON, not stringified JSON
                    if (typeof value === 'string') {
                        try {
                            this.setDataValue('members', JSON.parse(value));
                        } catch {
                            this.setDataValue('members', value);
                        }
                    } else {
                        this.setDataValue('members', value);
                    }
                }
            },
            description: {
                type: DataTypes.TEXT(),
                allowNull: false,
            },
            extension: {
                type: DataTypes.STRING(6),
                allowNull: true,
                defaultValue: null
            },
            caller_id: {
                type: DataTypes.TEXT(),
                allowNull: true,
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
            missed_call_sms_settings: {
                type: DataTypes.TEXT(),
                allowNull: true,
                defaultValue: null
            },
            created_by: {
                type: DataTypes.STRING(36),
                allowNull: false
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
            tableName: "ring_groups",
            timestamps: true,
            createdAt: "created_at",
            updatedAt: "updated_at",
        },
    );

    return DepartmentModel;
};

export default Department;
