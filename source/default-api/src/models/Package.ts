"use strict";

import {
    Model,
    DataTypes,
    Optional
} from "sequelize";

import { sequelize } from "@/config/database";

// -----------------------------------------------
// 1. Attributes Interface
// -----------------------------------------------
export interface PackageAttributes {
    id?: number;
    uuid?: string;
    did_country?: object | null;     // JSON
    packages_type?: string;
    //cost?: object | null;            // JSON
    cost?: string | null;            // JSON
    status?: number;
    created_at?: Date;
    updated_at?: Date;
}

// -----------------------------------------------
// 2. Creation Attributes
// -----------------------------------------------
export interface PackageCreationAttributes
    extends Optional<
        PackageAttributes,
        "id" | "uuid" | "did_country" | "cost" | "status" | "created_at" | "updated_at"
    > { }

// -----------------------------------------------
// 3. Model Class
// -----------------------------------------------
class Package
    extends Model<PackageAttributes, PackageCreationAttributes>
    implements PackageAttributes {
    public id!: number;
    public uuid!: string;
    public did_country!: object | null;
    public packages_type!: string;
    // public cost!: object | null;
    public cost!: string | null;
    public status!: number;

    public readonly created_at!: Date;
    public readonly updated_at!: Date;
}

// -----------------------------------------------
// 4. Initialize Model
// -----------------------------------------------
Package.init(
    {
        id: {
            type: DataTypes.INTEGER.UNSIGNED,
            autoIncrement: true,
            primaryKey: true,
        },
        uuid: {
            type: DataTypes.UUID,
            defaultValue: DataTypes.UUIDV4,
        },
        did_country: {
            type: DataTypes.JSON,   // stores your array of country objects
            allowNull: true,
        },
        packages_type: {
            type: DataTypes.STRING(50),
            allowNull: false,
        },
        // cost: {
        //     type: DataTypes.JSON,   // stores your array of package cost objects
        //     allowNull: true,
        // },
        cost: {
            type: DataTypes.TEXT,
            allowNull: true,
            get() {
                const rawValue = this.getDataValue("cost");
                try {
                    return rawValue ? JSON.parse(rawValue) : [];
                } catch (e) {
                    console.error("Invalid JSON in cost:", rawValue);
                    return [];
                }
            },
            set(value) {
                // Save always as JSON string
                this.setDataValue("cost", JSON.stringify(value));
            }
        },

        status: {
            type: DataTypes.INTEGER,  // since your table stores '1'
            defaultValue: 1,
        },
        created_at: {
            type: DataTypes.DATE,
            defaultValue: DataTypes.NOW,
        },
        updated_at: {
            type: DataTypes.DATE,
            defaultValue: DataTypes.NOW,
        },
    },
    {
        sequelize,
        modelName: "Package",
        tableName: "packages",
        underscored: true,
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
    }
);

export default Package;
