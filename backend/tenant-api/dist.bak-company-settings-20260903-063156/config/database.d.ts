import { Sequelize } from "sequelize";
declare const getSequelizeInstance: (tenantDbName: string) => Sequelize;
export declare const getSequelizeInstanceCache: (dbName: string) => Sequelize;
export default getSequelizeInstance;
