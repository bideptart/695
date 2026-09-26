"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.tenantDb = exports.sequelize = void 0;
const sequelize_1 = require("sequelize");
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const dbConfig = {
    username: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    database: process.env.DB_NAME || "database_name",
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT),
    dialect: "mysql",
    logging: false,
};
exports.sequelize = new sequelize_1.Sequelize(dbConfig.database, dbConfig.username, dbConfig.password, {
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
const tenantDb = (database) => {
    const tenantSequelize = new sequelize_1.Sequelize(database, dbConfig.username, dbConfig.password, {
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
};
exports.tenantDb = tenantDb;
