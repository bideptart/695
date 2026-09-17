var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var CompanyProfileOutboxDispatcher_exports = {};
__export(CompanyProfileOutboxDispatcher_exports, {
  dispatchCompanyProfileOutboxOnce: () => dispatchCompanyProfileOutboxOnce,
  runCompanyProfileOutboxDispatcher: () => runCompanyProfileOutboxDispatcher
});
module.exports = __toCommonJS(CompanyProfileOutboxDispatcher_exports);
var import_axios = __toESM(require("axios"), 1);
var import_sequelize = require("sequelize");
var import_uuid = require("uuid");
var import_database = require("../config/database");
var import_identityOutboxLogic = require("../services/identityOutboxLogic");
const EVENT_TYPE = "company.profile.updated.v1";
const BATCH_SIZE = Math.max(1, Math.min(100, Number(process.env.COMPANY_PROFILE_OUTBOX_BATCH_SIZE || 20)));
const MAX_ATTEMPTS = Math.max(1, Number(process.env.COMPANY_PROFILE_OUTBOX_MAX_ATTEMPTS || 10));
const POLL_MS = Math.max(1e3, Number(process.env.COMPANY_PROFILE_OUTBOX_POLL_MS || 5e3));
const STALE_LOCK_SECONDS = Math.max(30, Number(process.env.COMPANY_PROFILE_OUTBOX_STALE_LOCK_SECONDS || 300));
const consumers = (0, import_identityOutboxLogic.parseIdentityOutboxConsumers)(process.env.COMPANY_PROFILE_OUTBOX_CONSUMERS_JSON);
const consumerByKey = new Map(consumers.map((consumer) => [consumer.key, consumer]));
const registerConsumers = async () => {
  for (const consumer of consumers) {
    await import_database.sequelize.query(
      `insert into domain_outbox_consumer_registry (event_type, consumer_key, last_seen_at, created_at, updated_at)
             values (?, ?, now(), now(), now()) on duplicate key update last_seen_at = now(), updated_at = now()`,
      { replacements: [EVENT_TYPE, consumer.key] }
    );
  }
};
const bootstrapDeliveries = async () => {
  for (const consumer of consumers) {
    await import_database.sequelize.query(
      `insert ignore into domain_outbox_deliveries (event_id, consumer_key, status, attempts, available_at, created_at, updated_at)
             select event_id, ?, 'pending', 0, now(), now(), now() from domain_outbox where event_type = ?`,
      { replacements: [consumer.key, EVENT_TYPE] }
    );
  }
};
const recoverStaleClaims = async () => {
  await import_database.sequelize.query(
    `update domain_outbox_deliveries set status = 'retry', lock_token = null, locked_at = null,
                available_at = now(), last_error = 'stale dispatcher claim recovered', updated_at = now()
          where status = 'processing' and locked_at < date_sub(now(), interval ? second)`,
    { replacements: [STALE_LOCK_SECONDS] }
  );
};
const claimBatch = async () => import_database.sequelize.transaction({ isolationLevel: import_sequelize.Transaction.ISOLATION_LEVELS.READ_COMMITTED }, async (transaction) => {
  const rows = await import_database.sequelize.query(
    `select d.id, d.event_id, d.consumer_key, d.attempts, o.event_type, o.tenant_id,
                    o.aggregate_type, o.aggregate_id, o.aggregate_version, o.correlation_id, o.payload
               from domain_outbox_deliveries d join domain_outbox o on o.event_id = d.event_id
              where d.status in ('pending', 'retry') and d.available_at <= now() and o.event_type = ?
              order by o.id, d.id limit ${BATCH_SIZE} for update skip locked`,
    { replacements: [EVENT_TYPE], type: import_sequelize.QueryTypes.SELECT, transaction }
  );
  const claimed = [];
  for (const row of rows) {
    const lockToken = (0, import_uuid.v4)();
    await import_database.sequelize.query(
      `update domain_outbox_deliveries set status = 'processing', attempts = attempts + 1,
                        lock_token = ?, locked_at = now(), updated_at = now() where id = ?`,
      { replacements: [lockToken, row.id], transaction }
    );
    claimed.push({ ...row, attempts: Number(row.attempts) + 1, lock_token: lockToken });
  }
  return claimed;
});
const refreshOutboxStatus = async (eventId) => {
  const rows = await import_database.sequelize.query(
    `select count(*) total, sum(status = 'published') published, sum(status = 'dead_letter') dead_letters,
                max(attempts) attempts from domain_outbox_deliveries where event_id = ?`,
    { replacements: [eventId], type: import_sequelize.QueryTypes.SELECT }
  );
  const row = rows[0] || {};
  const total = Number(row.total || 0);
  const published = Number(row.published || 0);
  const dead = Number(row.dead_letters || 0);
  const status = dead ? "dead_letter" : total > 0 && published === total ? "published" : "retry";
  await import_database.sequelize.query(
    `update domain_outbox set status = ?, attempts = ?, published_at = if(? = 'published', now(), null), updated_at = now() where event_id = ?`,
    { replacements: [status, Number(row.attempts || 0), status, eventId] }
  );
};
const deliver = async (delivery, consumer) => {
  const body = JSON.stringify(typeof delivery.payload === "string" ? JSON.parse(delivery.payload) : delivery.payload);
  try {
    const response = await import_axios.default.post(consumer.url, body, {
      timeout: 1e4,
      headers: {
        "content-type": "application/json",
        "x-unified-event-id": delivery.event_id,
        "x-unified-event-type": delivery.event_type,
        "x-unified-delivery-consumer": delivery.consumer_key,
        "x-unified-signature": (0, import_identityOutboxLogic.signIdentityEvent)(body, consumer.secret)
      },
      validateStatus: (status) => status >= 200 && status < 300
    });
    await import_database.sequelize.query(
      `update domain_outbox_deliveries set status = 'published', delivered_at = now(), response_code = ?,
                    lock_token = null, locked_at = null, last_error = null, updated_at = now()
              where id = ? and status = 'processing' and lock_token = ?`,
      { replacements: [response.status, delivery.id, delivery.lock_token] }
    );
  } catch (error) {
    const dead = delivery.attempts >= MAX_ATTEMPTS;
    await import_database.sequelize.query(
      `update domain_outbox_deliveries set status = ?, available_at = date_add(now(), interval ? second),
                    response_code = ?, last_error = ?, lock_token = null, locked_at = null, updated_at = now()
              where id = ? and status = 'processing' and lock_token = ?`,
      { replacements: [dead ? "dead_letter" : "retry", (0, import_identityOutboxLogic.retryDelaySeconds)(delivery.attempts), Number(error?.response?.status || 0) || null, (0, import_identityOutboxLogic.safeDeliveryError)(error), delivery.id, delivery.lock_token] }
    );
  }
  await refreshOutboxStatus(delivery.event_id);
};
const dispatchCompanyProfileOutboxOnce = async () => {
  if (!consumers.length) return 0;
  await registerConsumers();
  await bootstrapDeliveries();
  await recoverStaleClaims();
  const batch = await claimBatch();
  await Promise.all(batch.map((delivery) => {
    const consumer = consumerByKey.get(delivery.consumer_key);
    if (!consumer) throw new Error(`company profile consumer not configured: ${delivery.consumer_key}`);
    return deliver(delivery, consumer);
  }));
  return batch.length;
};
const runCompanyProfileOutboxDispatcher = async () => {
  if (!consumers.length) {
    console.log("[company-profile-outbox] no consumers configured; dispatcher is idle");
    return;
  }
  console.log(`[company-profile-outbox] started with consumers: ${consumers.map((consumer) => consumer.key).join(", ")}`);
  for (; ; ) {
    try {
      if (await dispatchCompanyProfileOutboxOnce() >= BATCH_SIZE) continue;
    } catch (error) {
      console.error("[company-profile-outbox] cycle failed", error);
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
};
if (require.main === module) {
  runCompanyProfileOutboxDispatcher().then(() => import_database.sequelize.close()).catch(async (error) => {
    console.error("[company-profile-outbox] fatal", error);
    await import_database.sequelize.close().catch(() => void 0);
    process.exit(1);
  });
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  dispatchCompanyProfileOutboxOnce,
  runCompanyProfileOutboxDispatcher
});
