"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.connectToDatabase = void 0;
const sequelize_1 = require("sequelize");
const connectToDatabase = (db_name) => {
    const sequelize = new sequelize_1.Sequelize(db_name, process.env.DB_USER || "root", process.env.DB_PASSWORD || "", {
        host: process.env.DB_HOST || "localhost",
        dialect: "mysql",
    });
    return sequelize;
};
exports.connectToDatabase = connectToDatabase;
//# sourceMappingURL=dbConnection.js.map