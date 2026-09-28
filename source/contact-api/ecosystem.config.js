/**
 * @description pm2 configuration file.
 * @example
 *  production mode :: pm2 start ecosystem.config.js --only prod
 *  development mode :: pm2 start ecosystem.config.js --only dev
 */
require('dotenv').config()
const path = require("path");
const packageJson = require('./package.json');
// const scriptPath = path.join(__dirname, './dist/src/index.js');

module.exports = {
    apps: [
        {
            name: packageJson.name,
            /* script: './dist/src/server.js', */
            /* script: scriptPath, */
            script: packageJson.main,
            cwd: __dirname,
            watch: false,
            env: {
                NODE_ENV: 'development',
                ignore_watch: [
                    "./node_modules",
                    "./public",
                    "./.DS_Store",
                    "./package.json",
                    "./src"
                ],
            },
        },
    ],
};
