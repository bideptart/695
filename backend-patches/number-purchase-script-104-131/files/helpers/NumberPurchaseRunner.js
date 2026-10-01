"use strict";
/* number-purchase-script-104-131 - runs the stock script for one purchase request, outside the API.
 *
 *   node dist/helpers/NumberPurchaseRunner.js <request uuid> <dry|apply|finalize>     (cwd: default-api)
 *
 * Started detached by NumberPurchaseExecutor, so an API reload cannot cut a purchase in half.
 *   dry       the script's dry run for the chosen plan -> the quote (status ready / nothing_to_buy)
 *   apply     the approved plan with --apply and the quote's price ceiling -> the purchase record
 *   finalize  builds the record from the shelf rows the run tagged (used when a run died)
 *
 * Guards: one run at a time (MySQL GET_LOCK), the stock script must match its pinned sha256, the
 * request must be in the state the mode expects, a hard timeout per mode. The purchase record is
 * written in one transaction with its gapless number, and is never changed afterwards. */
require("dotenv").config();
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");
const mysql = require("mysql2/promise");
const R = require("./NumberPurchaseRules");
const Schema = require("./NumberPurchaseSchema");

const SCRIPT = process.env.NUMBER_STOCK_SCRIPT || "/opt/did-inventory/stock-inventory.js";
const SCRIPT_SHA256 = "7316a2a2fdae88ca0650f3213914aafbd2d824c3f3bb7cae54166c91388e42fc";
const LOG_DIR = process.env.NUMBER_PURCHASE_LOG_DIR || "/var/log/did-inventory";
const LOCK = "mcm_number_purchase";
const TIMEOUT_MS = { dry: 6 * 60 * 1000, apply: 25 * 60 * 1000 };
const VENDOR = "DIDWW";

const [, , UUID, MODE] = process.argv;

/* The same database the stock script writes to (it connects to 127.0.0.1:3306 with the DB_* user),
   so the shelf rows and this request can never be read from two different servers. */
const connect = () => mysql.createConnection({
    host: "127.0.0.1", port: 3306,
    user: process.env.DB_USER || process.env.DB_USERNAME, password: process.env.DB_PASSWORD || process.env.DB_PASS,
    database: process.env.DB_NAME || "mycountrymobile_db", dateStrings: true,
});

const main = async () => {
    if (!/^[0-9a-f-]{36}$/i.test(String(UUID)) || !["dry", "apply", "finalize"].includes(MODE)) throw new Error("usage: <request uuid> <dry|apply|finalize>");
    const conn = await connect();
    const q = async (sql, params = []) => (await conn.query(sql, params))[0];
    const row = async () => (await q("select * from admin_number_purchases where uuid = ?", [UUID]))[0];
    const failStatus = MODE === "dry" ? "preview_failed" : "failed";
    const [{ got }] = await q("select get_lock(?, 0) got", [LOCK]);
    try {
        if (Number(got) !== 1) {
            await q("update admin_number_purchases set status = ?, error = ?, run_finished_at = utc_timestamp() where uuid = ? and status in ('previewing','running')", [failStatus, "Another purchase run is in progress.", UUID]);
            return;
        }
        await Schema.ensure(q);
        const req = await row();
        if (!req) throw new Error("request not found");
        if (MODE === "finalize") return await finalize(q, conn, req, readEvents(req.log_path));
        const expected = MODE === "dry" ? "previewing" : "running";
        if (req.status !== expected) return; /* cancelled or superseded meanwhile */

        const sum = crypto.createHash("sha256").update(fs.readFileSync(SCRIPT)).digest("hex");
        if (sum !== SCRIPT_SHA256) {
            await q("update admin_number_purchases set status = ?, error = ?, run_finished_at = utc_timestamp() where uuid = ?", [failStatus, `The stock script on this server is not the approved version (${sum.slice(0, 12)}); nothing was run.`, UUID]);
            return;
        }
        fs.mkdirSync(LOG_DIR, { recursive: true });
        const logPath = path.join(LOG_DIR, `purchase-${UUID}-${MODE}.log`);
        await q("update admin_number_purchases set runner_pid = ?, run_mode = ?, run_started_at = utc_timestamp(), run_finished_at = null, log_path = ?, progress = null where uuid = ?", [process.pid, MODE, logPath, UUID]);

        const plan = asObject(MODE === "dry" ? req.plan : req.approved_plan);
        if (!plan) throw new Error("request has no plan");
        const args = [SCRIPT, `--plan=${JSON.stringify(plan)}`, `--request=${UUID}`];
        if (MODE === "apply") args.push("--apply", `--max-unit-setup=${Number(req.max_unit_setup)}`, `--max-unit-monthly=${Number(req.max_unit_monthly)}`);
        const { code, out, timedOut } = await runScript(args, logPath, TIMEOUT_MS[MODE], async (events) => {
            const done = events.filter((e) => e.ev === "bought").length;
            const failed = events.filter((e) => e.ev === "failed").length;
            await q("update admin_number_purchases set progress = ? where uuid = ?", [JSON.stringify({ bought: done, failed, quoted: events.filter((e) => e.ev === "quote_line").length }), UUID]);
        });
        const events = R.parseEvents(out);
        const fatal = timedOut ? "The run timed out." : (events.find((e) => e.ev === "fatal") || {}).error || (code !== 0 ? `The stock script exited with code ${code}.` : null);

        if (MODE === "dry") {
            const quote = R.quoteFromEvents(events);
            const status = fatal ? "preview_failed" : quote.count ? "ready" : "nothing_to_buy";
            await q("update admin_number_purchases set status = ?, quote = ?, error = ?, run_finished_at = utc_timestamp() where uuid = ? and status = 'previewing'", [status, JSON.stringify(quote), fatal ? String(fatal).slice(0, 500) : null, UUID]);
            return;
        }
        await finalize(q, conn, await row(), events, fatal);
    }
    finally {
        try { await q("select release_lock(?)", [LOCK]); } catch (e) { }
        await conn.end();
    }
};

