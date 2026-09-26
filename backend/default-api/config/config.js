require('dotenv').config();

module.exports = {
  development: {
    username: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    host: process.env.DB_HOST,
    dialect: "mysql",
    logging: false,
  },
  production: {
    username: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    host: process.env.DB_HOST,
    // AG1.2 2026-09-07: port and SSL were missing, so sequelize-cli defaulted to
    // 3306 with no TLS and failed with ETIMEDOUT — which is why migrations have
    // never been runnable on this host. The managed MySQL listens on DB_PORT
    // (25060) and requires TLS. This mirrors what the mysql client needs
    // (--ssl-mode=REQUIRED): encrypted transport without CA verification.
    // The application itself connects via src/config/database, not this file;
    // this file is only read by sequelize-cli.
    port: Number(process.env.DB_PORT) || 3306,
    dialectOptions: {
      ssl: { rejectUnauthorized: false },
    },
    dialect: "mysql",
    logging: false,
  },
};


