import { Sequelize } from "sequelize";
import secret from "./secret";

const sequelize = new Sequelize(
  secret.DB_NAME,
  secret.DB_USER,
  secret.DB_PASSWORD,
  {
    host: secret.DB_HOST, // Your MySQL host
    dialect: "mysql", // The database dialect (MySQL)
    port: 3306, // MySQL default port is 3306
    logging: secret.DB_LOGGING, // Disable logging (optional)
    pool: {
      // Optional, for connection pooling
      max: 5, // Maximum number of connection in pool
      min: 0, // Minimum number of connection in pool
      acquire: 30000, // Maximum time in ms that pool will try to get connection before throwing error
      idle: 10000, // Maximum time in ms that a connection can be idle before being released
    },
    define: {
      freezeTableName: true, // Disable automatic pluralization of table names
      timestamps: true, // Automatically add `createdAt` and `updatedAt`
    },
  },
);

// sequelize
//   .authenticate()
//   .then(async () => {
//     console.log("Connection has been established successfully.");

//     if (secret.DB_STRICT_MODE == false) {
//       await sequelize.query("SET SESSION sql_mode = ''"); // Disabling strict mode
//     }
//   })
//   .catch((err: Error) => {
//     console.error("Unable to connect to the database:", err);
//   });

export default sequelize;
