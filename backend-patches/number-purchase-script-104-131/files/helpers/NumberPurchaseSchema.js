"use strict";
/* number-purchase-script-104-131 - tables for buying numbers and for the purchase record.
 *
 *   admin_number_purchases        one row per request: plan -> quote -> code -> run -> record
 *   number_purchase_records       the purchase record (vendor bill): one per approved run, numbered
 *                                 PUR-<year>-<6 digits>, gapless, assigned only when it is issued
 *   number_purchase_record_lines  one line per number the run touched
 *   number_purchase_record_seq    the per-year counter behind the gapless number
 *   did_inventory.purchase_request_uuid   which request put a number on the shelf
 *
 * Records and lines are append-only. The code never updates or deletes them; on a server that
 * allows it, BEFORE UPDATE / BEFORE DELETE triggers make the database refuse too (ensure() reports
 * whether the triggers are in place - creating them can need a privilege the app user lacks).
 * Money is stored as integer micros (1 USD = 1,000,000), the same convention as the PA-7 ledger,
 * so these records can later be posted to it without rounding.
 *
 * ensure(q) takes q(sql, params) -> rows, so the API (Sequelize) and the runner (mysql2) share it. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ensure = exports.TABLES = void 0;

const TABLES = {
    requests: `create table if not exists admin_number_purchases (
        id bigint unsigned not null auto_increment primary key,
        uuid varchar(36) not null unique,
        org_id varchar(36) null,
        admin_uuid varchar(36) not null,
        admin_email varchar(255) null,
        quantity int not null,
        country varchar(8) not null,
        region varchar(100) null,
        did_type varchar(16) not null,
        status varchar(24) not null,
        otp_hash char(64) null,
        otp_expires_at datetime null,
        otp_attempts int not null default 0,
        otp_sends int not null default 0,
        last_sent_at datetime null,
        approver_email varchar(255) not null,
        verified_at datetime null,
        result json null,
        error varchar(500) null,
        created_at datetime not null default current_timestamp,
        updated_at datetime not null default current_timestamp on update current_timestamp,
        key idx_anp_admin (admin_uuid, created_at),
        key idx_anp_status (status)
    )`,
    records: `create table if not exists number_purchase_records (
        id bigint unsigned not null auto_increment primary key,
        record_no varchar(20) not null unique,
        request_uuid varchar(36) not null unique,
        vendor varchar(32) not null,
        currency char(3) not null default 'USD',
        requested_by_uuid varchar(36) not null,
        requested_by_email varchar(255) null,
        approved_via varchar(255) not null,
        approved_at datetime null,
        plan json not null,
        quote_count int not null,
        quote_setup_micros bigint not null,
        quote_monthly_micros bigint not null,
        count_bought int not null,
        count_failed_charged int not null,
        count_failed int not null,
        count_released int not null,
        setup_micros bigint not null,
        monthly_micros bigint not null,
        balance_before_micros bigint null,
        balance_after_micros bigint null,
        carrier_charge_micros bigint null,
        outcome varchar(16) not null,
        run_started_at datetime null,
        run_finished_at datetime null,
        notes varchar(1000) null,
        issued_at datetime not null default current_timestamp,
        key idx_npr_issued (issued_at)
    )`,
    lines: `create table if not exists number_purchase_record_lines (
        id bigint unsigned not null auto_increment primary key,
        record_id bigint unsigned not null,
        line_no int not null,
        outcome varchar(16) not null,
        did_number varchar(32) null,
        did_type varchar(16) not null,
        region varchar(100) null,
        area_code varchar(10) null,
        area_name varchar(100) null,
        setup_micros bigint not null,
        monthly_micros bigint not null,
        didww_order_id varchar(64) null,
        didww_did_id varchar(64) null,
        inventory_uuid varchar(36) null,
        note varchar(255) null,
        unique key uq_nprl (record_id, line_no),
        key idx_nprl_number (did_number)
    )`,
    seq: `create table if not exists number_purchase_record_seq (
        year int not null primary key,
        last_no int not null
    )`,
};
exports.TABLES = TABLES;

/* columns added to admin_number_purchases after its first version (number-purchase-otp-104-131) */
const REQUEST_COLUMNS = [
    ["plan", "json null"],
    ["approved_plan", "json null"],
    ["quote", "json null"],
    ["max_unit_setup", "decimal(12,4) null"],
    ["max_unit_monthly", "decimal(12,4) null"],
    ["run_mode", "varchar(12) null"],
    ["runner_pid", "int null"],
    ["run_started_at", "datetime null"],
    ["run_finished_at", "datetime null"],
    ["progress", "json null"],
    ["record_no", "varchar(20) null"],
    ["log_path", "varchar(255) null"],
];

const TRIGGERS = [
    ["trg_npr_no_update", "number_purchase_records", "update"],
    ["trg_npr_no_delete", "number_purchase_records", "delete"],
    ["trg_nprl_no_update", "number_purchase_record_lines", "update"],
    ["trg_nprl_no_delete", "number_purchase_record_lines", "delete"],
];

let done = false;
/** Creates what is missing. Returns { triggers: true|false, message } - never throws for triggers. */
const ensure = async (q) => {
    if (done) return done;
    for (const sql of Object.values(TABLES)) await q(sql, []);
    const cols = (await q("select column_name c from information_schema.columns where table_schema = database() and table_name = 'admin_number_purchases'", [])).map((r) => String(r.c || r.COLUMN_NAME).toLowerCase());
    for (const [name, type] of REQUEST_COLUMNS) if (!cols.includes(name)) await q(`alter table admin_number_purchases add column ${name} ${type}`, []);
    const inv = (await q("select column_name c from information_schema.columns where table_schema = database() and table_name = 'did_inventory' and column_name = 'purchase_request_uuid'", []));
    const invTable = (await q("select count(*) n from information_schema.tables where table_schema = database() and table_name = 'did_inventory'", []))[0];
    if (Number(invTable.n) && !inv.length) {
        await q("alter table did_inventory add column purchase_request_uuid varchar(36) null, add key idx_inv_purchase_request (purchase_request_uuid)", []);
    }
    const have = (await q("select trigger_name t from information_schema.triggers where trigger_schema = database() and trigger_name like 'trg_npr%'", [])).map((r) => r.t || r.TRIGGER_NAME);
    let triggers = true, message = "triggers in place";
    for (const [name, table, op] of TRIGGERS) {
        if (have.includes(name)) continue;
        try {
            await q(`create trigger ${name} before ${op} on ${table} for each row signal sqlstate '45000' set message_text = 'Purchase records are append-only'`, []);
        }
        catch (e) {
            triggers = false;
            message = `triggers not created (${String((e && e.message) || e).slice(0, 160)}); the code still never updates or deletes records`;
        }
    }
    done = { triggers, message };
    return done;
};
exports.ensure = ensure;
