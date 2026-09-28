import { Model, DataTypes, Sequelize } from "sequelize";

interface IContactModel {
    id: number;
    uuid: string;
    user_uuid: string;
    name: string;
    email: string;
    phone: string;
    address: string;
    country: string;
    state: string;
    city: string;
    zip: string;
    profile: string;
    favourite: number;
    created_at: Date;
    updated_at: Date;
}

interface IContactInterfaceAttributes extends Omit<IContactModel, "id" | "uuid" | "address" | "country" | "state" | "city" | "zip" | "profile" | "favourite" | "created_at" | "updated_at"> { }

class ContactModel
    extends Model<IContactModel, IContactInterfaceAttributes>
    implements IContactModel {
    public id!: number;
    public uuid!: string;
    public user_uuid!: string | null;
    public name!: string | null;
    public email!: string | null;
    public phone!: string | null;
    public address!: string | null;
    public country!: string | null;
    public state!: string | null;
    public city!: string | null;
    public zip!: string | null;
    public profile!: string | null;
    public favourite!: number;
    public readonly created_at!: Date;
    public readonly updated_at!: Date;
}

// Function to initialize the model with a dynamic Sequelize instance
export const Contact = (sequelizeInstance: Sequelize) => {
    ContactModel.init(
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
                allowNull: false,
            },
            name: {
                type: DataTypes.STRING(50),
                allowNull: false,
            },
            email: {
                type: DataTypes.STRING(50),
                allowNull: true,
            },
            phone: {
                type: DataTypes.STRING(15),
                allowNull: false,
            },
            address: {
                type: DataTypes.STRING(255),
                allowNull: true,
            },
            country: {
                type: DataTypes.STRING(40),
                allowNull: true,
            },
            state: {
                type: DataTypes.STRING(40),
                allowNull: true,
            },
            city: {
                type: DataTypes.STRING(40),
                allowNull: true,
            },
            zip: {
                type: DataTypes.STRING(10),
                allowNull: true,
            },
            profile: {
                type: DataTypes.STRING(150),
                allowNull: true,
            },
            favourite: {
                type: DataTypes.TINYINT,
                defaultValue: 0,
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
            tableName: "contacts",
            timestamps: true,
            createdAt: "created_at",
            updatedAt: "updated_at",
        },
    );

    return ContactModel;
};

export default Contact;
