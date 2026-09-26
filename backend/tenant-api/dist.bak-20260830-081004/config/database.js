"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getSequelizeInstanceCache = void 0;
const sequelize_1 = require("sequelize");
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const sequelizeInstances = {};
const getSequelizeInstance = (tenantDbName) => {
    if (!sequelizeInstances[tenantDbName]) {
        const sequelize = new sequelize_1.Sequelize(tenantDbName, process.env.DB_USER, process.env.DB_PASS, {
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
        });
        sequelize
            .authenticate()
            .then(async () => {
            console.log("Connection has been established successfully.");
            // if (process.env.DB_STRICT_MODE == false) {
            //     await sequelize.query("SET SESSION sql_mode = ''"); // Disabling strict mode
            // }
        })
            .catch((err) => {
            console.error("Unable to connect to the database:", err);
        });
        sequelizeInstances[tenantDbName] = sequelize;
    }
    return sequelizeInstances[tenantDbName];
};
const sequelizeCache = {};
const getSequelizeInstanceCache = (dbName) => {
    if (!sequelizeCache[dbName]) {
        sequelizeCache[dbName] = new sequelize_1.Sequelize(dbName, process.env.DB_USER, process.env.DB_PASS, {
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
exports.getSequelizeInstanceCache = getSequelizeInstanceCache;
exports.default = getSequelizeInstance;
//# sourceMappingURL=database.js.map