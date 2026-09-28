import mysql from 'mysql2/promise';
import { config } from '../config/env';

let controlPool: mysql.Pool | null = null;
let mainPool: mysql.Pool | null = null;

function make(database: string): mysql.Pool {
  const c = config().db;
  return mysql.createPool({
    host: c.host,
    port: c.port,
    user: c.user,
    password: c.password,
    database,
    waitForConnections: true,
    connectionLimit: c.connectionLimit,
    timezone: 'Z',
    dateStrings: false,
    supportBigNumbers: true,
    bigNumberStrings: false,
    namedPlaceholders: false,
  });
}

/** mcm_control — everything this service owns. */
export function control(): mysql.Pool {
  if (controlPool === null) controlPool = make(config().db.controlDatabase);
  return controlPool;
}

/** mycountrymobile_db — read, plus the service_status columns from contract 3.5. */
export function main(): mysql.Pool {
  if (mainPool === null) mainPool = make(config().db.mainDatabase);
  return mainPool;
}

export async function closePools(): Promise<void> {
  const pools = [controlPool, mainPool].filter((p): p is mysql.Pool => p !== null);
  controlPool = null;
  mainPool = null;
  await Promise.all(pools.map((p) => p.end()));
}
