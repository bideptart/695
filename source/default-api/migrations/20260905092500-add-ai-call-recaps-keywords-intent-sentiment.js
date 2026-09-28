"use strict";

/* ai_call_recaps.keywords TEXT NULL, .intent VARCHAR(120) NULL,
 * .sentiment_positive/.sentiment_neutral/.sentiment_negative TINYINT UNSIGNED NULL.
 *
 * Widens the recap the "Call Intelligence" panel (src/pages/phone/transcript-info.tsx)
 * reads, on top of the summary/action_items/purpose/outcome that already
 * existed. All four are produced by the same model call in
 * AiCallRecapService.generateRecap - see that file for why this table lives
 * in the main database rather than per-tenant.
 *
 * AiCallRecapService.ts also self-heals this via its own ensureColumns() at
 * runtime, so a box that never runs migrations still gets these columns. This
 * migration exists for the boxes that do.
 *
 * Safe to run twice: each column is added only if the table lacks it.
 */

const COLUMNS = [
  { name: "keywords", type: "TEXT" },
  { name: "intent", type: "VARCHAR(120)" },
  { name: "sentiment_positive", type: "TINYINT UNSIGNED" },
  { name: "sentiment_neutral", type: "TINYINT UNSIGNED" },
  { name: "sentiment_negative", type: "TINYINT UNSIGNED" },
];

const TABLE = "ai_call_recaps";

async function presentColumns(queryInterface) {
  const described = await queryInterface.describeTable(TABLE);
  return new Set(Object.keys(described || {}).map((c) => c.toLowerCase()));
}

async function up(queryInterface) {
  const have = await presentColumns(queryInterface);
  for (const col of COLUMNS) {
    if (have.has(col.name)) {
      console.log(`[ai-call-recaps-keywords-intent-sentiment] ${TABLE}.${col.name} already present, skipped`);
      continue;
    }
    await queryInterface.sequelize.query(`ALTER TABLE \`${TABLE}\` ADD COLUMN \`${col.name}\` ${col.type} NULL`);
    console.log(`[ai-call-recaps-keywords-intent-sentiment] added ${TABLE}.${col.name}`);
  }
}

async function down(queryInterface) {
  const have = await presentColumns(queryInterface);
  for (const col of COLUMNS) {
    if (!have.has(col.name)) continue;
    await queryInterface.sequelize.query(`ALTER TABLE \`${TABLE}\` DROP COLUMN \`${col.name}\``);
    console.log(`[ai-call-recaps-keywords-intent-sentiment] dropped ${TABLE}.${col.name}`);
  }
}

module.exports = { up, down, COLUMNS };
