import ThrowException from "@/errors/ThrowException";
import path from "path";
import fs from "fs";
import { Sequelize } from "sequelize";

const host: string = process.env.DB_HOST || "localhost";
const user: string = process.env.DB_USER || "";
const password: string = process.env.DB_PASSWORD || "";
const logging: boolean = false;

export default class TenantDatabaseService {
  public static async createDatabase(dbName: string): Promise<any> {
    try {
      // return false;

      const sequelizeConCreateDb = new Sequelize('', user, password, {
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

      await sequelizeConCreateDb.query(createDbQuery);
      await sequelizeConCreateDb.close();

      // Connect to the tenant database
      const sequelizeConCreateTables = new Sequelize(dbName, user, password, {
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
      const migrationPath = path.join(__dirname, "./../../migrations/tenant"); // Path to tenant migrations
      const migrationFiles = fs
        .readdirSync(migrationPath)
        .filter((file) => file.endsWith(".js"));

      for (const migrationFile of migrationFiles) {
        const migration = require(path.join(migrationPath, migrationFile));

        try {
          await migration.up(
            sequelizeConCreateTables.getQueryInterface(),
            Sequelize
          );
        } catch (error: any) {
          console.error(
            `Error running migration ${migrationFile}: ${error.message}`
          );
          throw error; // Re-throw to stop further processing
        }
      }

      // Step 5: Run seeders for the tenant database
      const seederPath = path.join(__dirname, "./../../seeders"); // Adjust if different

      const seederFiles = fs
        .readdirSync(seederPath)
        .filter((file) => file.endsWith(".js"));

      for (const seederFile of seederFiles) {
        const seeder = require(path.join(seederPath, seederFile));
        try {
          await seeder.up(
            sequelizeConCreateTables.getQueryInterface(),
            Sequelize
          );
        } catch (error: any) {
          console.error(`Error running seeder ${seederFile}: ${error.message}`);
          throw error; // Stop on seeder failure
        }
      }

    } catch (error: unknown) {
      const typedError = error as { message: string;[key: string]: any };
      console.error("Error creating database:", typedError?.message);
      throw new ThrowException(`Error in creating user (DB).`);
    }
  }
}
