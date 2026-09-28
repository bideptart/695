import { Model, DataTypes } from "sequelize";
import sequelize from "@/config/databaseMySql";
import { AgencyCreationAttributes, IAgencyAttributes } from "./request/IAgencyAttributes";

class Agency
    extends Model<IAgencyAttributes, AgencyCreationAttributes> implements IAgencyAttributes {
    public id!: number;
    public tenant_uuid!: string | null;
    public agency_id!: string | null;
    public invited_agency_id!: string | null;
    public tenant_name!: string | null;
    public tenant_unique_name!: string | null;
    public agency_name!: string | null;
    public email!: string | null;
    public phone!: string | null;
    public db_name!: string | null;
    public is_direct_agency!: number | null;
    public readonly created_at!: Date;
    public readonly updated_at!: Date;

    /* Exclude columns from API responses */
    public toJSON() {
        const attributes = { ...this.get() };
        delete attributes.id;
        return attributes;
    }
}

Agency.init(
    {
        id: {
            type: DataTypes.INTEGER.UNSIGNED,
            autoIncrement: true,
            allowNull: false,
            primaryKey: true,
        },
        tenant_uuid: {
            type: DataTypes.STRING(36),
            allowNull: true,
        },
        agency_id: {
            type: DataTypes.STRING(50),
            allowNull: true,
        },
        invited_agency_id: {
            type: DataTypes.STRING(50),
            allowNull: true,
        },
        tenant_name: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        tenant_unique_name: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        agency_name: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        email: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        phone: {
            type: DataTypes.STRING(15),
            allowNull: true,
        },
        db_name: {
            type: DataTypes.STRING(32),
            allowNull: true,
        },
        is_direct_agency: {
            type: DataTypes.TINYINT,
            allowNull: false,
            defaultValue: 0,
            comment: "1 - Direct Agency | 0 - Not Direct Agency",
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
        }
    },
    {
        sequelize,
        tableName: "agencies",
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
    }
);

export default Agency;
