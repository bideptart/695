import mysql from "mysql2";
import { Dialect, Sequelize } from "sequelize";

export const connectToDatabase = (db_name: string) => {
  const sequelize = new Sequelize(
    db_name,
    process.env.DB_USER || "root",
    process.env.DB_PASSWORD || "",
    {
      host: process.env.DB_HOST || "localhost",
      dialect: "mysql" as Dialect,
    }
  );

  return sequelize;
};
