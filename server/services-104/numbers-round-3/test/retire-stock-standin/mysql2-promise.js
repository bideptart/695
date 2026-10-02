"use strict";
/* A stand-in for the database, for retire-released-stock.test.sh - put in the
 * sandbox as node_modules/mysql2/promise.js, where the script under test finds
 * it. It keeps three tables in a JSON file (STANDIN_DB), answers exactly the
 * statements the script makes, and REFUSES any other - so a statement the
 * script gains later fails the test until it is known here. Every statement is
 * appended to STANDIN_LOG, one word a line, for the test to read.
 *
 *   a write outside a transaction     refused: the script writes through one
 *   commit                            the tables are written back to the file
 *   rollback, or the process ending   nothing is written back
 *
 * Two things a test can make happen:
 *   STANDIN_CHANGE_AT_LOCK=<uuid>     when the rows are read again, locked,
 *                                     that stock row has just been sold - as
 *                                     if somebody bought it while the script
 *                                     was running
 *   STANDIN_UPDATE_MISSES=1           the first UPDATE changes no row
 */
const fs = require("fs");

const flat = (sql) => String(sql).replace(/\s+/g, " ").trim();
const note = (word) => fs.appendFileSync(process.env.STANDIN_LOG, `${word}\n`);
const load = () => JSON.parse(fs.readFileSync(process.env.STANDIN_DB, "utf8"));
const byNumber = (a, b) => String(a.did_number).localeCompare(String(b.did_number));

exports.createConnection = async (config) => {
    note(`connect database=${config && config.database ? "given" : "missing"}`);
    let tables = load();
    let inTransaction = false;
    let missed = false;
    const STOCK = "SELECT uuid, did_number, status, status_note, company_uuid, sold_at, held_until, held_by, updated_at FROM did_inventory WHERE status IN ('free', 'sold') ORDER BY did_number";
    return {
        query: async (sql, values = []) => {
            const text = flat(sql);
            if (text === "SELECT COLUMN_TYPE AS type FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'did_inventory' AND COLUMN_NAME = 'status'") {
                note("select schema");
                return [tables.column_type ? [{ type: tables.column_type }] : []];
            }
            if (text === STOCK || text === `${STOCK} FOR UPDATE`) {
                const locked = text.endsWith("FOR UPDATE");
                note(locked ? "select stock for-update" : "select stock");
                if (locked && !inTransaction) throw new Error("a locking read outside a transaction");
                if (locked && process.env.STANDIN_CHANGE_AT_LOCK) {
                    const row = tables.did_inventory.find((one) => one.uuid === process.env.STANDIN_CHANGE_AT_LOCK);
                    if (row) Object.assign(row, { status: "sold", company_uuid: "c0000000-0000-4000-8000-00000000000f" });
                }
                return [tables.did_inventory.filter((row) => ["free", "sold"].includes(row.status)).sort(byNumber).map((row) => Object.assign({}, row))];
            }
            if (text === "SELECT did_number, company_uuid, deleted_at FROM did_numbers WHERE did_number IN (?)") {
                note("select numbers");
                return [tables.did_numbers.filter((row) => values[0].includes(row.did_number)).map((row) => ({ did_number: row.did_number, company_uuid: row.company_uuid, deleted_at: row.deleted_at }))];
            }
            if (text === "SELECT did_number FROM deleted_did_numbers WHERE did_number IN (?)") {
                note("select archive");
                return [tables.deleted_did_numbers.filter((row) => values[0].includes(row.did_number)).map((row) => ({ did_number: row.did_number }))];
            }
            if (text === "UPDATE did_inventory SET status = ?, company_uuid = ?, status_note = ?, held_until = NULL, held_by = NULL, updated_at = NOW() WHERE uuid = ? AND status = 'free'") {
                note("update stock");
                if (!inTransaction) throw new Error("a write outside a transaction");
                if (process.env.STANDIN_UPDATE_MISSES === "1" && !missed) { missed = true; return [{ affectedRows: 0 }]; }
                const [status, company, statusNote, uuid] = values;
                const hit = tables.did_inventory.filter((row) => row.uuid === uuid && row.status === "free");
                for (const row of hit) Object.assign(row, { status, company_uuid: company, status_note: statusNote, held_until: null, held_by: null, updated_at: "2026-10-02 13:00:00" });
                return [{ affectedRows: hit.length }];
            }
            if (text === "SELECT uuid, did_number, status, company_uuid, status_note FROM did_inventory WHERE uuid IN (?) ORDER BY did_number") {
                note("select changed");
                return [tables.did_inventory.filter((row) => values[0].includes(row.uuid)).sort(byNumber).map((row) => ({ uuid: row.uuid, did_number: row.did_number, status: row.status, company_uuid: row.company_uuid, status_note: row.status_note }))];
            }
            note("UNKNOWN");
            throw new Error(`the stand-in database does not know this statement: ${text.slice(0, 160)}`);
        },
        beginTransaction: async () => { note("begin"); if (inTransaction) throw new Error("a second transaction"); inTransaction = true; },
        commit: async () => { note("commit"); inTransaction = false; fs.writeFileSync(process.env.STANDIN_DB, `${JSON.stringify(tables, null, 1)}\n`); },
        rollback: async () => { note("rollback"); inTransaction = false; tables = load(); },
        end: async () => { note("end"); },
    };
};
