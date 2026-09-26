import { Sequelize } from "sequelize";
import dotenv from 'dotenv';
dotenv.config();

const sequelizeInstances: { [tenantDbName: string]: Sequelize } = {};

const getSequelizeInstance = (tenantDbName: string): Sequelize => {
    if (!sequelizeInstances[tenantDbName]) {
        const sequelize = new Sequelize(
            tenantDbName,
            process.env.DB_USER,
            process.env.DB_PASS,
            {
                host: process.env.DB_HOST, // Your MySQL host
                dialect: "mysql", // The database dialect (MySQL)
                port: Number(process.env.DB_PORT) || 3306,
                logging: false, // Disable logging (optional)
                pool: {
                    // Optional, for connection pooling
                    max: 15, // Maximum number of connection in pool
                    min: 0, // Minimum number of connection in pool
                    acquire: 30000, // Maximum time in ms that pool will try to get connection before throwing error
                    idle: 5000, // Maximum time in ms that a connection can be idle before being released
                },
                define: {
                    freezeTableName: true, // Disable automatic pluralization of table names
                    timestamps: true, // Automatically add `createdAt` and `updatedAt`
                },
            },
        );

        sequelize
            .authenticate()
            .then(async () => {
                console.log("Connection has been established successfully.");

                // if (process.env.DB_STRICT_MODE == false) {
                //     await sequelize.query("SET SESSION sql_mode = ''"); // Disabling strict mode
                // }
            })
            .catch((err: Error) => {
                console.error("Unable to connect to the database:", err);
            });

        sequelizeInstances[tenantDbName] = sequelize;
    }

    return sequelizeInstances[tenantDbName];
};
const sequelizeCache: Record<string, Sequelize> = {};
export const getSequelizeInstanceCache = (dbName: string) => {
    if (!sequelizeCache[dbName]) {
        sequelizeCache[dbName] = new Sequelize(dbName, process.env.DB_USER, process.env.DB_PASS, {
            host: process.env.DB_HOST,
            dialect: "mysql",
            pool: {
                max: 5,
                min: 0,
                idle: 10000
            }
        });
    }

    return sequelizeCache[dbName];
};

export default getSequelizeInstance;
