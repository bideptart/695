import { Dialect, Sequelize } from 'sequelize';
import dotenv from 'dotenv';

dotenv.config();

const dbConfig = {
    username: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    database: process.env.DB_NAME || "database_name",
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT),
    dialect: "mysql" as Dialect,
    logging: false,
};

export const sequelize = new Sequelize(dbConfig.database, dbConfig.username, dbConfig.password, {
    host: dbConfig.host,
    port: dbConfig.port,
    dialect: dbConfig.dialect,
    define: {
        charset: 'utf8mb4',
        collate: 'utf8mb4_general_ci',
        freezeTableName: true, // Disable automatic pluralization of table names
        timestamps: true, // Automatically add `createdAt` and `updatedAt`
    },
    pool: {
        max: 10, // Maximum number of connections in pool
        min: 1, // Keep remote database connections ready for reuse
        acquire: 30000, // Maximum time in ms that pool will try to get connection before throwing error
        idle: 60000, // Maximum time in ms that a connection can be idle before being released
    },
    logging: false,
});

export const tenantDb = (database: string) => {
    const tenantSequelize = new Sequelize(database, dbConfig.username, dbConfig.password, {
        host: dbConfig.host,
        dialect: dbConfig.dialect,
        port: dbConfig.port,
        define: {
            charset: 'utf8mb4',
            collate: 'utf8mb4_general_ci',
            freezeTableName: true, // Disable automatic pluralization of table names
            timestamps: true, // Automatically add `createdAt` and `updatedAt`
        },
        pool: {
            max: 10, // Maximum number of connections in pool
            min: 1, // Keep remote database connections ready for reuse
            acquire: 30000, // Maximum time in ms that pool will try to get connection before throwing error
            idle: 60000, // Maximum time in ms that a connection can be idle before being released
        },
        logging: false,
    });
    return tenantSequelize;
}