/* mysql2 hands JSON columns back as objects; older rows or other drivers as strings */
const asObject = (v) => { if (v == null) return null; if (typeof v === "object") return v; try { return JSON.parse(v); } catch (e) { return null; } };
const readEvents = (logPath) => { try { return R.parseEvents(fs.readFileSync(logPath, "utf8")); } catch (e) { return []; } };

/* Runs the stock script, tees its output to the log, reports progress every 2 s. */
const runScript = (args, logPath, timeoutMs, onProgress) => new Promise((resolve) => {
    const log = fs.createWriteStream(logPath, { flags: "a" });
    const child = spawn(process.execPath, args, { cwd: process.cwd(), env: Object.assign({}, process.env, { NODE_PATH: process.env.NODE_PATH || path.join(process.cwd(), "node_modules") }), stdio: ["ignore", "pipe", "pipe"] });
    let out = "", timedOut = false, last = 0;
    const take = (d) => { const s = String(d); out += s; log.write(s); const now = Date.now(); if (now - last > 2000) { last = now; onProgress(R.parseEvents(out)).catch(() => { }); } };
    child.stdout.on("data", take);
    child.stderr.on("data", take);
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGTERM"); setTimeout(() => child.kill("SIGKILL"), 10000).unref(); }, timeoutMs);
    child.on("close", (code) => { clearTimeout(timer); log.end(); resolve({ code, out, timedOut }); });
});

/* The purchase record: from the shelf rows this request tagged (what really happened), in one
   transaction with its gapless number. Idempotent: a request gets at most one record. */
