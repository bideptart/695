"use strict";

const { sequelize } = require("/var/www/prod/default-api/dist/config/database");

const asObject = (value) => {
  if (value && typeof value === "object") return value;
  if (typeof value !== "string" || !value.trim()) return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
};

(async () => {
  const [rows] = await sequelize.query(
    "SELECT extension, site_uuid, settings FROM users WHERE deleted_at IS NULL",
  );
  const counts = {
    users: rows.length,
    extensions: 0,
    with_site: 0,
    numeric_pin_4_to_10: 0,
    missing_pin: 0,
    invalid_or_weak_pin: 0,
  };
  const length_buckets = {};
  rows.forEach((row) => {
    if (String(row.extension || "").trim()) counts.extensions += 1;
    if (String(row.site_uuid || "").trim()) counts.with_site += 1;
    const settings = asObject(row.settings);
    const voicemail = asObject(settings.voicemail_pin);
    const pin = String(voicemail.value || "").trim();
    if (!pin) counts.missing_pin += 1;
    else if (/^[0-9]{4,10}$/.test(pin)) counts.numeric_pin_4_to_10 += 1;
    else counts.invalid_or_weak_pin += 1;
    const bucket = pin ? String(pin.length) : "missing";
    length_buckets[bucket] = (length_buckets[bucket] || 0) + 1;
  });
  console.log(JSON.stringify({ counts, length_buckets }, null, 2));
  await sequelize.close();
})().catch(async (error) => {
  console.error(error && error.message ? error.message : error);
  try {
    await sequelize.close();
  } catch {}
  process.exit(1);
});
