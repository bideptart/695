"use strict";

const { createHmac } = require("crypto");
const axios = require("axios");
const dotenv = require("dotenv");
const { QueryTypes } = require("sequelize");
const { v4: uuidv4 } = require("uuid");
const { sequelize } = require("../dist/config/database");

dotenv.config({ path: process.env.IDENTITY_OUTBOX_ENV_FILE || "/etc/unified/identity-outbox.env" });
const SECRET = process.env.IDENTITY_CONSUMER_SECRET_PBX || "";
const URL = process.env.IDENTITY_PBX_RECONCILE_URL || "http://127.0.0.1:3032/reconcile/identity-profile";
const EVENT_URL = "http://127.0.0.1:3032/events/identity-profile";
const TYPE = "identity.profile.reconcile.v1";
const REPAIR = process.argv.includes("--repair");
const DETAILS = process.argv.includes("--details");

if (SECRET.length < 16) throw new Error("PBX identity consumer secret is missing");

const signedPost = async (url, body, headers) => {
  const signature = `sha256=${createHmac("sha256", SECRET).update(body).digest("hex")}`;
  const response = await axios.post(url, body, {
    timeout: 10000,
    headers: { "content-type": "application/json", "x-unified-signature": signature, ...headers },
  });
  return response.data;
};

const check = async (row) => {
  const requestId = uuidv4();
  const body = JSON.stringify({
    request_id: requestId,
    tenant_id: String(row.company_uuid),
    user_uuid: String(row.uuid),
    profile_version: Number(row.profile_version || 1),
  });
  return signedPost(URL, body, {
    "x-unified-event-id": requestId,
    "x-unified-event-type": TYPE,
    "x-unified-delivery-consumer": "pbx",
  });
};

const replayCurrentEvent = async (row) => {
  const events = await sequelize.query(
    `select event_id, event_type, payload
       from domain_outbox
      where event_type = 'identity.profile.updated.v1'
        and binary aggregate_id = binary ?
        and aggregate_version = ?
      order by id desc limit 1`,
    {
      replacements: [String(row.uuid), Number(row.profile_version || 1)],
      type: QueryTypes.SELECT,
    },
  );
  const event = events[0];
  if (!event) throw new Error(`current identity event is missing for user ${row.uuid}`);
  const body = typeof event.payload === "string" ? event.payload : JSON.stringify(event.payload);
  return signedPost(EVENT_URL, body, {
    "x-unified-event-id": String(event.event_id),
    "x-unified-event-type": String(event.event_type),
    "x-unified-delivery-consumer": "pbx",
  });
};

const orphanedDevices = async () => {
  const rows = await sequelize.query(
    `select count(*) count
       from sip_devices d
       left join users u on binary u.uuid = binary d.user_uuid and u.deleted_at is null
      where d.deleted_at is null and d.user_uuid is not null and u.uuid is null`,
    { type: QueryTypes.SELECT },
  );
  return Number(rows[0]?.count || 0);
};

const run = async () => {
  const rows = await sequelize.query(
    `select uuid, company_uuid, profile_version
       from users
      where deleted_at is null and uuid is not null and company_uuid is not null
      order by id`,
    { type: QueryTypes.SELECT },
  );
  const summary = {
    checked: rows.length,
    in_sync: 0,
    behind: 0,
    errors: 0,
    orphaned_devices: await orphanedDevices(),
    behind_reasons: { stored_version: 0, wrong_company: 0, wrong_extension: 0 },
    repair_attempted: 0,
    repair_applied: 0,
    repair_errors: 0,
    ...(DETAILS ? { behind_details: [] } : {}),
  };
  for (let index = 0; index < rows.length; index += 10) {
    const settled = await Promise.allSettled(rows.slice(index, index + 10).map(check));
    for (let resultIndex = 0; resultIndex < settled.length; resultIndex += 1) {
      const result = settled[resultIndex];
      const row = rows[index + resultIndex];
      if (result.status === "rejected") summary.errors += 1;
      else if (result.value?.in_sync) summary.in_sync += 1;
      else {
        summary.behind += 1;
        const value = result.value || {};
        if (Number(value.stored_version || 0) < Number(value.expected_version || 0)) summary.behind_reasons.stored_version += 1;
        if (Number(value.wrong_company || 0) > 0) summary.behind_reasons.wrong_company += 1;
        if (Number(value.wrong_extension || 0) > 0) summary.behind_reasons.wrong_extension += 1;
        if (DETAILS) {
          summary.behind_details.push({
            user_uuid: String(row.uuid),
            company_uuid: String(row.company_uuid),
            expected_version: Number(value.expected_version || row.profile_version || 1),
            stored_version: Number(value.stored_version || 0),
            devices: Number(value.devices || 0),
            wrong_company: Number(value.wrong_company || 0),
            wrong_extension: Number(value.wrong_extension || 0),
          });
        }
        if (REPAIR) {
          summary.repair_attempted += 1;
          try {
            await replayCurrentEvent(row);
            summary.repair_applied += 1;
          } catch (error) {
            summary.repair_errors += 1;
            console.warn(`[pbx-reconcile] repair failed for ${row.uuid}: ${error?.message || error}`);
          }
        }
      }
    }
  }
  console.log(JSON.stringify(summary));
  if (summary.errors || summary.orphaned_devices || summary.repair_errors || (summary.behind && !REPAIR)) process.exitCode = 2;
};

run()
  .then(() => sequelize.close())
  .catch(async (error) => {
    console.error(error?.message || error);
    await sequelize.close().catch(() => undefined);
    process.exit(1);
  });