const finalize = async (q, conn, req, events, fatal = null) => {
    const existing = (await q("select record_no from number_purchase_records where request_uuid = ?", [req.uuid]))[0];
    if (existing) {
        await q("update admin_number_purchases set record_no = ?, run_finished_at = coalesce(run_finished_at, utc_timestamp()) where uuid = ?", [existing.record_no, req.uuid]);
        return;
    }
    const inv = await q("select * from did_inventory where purchase_request_uuid = ? order by id", [req.uuid]);
    const quote = asObject(req.quote) || {};
    const approved = asObject(req.approved_plan) || {};
    const bb = events.find((e) => e.ev === "balance_before"), ba = events.find((e) => e.ev === "balance_after");
    const s = R.summarise({ lines: inv.map(R.lineFromInventory), approvedCount: R.planTotal(approved), balanceBefore: bb ? R.micros(bb.balance) : null, balanceAfter: ba ? R.micros(ba.balance) : null, fatal });
    const year = new Date().getUTCFullYear();
    let recordNo;
    await conn.beginTransaction();
    try {
        await q("insert into number_purchase_record_seq (year, last_no) values (?, 0) on duplicate key update last_no = last_no", [year]);
        const [{ last_no }] = await q("select last_no from number_purchase_record_seq where year = ? for update", [year]);
        const n = Number(last_no) + 1;
        await q("update number_purchase_record_seq set last_no = ? where year = ?", [n, year]);
        recordNo = R.recordNo(year, n);
        const claimed = events.filter((e) => e.ev === "skipped" && e.reason === "claimed").length;
        const notes = [
            fatal ? `Run ended with: ${fatal}` : null,
            s.count_failed_charged ? `${s.count_failed_charged} number(s) failed after the order was placed and may be billed - repairable from the shelf row.` : null,
            claimed ? `${claimed} number(s) skipped: already on the shelf, not bought again.` : null,
        ].filter(Boolean).join(" ").slice(0, 1000) || null;
        const ins = await q(`insert into number_purchase_records (record_no, request_uuid, vendor, currency, requested_by_uuid, requested_by_email, approved_via, approved_at, plan,
            quote_count, quote_setup_micros, quote_monthly_micros, count_bought, count_failed_charged, count_failed, count_released, setup_micros, monthly_micros,
            balance_before_micros, balance_after_micros, carrier_charge_micros, outcome, run_started_at, run_finished_at, notes)
            values (?, ?, ?, 'USD', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(), ?)`, [
            recordNo, req.uuid, VENDOR, req.admin_uuid, req.admin_email, `emailed code to ${req.approver_email}`, req.verified_at, JSON.stringify(approved),
            Number(quote.count || 0), Number(quote.setup_micros || 0), Number(quote.monthly_micros || 0), s.count_bought, s.count_failed_charged, s.count_failed, s.count_released,
            s.setup_micros, s.monthly_micros, s.balance_before_micros, s.balance_after_micros, s.carrier_charge_micros, s.outcome, req.run_started_at, notes,
        ]);
        const recordId = ins.insertId;
        let i = 0;
        for (const l of s.lines) {
            await q(`insert into number_purchase_record_lines (record_id, line_no, outcome, did_number, did_type, region, area_code, area_name, setup_micros, monthly_micros, didww_order_id, didww_did_id, inventory_uuid, note)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [recordId, ++i, l.outcome, l.did_number, l.did_type, l.region, l.area_code, l.area_name, l.setup_micros, l.monthly_micros, l.didww_order_id, l.didww_did_id, l.inventory_uuid, l.note]);
        }
        const status = s.outcome === "completed" ? "completed" : s.outcome === "partial" ? "partial" : "failed";
        await q("update admin_number_purchases set status = ?, record_no = ?, error = ?, run_finished_at = utc_timestamp(), progress = ? where uuid = ?", [status, recordNo, fatal ? String(fatal).slice(0, 500) : null, JSON.stringify({ bought: s.count_bought, failed: s.count_failed + s.count_failed_charged, released: s.count_released }), req.uuid]);
        await conn.commit();
    }
    catch (e) {
        await conn.rollback();
        throw e;
    }
    /* the receipt email: after the commit, and its failure never touches the record */
    try {
        const rec = (await q("select * from number_purchase_records where record_no = ?", [recordNo]))[0];
        const lines = await q("select * from number_purchase_record_lines where record_id = ? order by line_no", [rec.id]);
        await require("./NumberPurchaseMail").send(req.org_id, `Purchase record ${recordNo}: ${rec.count_bought} of ${rec.quote_count} numbers bought`, R.receiptHtml(rec, lines), "super_admin_purchase_receipt");
    }
    catch (e) {
        console.error("numberPurchase: receipt email failed:", e && e.message);
    }
};

main().then(() => process.exit(0)).catch(async (e) => {
    console.error("numberPurchase runner:", e && e.stack);
    try {
        const conn = await connect();
        await conn.query("update admin_number_purchases set error = ?, run_finished_at = utc_timestamp() where uuid = ? and status in ('previewing','running')", [String((e && e.message) || e).slice(0, 500), UUID]);
        await conn.end();
    }
    catch (x) { }
    process.exit(1);
});
