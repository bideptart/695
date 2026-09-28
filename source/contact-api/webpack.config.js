require('dotenv').config();
const path = require("path");
const nodeExternals = require("webpack-node-externals");

const mode = ['development', 'production', 'none'].includes(process.env.NODE_ENV) ? process.env.NODE_ENV : 'development';

module.exports = {
    context: __dirname,
    entry: {
        index: path.resolve(__dirname, "src/server.ts"),
        "queues/workers/index": path.resolve(__dirname, "src/queues/workers/index.ts"),
    },
    resolve: {
        alias: {
            '@': path.resolve(__dirname, 'src'),
        },
        extensions: [".mjs", ".json", ".ts", ".js"],
        symlinks: false,
        cacheWithContext: false,
    },
    output: {
        libraryTarget: "commonjs",
        filename: '[name].js', // Output bundled files
        path: path.resolve(__dirname, 'dist', "src"), // Output directory
    },
    stats: "errors-warnings",
    target: 'node',
    externals: [nodeExternals()], // Exclude Node.js modules and dependencies
    module: {
        rules: [            
            {
                test: /\.(tsx?)$/,
                loader: "ts-loader",
                options: {
                    configFile: path.resolve(__dirname, "tsconfig.json"),
                },
                exclude: path.resolve(__dirname, "node_modules"),
                // exclude: [
                //     [
                //         path.resolve(__dirname, "node_modules"),
                //         path.resolve(__dirname, "dist"),
                //     ],
                // ],
            },
            {
                test: /\.(png|jpe?g|gif)$/i,
                loader: "file-loader",
                options: {
                    name: "[path][name].[ext]",
                },
            },
        ],
    },
    mode: mode // Use 'development' or 'production'
    // optimization: {
    //     minimize: true, // Minimize output for production
    // },
};
