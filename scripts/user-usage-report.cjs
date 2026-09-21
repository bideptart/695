// Read-only per-user usage export. Run on 104.194.8.181: node user-usage-report.cjs > usage.json
const { createRequire } = require("module");
const path = require("path");
const API_DIR = process.env.API_DIR || "/var/www/prod/default-api";
const req = createRequire(path.join(API_DIR, "package.json"));
req("dotenv").config({ path: path.join(API_DIR, ".env") });
const mysql = req("mysql2/promise");
const { MongoClient } = req("mongodb");

const SINCE = new Date(process.env.SINCE || "2026-08-01T00:00:00Z");
const LISTED = `abubakar@ucaas.co.in hanumanbishnoi@ucaas.co.in kamranansari@ucaas.co.in abubakarshaikh@ucaas.co.in danishkhan@ucaas.co.in
adarshdubey@ucaas.co.in rahulchaurasiya@ucaas.co.in riyapandey@ucaas.co.in Kajalyadav@ucaas.co.in Janhavipal@ucaas.co.in vanditayadav@ucaas.co.in
sanjanajambhale@ucaas.co.in Shazilbukhari@ucaas.co.in samirshaikh@ucaas.co.in samruddhichorge@ucaas.co.in sainathmarsani@ucaas.co.in
natashakagda@ucaas.co.in Shaikhmasir@ucaas.co.in Ayizsiddiqui@ucaas.co.in manishram@ucaas.co.in samarthmore@ucaas.co.in vivekgupta@ucaas.co.in
adarshmishra@ucaas.co.in shambihari@ucaas.co.in ashrafdalal@ucaas.co.in urvishpawar@ucaas.co.in hrutikaambekar@ucaas.co.in jeetnakrani@ucaas.co.in
manishram@yopmail.com vivekgupta@yopmail.com ashrafdalia@yopmail.com sainath@yopmail.com shyambihari@ucaas.co.in adarshmishra@gmail.com
kamran@ucaas.co.in masirshaikh1912@gmail.com shaikh12336396@gmail.com danishkhan@yopmail.com abubakarshaikh@yopmail.com
ayizsiddiqui@yopmail.com sanjanajambhale@uccas.in janhvi@yopmail.com rutikaambekar@yopmail.com riyapandey@yopmail.com`
  .split(/\s+/).filter(Boolean).map((e) => e.toLowerCase());

const safe = async (fn) => { try { return await fn(); } catch (e) { return { error: e.message }; } };
const pick = (names, wanted) => wanted.find((w) => names.includes(w));

