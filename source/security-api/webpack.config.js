const path = require("path");
const nodeExternals = require("webpack-node-externals");

module.exports = {
  context: __dirname,
  entry: path.resolve(__dirname, "src/server.ts"),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
    extensions: [".mjs", ".json", ".ts", ".js"],
    symlinks: false,
    cacheWithContext: false,
  },
  output: {
    libraryTarget: "commonjs",
    filename: "index.js",
    path: path.resolve(__dirname, "dist", "src"),
  },
  stats: "errors-warnings",
  target: "node",
  externals: [nodeExternals()],
  module: {
    rules: [
      {
        test: /\.(tsx?)$/,
        loader: "ts-loader",
        options: {
          configFile: path.resolve(__dirname, "tsconfig.json"),
        },
        exclude: path.resolve(__dirname, "node_modules"),
      },
    ],
  },
  mode: "development",
};
