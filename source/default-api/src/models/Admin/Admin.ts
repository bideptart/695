import { Model, DataTypes, Optional } from "sequelize";
import { sequelize } from "@config/database"; // Adjust path based on your project structure

interface AdminAttributes {
    adminID?: number;
    uuid?: string;
    name?: string;
    first_name?: string;
    last_name?: string;
    email?: string;
    phone?: string;
    password?: string;
    profile?: string;
    department?: string;
    role: "AD" | "SA";
    access_permissions?: object;
    created_at?: Date;
    updated_at?: Date;
}

interface AdminCreationAttributes extends Optional<AdminAttributes, "adminID"> { }

class Admin extends Model<AdminAttributes, AdminCreationAttributes> implements AdminAttributes {
    public adminID!: number;
    public uuid!: string;
    public name!: string;
    public first_name!: string;
    public last_name!: string;
    public email!: string;
    public phone!: string;
    public password!: string;
    public profile!: string;
    public department!: string;
    public role!: "AD" | "SA";
    public access_permissions!: object;
    public readonly created_at!: Date;
    public readonly updated_at!: Date;
}

Admin.init(
    {
        adminID: {
            type: DataTypes.TINYINT.UNSIGNED,
            autoIncrement: true,
            primaryKey: true,
        },
        uuid: {
            type: DataTypes.STRING(36),
            allowNull: true,
        },
        name: {
            type: DataTypes.STRING(10),
            allowNull: true,
        },
        first_name: {
            type: DataTypes.STRING(40),
            allowNull: true,
        },
        last_name: {
            type: DataTypes.STRING(40),
            allowNull: true,
        },
        email: {
            type: DataTypes.STRING(255),
            allowNull: true,
        },
        phone: {
            type: DataTypes.STRING(15),
            allowNull: true,
        },
        password: {
            type: DataTypes.STRING(65),
            allowNull: true,
        },
        profile: {
            type: DataTypes.STRING(40),
            allowNull: true,
        },
        department: {
            type: DataTypes.STRING(30),
            allowNull: true,
        },
        role: {
            type: DataTypes.ENUM("AD", "SA"),
            allowNull: false,
            defaultValue: "SA",
        },
        access_permissions: {
            type: DataTypes.JSON,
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
        sequelize,
        tableName: "admins",
        timestamps: false, // MySQL already handles timestamps
    }
);

export default Admin;
