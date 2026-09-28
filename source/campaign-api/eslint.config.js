const { ESLint } = require("eslint");
const path = require("path");

module.exports = [
    {
        ignores: ["node_modules/**", "dist/**", "build/**"], // Ignore specific directories
    },
    {
        files: ["src/**/*.ts", "src/**/*.js"], // Specify files to lint
        languageOptions: {
            ecmaVersion: 2021, // ECMAScript version
            sourceType: "module", // Use ES modules
            parser: require("@typescript-eslint/parser"), // Specify TypeScript parser
        },
        plugins: {
            "@typescript-eslint": require("@typescript-eslint/eslint-plugin"),
            // prettier: require("eslint-plugin-prettier"), // Optional: for Prettier integration
        },
        rules: {
            // Define custom rules here
            "@typescript-eslint/no-unused-vars": "warn",
            // "prettier/prettier": "error", // Optional: enforce Prettier formatting
            "@typescript-eslint/naming-convention": [
                "error",
                { "selector": "variable", "format": ["camelCase"] },
                { "selector": "typeLike", "format": ["PascalCase"] },
                { "selector": "variable", "modifiers": ["const"], "format": ["camelCase", "UPPER_CASE"] }
            ]

        },
    },
];
