"use strict";
/* Separate mysql2 pool for mcm_control, with append-only audit grants.
   Connects using PLATFORM_GATE_DB_* environment variables, never the app's
   Sequelize connection. Fails CLOSED: if env is unset, the main-schema name
   is unset, the pool cannot connect, or the main schema does not answer for
   `companies` at boot, the service refuses to start. D-PA2-13. */
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.initPlatformGateDb = initPlatformGateDb;
exports.closePlatformGateDb = closePlatformGateDb;
exports.createRawQuery = createRawQuery;
const promise_1 = require("mysql2/promise");
const store_1 = require("./store");
const envVar = (name) => process.env[name];
function gateEnvUnset() {
    const names = ["PLATFORM_GATE_DB_HOST", "PLATFORM_GATE_DB_PORT", "PLATFORM_GATE_DB_USER", "PLATFORM_GATE_DB_PASSWORD", "PLATFORM_GATE_DB_NAME", "PLATFORM_GATE_MAIN_DB_NAME"];
    return names.filter(n => { var _a; return !((_a = envVar(n)) === null || _a === void 0 ? void 0 : _a.trim()); });
}
let pool = null;
/* Creates the gate's own mysql2 pool. Called at boot; refuses to start if
   env is unset, the connection fails, or the main schema does not carry a
   readable `companies` table (D-PA2-13: store.ts qualifies every main-table
   read with this same schema name, so a wrong or missing schema here would
   otherwise only surface later, as a 403 on every company-scoped route). */
function initPlatformGateDb() {
    return __awaiter(this, void 0, void 0, function* () {
        var _a, _b;
        const unset = gateEnvUnset();
        if (unset.length > 0) {
            throw new Error(`platformGate: PLATFORM_GATE_DB_* environment variables not set. ` +
                `Missing: ${unset.join(", ")}. Refusing to start.`);
        }
        const host = envVar("PLATFORM_GATE_DB_HOST").trim();
        const port = Number(envVar("PLATFORM_GATE_DB_PORT").trim());
        const user = envVar("PLATFORM_GATE_DB_USER").trim();
        const password = envVar("PLATFORM_GATE_DB_PASSWORD").trim();
        const database = envVar("PLATFORM_GATE_DB_NAME").trim();
        const mainSchema = (0, store_1.mainSchemaName)();
        pool = (0, promise_1.createPool)({
            host, port, user, password, database,
            waitForConnections: true,
            connectionLimit: 10,
            queueLimit: 0,
            timezone: "+00:00",
        });
        try {
            const conn = yield pool.getConnection();
            conn.release();
            console.log(`platformGate: connected to mcm_control at ${host}:${port} as '${user}'`);
        }
        catch (err) {
            const msg = (_a = err === null || err === void 0 ? void 0 : err.message) !== null && _a !== void 0 ? _a : String(err);
            yield pool.end().catch(() => undefined); // don't leak the pool on a refused boot
            pool = null;
            throw new Error(`platformGate: could not connect to mcm_control using PLATFORM_GATE_DB_* env vars. ${msg}. Refusing to start.`);
        }
        try {
            const conn = yield pool.getConnection();
            try {
                yield conn.query(`SELECT 1 FROM \`${mainSchema}\`.\`companies\` LIMIT 1`);
            }
            finally {
                conn.release();
            }
            console.log(`platformGate: main schema '${mainSchema}' probed, companies is readable`);
        }
        catch (err) {
            const msg = (_b = err === null || err === void 0 ? void 0 : err.message) !== null && _b !== void 0 ? _b : String(err);
            yield pool.end().catch(() => undefined); // don't leak the pool on a refused boot
            pool = null;
            throw new Error(`platformGate: PLATFORM_GATE_MAIN_DB_NAME='${mainSchema}' does not answer ` +
                `"SELECT 1 FROM \`${mainSchema}\`.\`companies\` LIMIT 1". ${msg}. Refusing to start.`);
        }
    });
}
function ensurePool() {
    if (!pool)
        throw new Error("platformGate: db not initialised (call initPlatformGateDb at boot)");
    return pool;
}
/* Not called in production (the process exits with the pool open); exists so
   tests can close it and let node exit instead of hanging on an open socket. */
function closePlatformGateDb() {
    return __awaiter(this, void 0, void 0, function* () {
        if (pool) {
            yield pool.end();
            pool = null;
        }
    });
}
/* Implements RawQuery for mysql2, pinning one connection for the life of
   the work (for the audit chain's GET_LOCK + tail read + insert). */
function createRawQuery() {
    return {
        query(sql, options) {
            return __awaiter(this, void 0, void 0, function* () {
                var _a, _b;
                const p = ensurePool();
                const conn = options === null || options === void 0 ? void 0 : options.transaction;
                if (conn) {
                    const repl = (_a = options === null || options === void 0 ? void 0 : options.replacements) !== null && _a !== void 0 ? _a : [];
                    const [rows] = yield conn.execute(sql, repl);
                    return [rows]; /* Sequelize-compatible: returns [rows] */
                }
                const poolConn = yield p.getConnection();
                try {
                    const repl = (_b = options === null || options === void 0 ? void 0 : options.replacements) !== null && _b !== void 0 ? _b : [];
                    const [rows] = yield poolConn.execute(sql, repl);
                    return [rows];
                }
                finally {
                    poolConn.release();
                }
            });
        },
        transaction(work) {
            return __awaiter(this, void 0, void 0, function* () {
                const p = ensurePool();
                const conn = yield p.getConnection();
                try {
                    yield conn.beginTransaction();
                    try {
                        const result = yield work(conn);
                        yield conn.commit();
                        return result;
                    }
                    catch (err) {
                        yield conn.rollback().catch(() => undefined);
                        throw err;
                    }
                }
                finally {
                    conn.release();
                }
            });
        },
    };
}
