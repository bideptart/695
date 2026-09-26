"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const ThrowException_1 = __importDefault(require("../errors/ThrowException"));
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
const sequelize_1 = require("sequelize");
const host = process.env.DB_HOST || "localhost";
const user = process.env.DB_USER || "";
const password = process.env.DB_PASSWORD || "";
const logging = false;
class TenantDatabaseService {
    static createDatabase(dbName) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                // return false;
                const sequelizeConCreateDb = new sequelize_1.Sequelize('', user, password, {
                    host: host,
                    dialect: "mysql",
                    port: Number(process.env.DB_PORT),
                    logging,
                    define: {
                        charset: 'utf8mb4',
                        collate: 'utf8mb4_unicode_ci',
                    },
                });
                // Create the tenant database
                const createDbQuery = `CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`;
                yield sequelizeConCreateDb.query(createDbQuery);
                yield sequelizeConCreateDb.close();
                // Connect to the tenant database
                const sequelizeConCreateTables = new sequelize_1.Sequelize(dbName, user, password, {
                    host: host,
                    dialect: "mysql",
                    port: Number(process.env.DB_PORT),
                    logging,
                    define: {
                        charset: 'utf8mb4',
                        collate: 'utf8mb4_unicode_ci',
                    },
                });
                // Step 4: Run migrations for the tenant database
                const migrationPath = path_1.default.join(__dirname, "./../../migrations/tenant"); // Path to tenant migrations
                const migrationFiles = fs_1.default
                    .readdirSync(migrationPath)
                    .filter((file) => file.endsWith(".js"));
                for (const migrationFile of migrationFiles) {
                    const migration = require(path_1.default.join(migrationPath, migrationFile));
                    try {
                        yield migration.up(sequelizeConCreateTables.getQueryInterface(), sequelize_1.Sequelize);
                    }
                    catch (error) {
                        console.error(`Error running migration ${migrationFile}: ${error.message}`);
                        throw error; // Re-throw to stop further processing
                    }
                }
                // Step 5: Run seeders for the tenant database
                const seederPath = path_1.default.join(__dirname, "./../../seeders"); // Adjust if different
                const seederFiles = fs_1.default
                    .readdirSync(seederPath)
                    .filter((file) => file.endsWith(".js"));
                for (const seederFile of seederFiles) {
                    const seeder = require(path_1.default.join(seederPath, seederFile));
                    try {
                        yield seeder.up(sequelizeConCreateTables.getQueryInterface(), sequelize_1.Sequelize);
                    }
                    catch (error) {
                        console.error(`Error running seeder ${seederFile}: ${error.message}`);
                        throw error; // Stop on seeder failure
                    }
                }
            }
            catch (error) {
                const typedError = error;
                console.error("Error creating database:", typedError === null || typedError === void 0 ? void 0 : typedError.message);
                throw new ThrowException_1.default(`Error in creating user (DB).`);
            }
        });
    }
}
exports.default = TenantDatabaseService;
