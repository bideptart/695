"use strict";

const { createHmac } = require("crypto");
const axios = require("axios");
const dotenv = require("dotenv");
const { QueryTypes } = require("sequelize");
const { v4: uuidv4 } = require("uuid");
const { sequelize } = require("../dist/config/database");

dotenv.config({ path: process.env.IDENTITY_OUTBOX_ENV_FILE || "/etc/unified/identity-outbox.env" });
const SECRET = process.env.IDENTITY_CONSUMER_SECRET_CAMPAIGN || "";
const URL = process.env.IDENTITY_CAMPAIGN_RECONCILE_URL || "http://127.0.0.1:3031/reconcile/identity-profile";
const TYPE = "identity.profile.reconcile.v1";
const REPAIR = process.argv.includes("--repair");

if (SECRET.length < 16) throw new Error("campaign identity consumer secret is missing");

const check = async (row) => {
  const requestId = uuidv4();
  const payload = {
    request_id: requestId,
    tenant_id: String(row.company_uuid),
    user_uuid: String(row.uuid),
    profile_version: Number(row.profile_version || 1),
  };
  const body = JSON.stringify(payload);
  const signature = `sha256=${createHmac("sha256", SECRET).update(body).digest("hex")}`;
  const response = await axios.post(URL, body, {
    timeout: 10000,
    headers: {
      "content-type": "application/json",
      "x-unified-event-id": requestId,
      "x-unified-event-type": TYPE,
      "x-unified-delivery-consumer": "campaign",
      "x-unified-signature": signature,
    },
  });
  return response.data;
};

const queueReplay = async (row) => {
  const [result, metadata] = await sequelize.query(
    `update domain_outbox_deliveries d
       join domain_outbox o on o.event_id = d.event_id
        set d.status = 'retry', d.available_at = now(), d.locked_at = null,
            d.lock_token = null, d.delivered_at = null, d.response_code = null,
            d.last_error = null, d.updated_at = now()
      where d.consumer_key = 'campaign'
        and o.event_type = 'identity.profile.updated.v1'
        and binary o.aggregate_id = binary ?
        and o.aggregate_version = ?`,
    { replacements: [String(row.uuid), Number(row.profile_version || 1)] },
  );
  return Number(metadata?.affectedRows || result?.affectedRows || metadata || 0);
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
    behind_reasons: { stored_version: 0, queues_members: 0, queues_manager: 0, agents: 0 },
    repair_queued: 0,
  };
  for (let index = 0; index < rows.length; index += 10) {
    const settled = await Promise.allSettled(rows.slice(index, index + 10).map(check));
    for (let resultIndex = 0; resultIndex < settled.length; resultIndex += 1) {
      const result = settled[resultIndex];
      if (result.status === "rejected") summary.errors += 1;
      else if (result.value?.in_sync) summary.in_sync += 1;
      else {
        summary.behind += 1;
        const value = result.value || {};
        if (Number(value.stored_version || 0) < Number(value.expected_version || 0)) summary.behind_reasons.stored_version += 1;
        for (const key of ["queues_members", "queues_manager", "agents"]) {
          if (Number(value.behind?.[key] || 0) > 0) summary.behind_reasons[key] += 1;
        }
        if (REPAIR) summary.repair_queued += await queueReplay(rows[index + resultIndex]);
      }
    }
  }
  console.log(JSON.stringify(summary));
  if (summary.errors || (summary.behind && !REPAIR)) process.exitCode = 2;
};

run()
  .then(() => sequelize.close())
  .catch(async (error) => {
    console.error(error?.message || error);
    await sequelize.close().catch(() => undefined);
    process.exit(1);
  });
