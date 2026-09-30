#!/usr/bin/env node
/* One-off backfill of did_numbers.owner_type / owner_uuid from the routing blob
 * (audit row 1.11). Run on the API host from the default-api directory AFTER
 * patch_number_owner.py, so the columns exist and the hooks keep them current
 * from then on:
 *
 *     cd /var/www/prod/default-api && node /root/patches-staged/backfill_number_owner.js [--dry-run]
 *
 * Uses the app's own database connection (dist/config/database.js reads .env).
 * Idempotent: every row is recomputed from its routing; rows already right are
 * skipped. Prints a count per owner type. Soft-deleted rows are included so a
 * number brought back inside its cooling-off is right too. */
const path = require("path");
const { sequelize } = require(path.join(process.cwd(), "dist/config/database"));
const { QueryTypes } = require(path.join(process.cwd(), "node_modules/sequelize"));

const BY_ROUTE = { EXTENSION: "person", DEPARTMENT: "group", QUEUE: "queue", IVR: "menu", AI: "ai", PHONE: "outside", VOICEMAIL: "voicemail" };
const parse = (raw) => { if (!raw) return null; if (typeof raw === "object") return raw; try { return JSON.parse(String(raw)); } catch { return null; } };
const ownerFromRouting = (fca, user_uuid) => {
    const person = String(user_uuid || "").trim();
    if (person) return { owner_type: "person", owner_uuid: person };
    const hours = (parse(fca) || {}).call_handling && parse(fca).call_handling.business_hours;
    const type = String((hours && hours.type) || "").trim().toUpperCase();
    const owner_type = BY_ROUTE[type] || "none";
    if (owner_type === "none") return { owner_type, owner_uuid: null };
    const value = String((hours && hours.value) || "").trim();
    return { owner_type, owner_uuid: value || null };
};

(async () => {
    const dry = process.argv.includes("--dry-run");
    const [cols] = await sequelize.query("SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'did_numbers' AND COLUMN_NAME = 'owner_type'");
    if (!Number(cols[0].n)) {
        /* The model adds the columns on its first write after the restart; until
           something writes, they are not there. Same idempotent statement as the
           model, so running this first is safe. */
        if (dry) { console.log("owner_type column is missing; a real run adds it (same ALTER the model uses), then backfills"); }
        else {
            await sequelize.query("ALTER TABLE `did_numbers` ADD COLUMN `owner_type` VARCHAR(16) NULL, ADD COLUMN `owner_uuid` VARCHAR(36) NULL");
            console.log("added did_numbers.owner_type / owner_uuid");
        }
    }
    const hasCols = Number(cols[0].n) > 0 || !dry;
    const rows = await sequelize.query(hasCols ? "SELECT id, user_uuid, forward_call_actions, owner_type, owner_uuid FROM did_numbers" : "SELECT id, user_uuid, forward_call_actions, NULL AS owner_type, NULL AS owner_uuid FROM did_numbers", { type: QueryTypes.SELECT });
    const counts = {}; let changed = 0;
    for (const row of rows) {
        const owner = ownerFromRouting(row.forward_call_actions, row.user_uuid);
        counts[owner.owner_type] = (counts[owner.owner_type] || 0) + 1;
        if (row.owner_type === owner.owner_type && (row.owner_uuid || null) === owner.owner_uuid) continue;
        changed += 1;
        if (!dry) await sequelize.query("UPDATE did_numbers SET owner_type = :t, owner_uuid = :u WHERE id = :id", { replacements: { t: owner.owner_type, u: owner.owner_uuid, id: row.id }, type: QueryTypes.UPDATE });
    }
    console.log(`${rows.length} numbers read, ${changed} ${dry ? "would change" : "updated"}:`, counts);
    await sequelize.close();
})().catch((e) => { console.error(e); process.exit(1); });