(async () => {
  const main = await mysql.createConnection({
    host: process.env.DB_HOST || "127.0.0.1", port: +(process.env.DB_PORT || 3306),
    user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME,
  });
  const q = async (sql, args = []) => (await main.query(sql, args))[0];

  const ph = LISTED.map(() => "?").join(",");
  const users = await q(
    `SELECT u.uuid, u.email, u.first_name, u.last_name, u.role, u.status, u.extension, u.created_at, u.last_login_at,
            u.deleted_at, u.company_uuid, c.name AS company, c.db_name, c.created_at AS company_created_at
       FROM users u LEFT JOIN companies c ON c.uuid = u.company_uuid
      WHERE LOWER(u.email) IN (${ph}) OR u.created_at >= ? OR u.last_login_at >= ?
         OR u.company_uuid IN (SELECT company_uuid FROM users WHERE LOWER(email) IN (${ph}))`,
    [...LISTED, SINCE, SINCE, ...LISTED]);
  const byUuid = Object.fromEntries(users.map((u) => [u.uuid, { ...u, listed: LISTED.includes((u.email || "").toLowerCase()), usage: {} }]));
  const uuids = Object.keys(byUuid);
  const up = uuids.map(() => "?").join(",");
  const put = (uuid, key, val) => { if (byUuid[uuid]) byUuid[uuid].usage[key] = val; };

  if (uuids.length) {
    for (const r of await q(`SELECT actor_uuid, action, COUNT(*) n, MAX(created_at) last FROM company_audit_logs WHERE actor_uuid IN (${up}) GROUP BY actor_uuid, action`, uuids).catch(() => []))
      (byUuid[r.actor_uuid].usage.admin_actions ||= {})[r.action] = r.n;
    for (const r of await q(`SELECT user_uuid, COUNT(*) n, MIN(created_at) first, MAX(updated_at) last FROM devices_securities WHERE user_uuid IN (${up}) GROUP BY user_uuid`, uuids).catch(() => []))
      put(r.user_uuid, "active_sessions", { n: r.n, first: r.first, last: r.last });
    for (const r of await q(`SELECT user_uuid, COUNT(*) n FROM did_numbers WHERE user_uuid IN (${up}) AND deleted_at IS NULL GROUP BY user_uuid`, uuids).catch(() => []))
      put(r.user_uuid, "numbers_assigned", r.n);
    for (const r of await q(`SELECT created_by, COUNT(*) n FROM user_invites WHERE created_by IN (${up}) GROUP BY created_by`, uuids).catch(() => []))
      put(r.created_by, "invites_sent", r.n);
    for (const r of await q(`SELECT user_uuid, COUNT(*) n, MAX(last_seen_at) last FROM sip_devices WHERE user_uuid IN (${up}) GROUP BY user_uuid`, uuids).catch(() => []))
      put(r.user_uuid, "desk_phones", { n: r.n, last: r.last });
    for (const r of await q(`SELECT user_uuid, COUNT(*) n FROM password_reset_request_logs WHERE user_uuid IN (${up}) GROUP BY user_uuid`, uuids).catch(() => []))
      put(r.user_uuid, "password_resets", r.n);
  }

  // Calls live in each tenant schema, keyed by extension.
  const tenants = {};
  for (const u of Object.values(byUuid)) if (u.db_name && u.extension) (tenants[u.db_name] ||= []).push(u);
  for (const [db, list] of Object.entries(tenants)) {
    if (!/^mcm_[A-Za-z0-9_]+$/.test(db)) continue;
    for (const u of list) {
      const ext = String(u.extension);
      u.usage.calls = await safe(async () => (await q(
        `SELECT COUNT(*) total, SUM(direction='outbound') outbound, SUM(direction='inbound') inbound,
                SUM(is_missed=1) missed, SUM(is_voicemail=1) voicemail, SUM(recording_file IS NOT NULL AND recording_file<>'') recorded,
                SUM(billsec) talk_seconds, MIN(start_stamp) first, MAX(start_stamp) last
           FROM \`${db}\`.call_history
          WHERE start_stamp >= ? AND (extension = ? OR destination_number = ? OR FIND_IN_SET(?, members))`,
        [SINCE, ext, ext, ext]))[0]);
      u.usage.screen_recordings = await safe(async () => (await q(
        `SELECT COUNT(*) n, SUM(duration_seconds) seconds FROM \`${db}\`.screen_recordings WHERE user_uuid = ?`, [u.uuid]))[0]);
    }
  }

  // Company-level Captain usage (no per-user owner exists).
  const companies = [...new Set(users.map((u) => u.company_uuid).filter(Boolean))];

  const mongo = await MongoClient.connect(process.env.DB_CONNECTION_STR);
  const mdb = mongo.db(process.env.DB_NAME_MONGO || "mycountrymobile_db");
  const chat = mongo.db("mycountry_chat");
  const mNames = (await mdb.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name);
  const cNames = (await chat.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name);
  const since = { $gte: SINCE };

  const groupCount = async (db, coll, field, extraMatch, key, extraGroup = {}) => {
    if (!coll) return;
    const rows = await db.collection(coll).aggregate([
      { $match: { [field]: { $in: uuids }, createdAt: since, ...extraMatch } },
      { $group: { _id: `$${field}`, n: { $sum: 1 }, last: { $max: "$createdAt" }, ...extraGroup } },
    ]).toArray().catch((e) => [{ _id: null, error: e.message }]);
    for (const r of rows) if (r._id) put(r._id, key, r);
  };

  const ua = pick(mNames, ["user_activities", "user_activity", "useractivities"]);
  if (ua) {
    const rows = await mdb.collection(ua).aggregate([
      { $match: { userUuid: { $in: uuids }, createdAt: since } },
      { $group: { _id: { u: "$userUuid", t: "$type" }, n: { $sum: 1 }, last: { $max: "$createdAt" },
          ms: { $sum: { $cond: [{ $and: ["$joinTimestamp", "$leaveTimestamp"] }, { $subtract: ["$leaveTimestamp", "$joinTimestamp"] }, 0] } } } },
    ]).toArray().catch(() => []);
    for (const r of rows) if (byUuid[r._id.u]) (byUuid[r._id.u].usage.activity ||= {})[r._id.t || "unknown"] = { n: r.n, minutes: Math.round(r.ms / 60000), last: r.last };
  }
  await groupCount(chat, pick(cNames, ["chat_messages", "chat_message"]), "senderId", { isDeleted: { $ne: true } }, "chat_messages");
  await groupCount(mdb, pick(mNames, ["meetings", "meeting"]), "createdById", {}, "meetings_created");
  await groupCount(mdb, pick(mNames, ["meet_participant_logs"]), "userUuid", {}, "meetings_joined");
  await groupCount(chat, pick(cNames, ["meet_participant_logs"]), "userUuid", {}, "chat_calls_joined");
  await groupCount(mdb, pick(mNames, ["sms_logs", "sms_log"]), "userUuid", {}, "sms", { outbound: { $sum: { $cond: [{ $eq: ["$direction", "outbound"] }, 1, 0] } } });
  await groupCount(mdb, pick(mNames, ["event_tasks"]), "createdById", {}, "calendar_items");
  await groupCount(mdb, pick(mNames, ["campaigns"]), "user_uuid", {}, "campaigns_created");
  await groupCount(mdb, pick(mNames, ["campaign_event_logs"]), "userDetail.user_uuid", {}, "dialer_events");
  await groupCount(mdb, pick(mNames, ["queues"]), "user_uuid", {}, "queues_created");
  await groupCount(mdb, pick(mNames, ["video_recordings"]), "createdById", {}, "video_recordings");
  await groupCount(chat, pick(cNames, ["notes"]), "creatorId", {}, "notes");

  for (const db of Object.keys(tenants)) {
    const t = mongo.db(db);
    const names = (await t.listCollections({}, { nameOnly: true }).toArray().catch(() => [])).map((c) => c.name);
    await groupCount(t, pick(names, ["contacts"]), "createdBy", {}, "contacts_created");
    await groupCount(t, pick(names, ["leads"]), "createdById", {}, "leads_created");
  }

  const captain = {};
  for (const [coll, key] of [["livekit_agent_sessions", "voice_ai_sessions"], ["ai_agents", "ai_agents"], ["ai_knowledge_bases", "knowledge_bases"], ["ai_widget_registry", "widgets"]]) {
    if (!mNames.includes(coll)) continue;
    const rows = await mdb.collection(coll).aggregate([
      { $match: { company_uuid: { $in: companies } } },
      { $group: { _id: "$company_uuid", n: { $sum: 1 } } },
    ]).toArray().catch(() => []);
    for (const r of rows) (captain[r._id] ||= {})[key] = r.n;
  }

  await mongo.close(); await main.end();
  process.stdout.write(JSON.stringify({ generated_at: new Date(), since: SINCE, listed: LISTED,
    missing_listed: LISTED.filter((e) => !users.some((u) => (u.email || "").toLowerCase() === e)),
    collections: { main: mNames, chat: cNames }, captain_by_company: captain, users: Object.values(byUuid) }, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });
