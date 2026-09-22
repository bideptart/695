"use strict";

/* Shared runtime for the two C12 pre-flight reports: timeouts, loud failure,
 * and output that survives a pipe.
 *
 * WHY IT EXISTS. On 22 September 2026 c12-extension-collisions.js appeared to
 * hang on 181 for 43 minutes at 0.0% CPU with no query in the processlist. It
 * had not hung. Its first query failed within seconds with "Unknown column
 * 'extension_pool_start'", the rejection was caught by a handler that only set
 * process.exitCode, db.end() was never reached, and the open mysql socket held
 * the event loop open forever. The single error line was then swallowed by the
 * caller's `| tail -45`. Three separate faults, each of which this file fixes:
 *
 *   1. NEVER HANG. Every query is raced against a timer, and the whole run
 *      against a second one. On either, the connection is destroyed and the
 *      process EXITS - it does not wait for the loop to drain.
 *   2. FAIL LOUDLY. An error prints a banner to stderr AND to stdout, names
 *      the query that failed, and exits non-zero. A report that dies must not
 *      be mistakable for a report that is thinking.
 *   3. SURVIVE A PIPE. Everything is written with fs.writeSync, so a
 *      process.exit() cannot truncate buffered output, and `| tail` cannot lose
 *      the line that matters.
 */

const fs = require("fs");

/* mysql2 lives in the SERVICE's node_modules, not beside these files, and node
   resolves from the script's own path rather than the working directory. A
   bare MODULE_NOT_FOUND stack here is the same species of unreadable failure
   as the hang: it says nothing about what to do. */
let mysql;
try {
    mysql = require("mysql2/promise");
} catch (error) {
    const out = (line) => { fs.writeSync(1, `${line}\n`); fs.writeSync(2, `${line}\n`); };
    out("");
    out("=".repeat(70));
    out("THIS REPORT CANNOT START. It needs mysql2, which lives in the service's");
    out("own node_modules, not beside this script.");
    out("");
    out("  NODE_PATH=/var/www/prod/default-api/node_modules \\");
    out("  node scripts/c12-extension-collisions.js");
    out("");
    out("and the service's .env sourced into the shell for DB_HOST / DB_USER /");
    out("DB_PASSWORD / DB_NAME. Never echo them.");
    out("=".repeat(70));
    process.exit(1);
}

const CONNECT_TIMEOUT_MS = Number(process.env.C12_CONNECT_TIMEOUT_MS || 10000);
const QUERY_TIMEOUT_MS = Number(process.env.C12_QUERY_TIMEOUT_MS || 30000);
const OVERALL_TIMEOUT_MS = Number(process.env.C12_OVERALL_TIMEOUT_MS || 300000);

/* Unbuffered on purpose: a pipe makes process.stdout asynchronous, and
   process.exit() then drops whatever has not flushed. */
const say = (line = "") => fs.writeSync(1, `${line}\n`);
const warn = (line = "") => fs.writeSync(2, `${line}\n`);

const fail = (what, error) => {
    const detail = error && (error.sqlMessage || error.message) ? (error.sqlMessage || error.message) : String(error);
    const code = error && error.code ? ` [${error.code}]` : "";
    const banner = "=".repeat(70);
    for (const out of [warn, say]) {
        out("");
        out(banner);
        out(`THIS REPORT FAILED. It did not finish, and it did not hang.`);
        out(`  while: ${what}`);
        out(`  error: ${detail}${code}`);
        out(banner);
    }
};

const connect = async () => {
    /* connectTimeout is mysql2's own; the race covers a socket that connects
       and then says nothing, which the option does not. */
    const options = {
        host: process.env.DB_HOST || "127.0.0.1",
        port: Number(process.env.DB_PORT || 3306),
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        database: process.env.DB_NAME || "mycountrymobile_db",
        connectTimeout: CONNECT_TIMEOUT_MS,
    };
    return raced(mysql.createConnection(options), CONNECT_TIMEOUT_MS, `connecting to ${options.host}:${options.port}`);
};

/* mysql2's promise API has no per-query timeout, so this is the one that
   actually stops a wait. MAX_EXECUTION_TIME below is the server-side half. */
const raced = (promise, ms, what) => {
    let timer;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(Object.assign(new Error(
            `timed out after ${ms} ms`), { code: "C12_TIMEOUT", what })), ms);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
};

/* A run that has stopped making progress for any reason at all - a lock, a
   DNS stall, a promise nobody settles - ends here rather than at 43 minutes. */
const armOverallTimeout = (db) => setTimeout(() => {
    fail(`the whole report (over ${OVERALL_TIMEOUT_MS} ms)`,
        new Error("no result, and no error either"));
    try { if (db && db.destroy) db.destroy(); } catch (ignored) { /* exiting anyway */ }
    process.exit(1);
}, OVERALL_TIMEOUT_MS);

/* Whether a column is really there. Used instead of catching ER_BAD_FIELD_ERROR
   after the fact, because by then the connection state is somebody else's
   problem and the report has already half-run. */
const columnsPresent = async (db, table, columns) => {
    const [rows] = await query(db,
        "SELECT COLUMN_NAME FROM information_schema.columns "
        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME IN ("
        + columns.map(() => "?").join(", ") + ")",
        [table, ...columns], `checking which of ${table}.${columns.join("/")} exist`);
    const found = new Set(rows.map((row) => row.COLUMN_NAME));
    return columns.filter((name) => found.has(name));
};

const query = async (db, sql, args, what) => {
    const withLimit = /^\s*select/i.test(sql)
        ? `SELECT /*+ MAX_EXECUTION_TIME(${QUERY_TIMEOUT_MS}) */ ${sql.replace(/^\s*select\s+/i, "")}`
        : sql;
    return raced(db.execute(withLimit, args || []), QUERY_TIMEOUT_MS, what || sql.slice(0, 80));
};

/* db.query, not db.execute: a cross-schema table name cannot be a placeholder,
   so these are the statements that interpolate an identifier. */
const rawQuery = async (db, sql, what) => raced(db.query(sql), QUERY_TIMEOUT_MS, what || sql.slice(0, 80));

/* The whole wrapper. Anything the body throws lands here, is named, and the
   process EXITS - it never returns to an event loop holding a mysql socket. */
const run = async (body) => {
    let db = null;
    let guard = null;
    try {
        db = await connect();
        guard = armOverallTimeout(db);
        await body(db);
        clearTimeout(guard);
        await raced(db.end(), CONNECT_TIMEOUT_MS, "closing the connection");
        process.exit(process.exitCode || 0);
    } catch (error) {
        if (guard) clearTimeout(guard);
        fail(error && error.what ? error.what : "running the report", error);
        try { if (db && db.destroy) db.destroy(); } catch (ignored) { /* exiting anyway */ }
        process.exit(1);
    }
};

module.exports = {
    CONNECT_TIMEOUT_MS, QUERY_TIMEOUT_MS, OVERALL_TIMEOUT_MS,
    say, warn, fail, query, rawQuery, columnsPresent, run,
};
