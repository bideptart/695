#!/usr/bin/env bash
# New companies' databases come up without six call_history columns, so their
# Analytics fails with "Unknown column 'vm_target_extension'". This adds the
# migration that creates them to default-api, so every company created from now
# on has them. (Existing databases were topped up with top-up-old-tenant-schema.py.)
#
#   bash apply-tenant-call-history-columns.sh              apply (and prove it on a scratch database)
#   bash apply-tenant-call-history-columns.sh --rollback   remove the migration file again
#
# It copies one new file into /var/www/prod/default-api/migrations/tenant. Nothing
# is restarted: the migrations are read from disk each time a company is created.
set -euo pipefail

API=/var/www/prod/default-api
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FILE=20261102090000-add-quality-and-voicemail-columns-to-call-history.js
DEST=$API/migrations/tenant/$FILE

if [[ "${1:-}" == "--rollback" ]]; then
  rm -f "$DEST"
  echo "Removed $DEST. Companies created from now on are as before."
  exit 0
fi

[[ -d "$API/migrations/tenant" ]] || { echo "STOPPING: $API/migrations/tenant not found."; exit 1; }
cp -p "$HERE/tenant-migrations/$FILE" "$DEST"
node --check "$DEST"
echo "Installed $DEST"

# Prove it: build a scratch tenant database exactly as a sign-up does (every migration, in order),
# check the six columns are there, and drop ONLY that scratch database.
cd "$API"
node - <<'EOF'
const path = require("path");
const fs = require("fs");
require("dotenv").config({ path: ".env" });
const { Sequelize } = require("sequelize");
const name = `zz_migration_check_${Date.now()}`;
const opts = { host: process.env.DB_HOST, port: Number(process.env.DB_PORT), dialect: "mysql", logging: false, define: { charset: "utf8mb4", collate: "utf8mb4_unicode_ci" } };
(async () => {
  const root = new Sequelize("", process.env.DB_USER, process.env.DB_PASSWORD, opts);
  await root.query(`CREATE DATABASE \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  try {
    const db = new Sequelize(name, process.env.DB_USER, process.env.DB_PASSWORD, opts);
    const dir = path.join(process.cwd(), "migrations/tenant");
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".js"))) {
      await require(path.join(dir, f)).up(db.getQueryInterface(), Sequelize);
    }
    const cols = await db.getQueryInterface().describeTable("call_history");
    const want = ["mos", "jitter_ms", "packet_loss_pct", "quality_percentage", "rtp_packets", "vm_target_extension"];
    const missing = want.filter((c) => !cols[c]);
    console.log(missing.length ? `FAILED: still missing ${missing.join(", ")}` : "OK: a new tenant database has all six call_history columns");
    await db.close();
    if (missing.length) process.exitCode = 1;
  } finally {
    await root.query(`DROP DATABASE IF EXISTS \`${name}\``);
    await root.close();
  }
})().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
EOF
