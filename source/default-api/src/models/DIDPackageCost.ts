import { Model, DataTypes } from "sequelize";
import { sequelize } from "../config/database";
import { IDidCost, IDidCreationAttributes } from "../interfaces/IDIDCost";
import { v4 } from "uuid";
import User from "./User";
import Site from "./Site";
import Company from "./Company";
import { ICountryDetail } from "@/interfaces/IPlan";
import { PackageType } from "@/constants/didPackage";

class DIDPackageCost extends Model<IDidCost, IDidCreationAttributes> implements IDidCost {
    public id!: number;
    public uuid!: string | null;
    public did_country!: Array<ICountryDetail> | [];
    public packages_type!: PackageType | string;
    public cost!: string | null;
    public status!: 0 | 1 | number;
    public created_at!: Date;
    public updated_at!: Date
}

DIDPackageCost.init(
    {
        id: {
            type: DataTypes.INTEGER.UNSIGNED,
            autoIncrement: true,
            primaryKey: true,
        },
        uuid: {
            type: DataTypes.STRING(36),
            unique: true,
            allowNull: true,
            defaultValue: v4,
        },
        did_country: {
            type: DataTypes.JSON(),
            allowNull: false,
            get() {
                const value = this.getDataValue('did_country');
                try {
                    return value && typeof value === 'string' ? JSON.parse(value) : value;
                } catch (e) {
                    return value;
                }
            },
        },
        packages_type: {
            type: DataTypes.STRING(20),
            allowNull: true,
        },
        // cost: {
        //     type: DataTypes.TEXT,
        //     allowNull: true,
        //     get() {
        //         const value = this.getDataValue('cost');
        //         try {
        //             return value && typeof value === 'string' ? JSON.parse(value) : value;
        //         } catch (e) {
        //             return value;
        //         }
        //     },
        //     set(value: any) {
        //         this.setDataValue('cost', JSON.stringify(value));
        //     },
        // },
        cost: {
            type: DataTypes.JSON,
            allowNull: false,
            get() {
                const value = this.getDataValue('cost');
                try {
                    return value && typeof value === 'string' ? JSON.parse(value) : value;
                } catch (e) {
                    return value;
                }
            },
        },
        status: {
            type: DataTypes.TINYINT,
            allowNull: false,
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
        }
    },
    {
        sequelize,
        modelName: "DIDPackageCost",
        tableName: "did_packages_cost",
        timestamps: true,
        paranoid: false,// explicitly disable soft delete
        underscored: true
    }
);

export default DIDPackageCost;
