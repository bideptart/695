import { DataTypes, Model, Sequelize, Optional } from 'sequelize';

// Define TypeScript interface for the table
interface TimezoneAttributes {
    country_code: string;
    timezone: string;
    gmt_offset: number;
    dst_offset: number;
    raw_offset: number;
}

// For creating new records, all fields are required
// Except those defined as optional in the DB
interface TimezoneCreationAttributes extends Optional<TimezoneAttributes, 'country_code'> {}

// Extend the Sequelize Model with TypeScript typing
export class Timezone extends Model<TimezoneAttributes, TimezoneCreationAttributes>
    implements TimezoneAttributes {
    public country_code!: string;
    public timezone!: string;
    public gmt_offset!: number;
    public dst_offset!: number;
    public raw_offset!: number;
}

// Define the model
export const defineTimezoneModel = (sequelize: Sequelize): typeof Timezone => {
    Timezone.init(
        {
            country_code: {
                type: DataTypes.STRING(2), // ISO 3166-1 alpha-2 country code
                allowNull: false,
                primaryKey: true, // Assuming country_code is unique
            },
            timezone: {
                type: DataTypes.STRING,
                allowNull: false,
            },
            gmt_offset: {
                type: DataTypes.FLOAT,
                allowNull: false,
            },
            dst_offset: {
                type: DataTypes.FLOAT,
                allowNull: false,
            },
            raw_offset: {
                type: DataTypes.FLOAT,
                allowNull: false,
            },
        },
        {
            sequelize,
            modelName: 'Timezone',
            tableName: 'timezones', // Replace with the actual table name
            timestamps: false, // No createdAt or updatedAt columns
        }
    );

    return Timezone;
};
