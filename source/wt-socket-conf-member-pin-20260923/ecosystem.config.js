/**
 * @description pm2 configuration file.
 * @example
 *  production mode :: pm2 start ecosystem.config.js --only prod
 *  development mode :: pm2 start ecosystem.config.js --only dev
 */
require("dotenv").config();
const packageJson = require("./package.json");

module.exports = {
  apps: [
    {
      name: packageJson.name,
      script: packageJson.main,
      watch: false,
      env: {
        ENVIRONMENT: process?.env?.ENVIRONMENT,
        ignore_watch: [
          "./node_modules",
          "./public",
          "./.DS_Store",
          "./package.json",
          "./src",
        ],
      },
    },
  ],
};
