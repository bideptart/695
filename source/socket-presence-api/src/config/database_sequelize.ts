import { Dialect, Sequelize } from "sequelize";
import dotenv from "dotenv";

dotenv.config();

const dbConfig = {
  username: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME_SQL || "database_name",
  host: process.env.DB_HOST || "127.0.0.1",
  port: Number(process.env.DB_PORT) || 3306,
  dialect: "mysql" as Dialect,
  logging: false,
};

export const sequelize = new Sequelize(
  dbConfig.database,
  dbConfig.username,
  dbConfig.password,
  {
    host: dbConfig.host,
    dialect: dbConfig.dialect,
    port: Number(process.env.DB_PORT),
    define: {
      charset: "utf8mb4",
      collate: "utf8mb4_general_ci",
    },
    logging: false, // Disables query logging
  },
);

// export const tenantDb = (database: string) => {
//   return new Sequelize(database, dbConfig.username, dbConfig.password, {
//     host: dbConfig.host,
//     dialect: dbConfig.dialect,
//     define: {
//       charset: 'utf8mb4',
//       collate: 'utf8mb4_general_ci',
//     },
//     logging: false, // Disables query logging
//   });
// }
