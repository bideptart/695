"use strict";

// Read-only evidence. Matching stored names is not proof of a live call/UI.
const TYPE = "identity.projections.verify.v1";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const identifier = (value) => {
  if (typeof value !== "string" || !UUID.test(value)) throw new Error("invalid identifier");
  return value.toLowerCase();
};
const parseRequest = (raw, headers, system, now = Date.now()) => {
  const body = JSON.parse(raw.toString("utf8"));
  const requestId = identifier(body.request_id), tenantId = identifier(body.tenant_id);
  if (headers["x-unified-event-id"] !== requestId || headers["x-unified-event-type"] !== TYPE || headers["x-unified-delivery-consumer"] !== system) throw new Error("verification header mismatch");
  if (!Number.isSafeInteger(body.requested_at) || Math.abs(now - body.requested_at) > 60_000) throw new Error("expired verification request");
  if (!Array.isArray(body.users) || body.users.length < 1 || body.users.length > 25) throw new Error("verification requires 1 to 25 users");
  const seen = new Set();
  const users = body.users.map((user) => {
    const uuid = identifier(user.uuid);
    if (seen.has(uuid)) throw new Error("duplicate user");
    seen.add(uuid);
    if (!Number.isSafeInteger(user.profile_version) || user.profile_version < 1) throw new Error("invalid profile version");
    for (const key of ["first_name", "last_name"]) if (typeof user[key] !== "string" || user[key].length > 80) throw new Error("invalid name");
    return { uuid, version: user.profile_version, firstName: user.first_name.trim(), lastName: user.last_name.trim(), displayName: [user.first_name.trim(), user.last_name.trim()].filter(Boolean).join(" ") };
  });
  return { requestId, tenantId, users };
};
const differences = (fields) => Object.entries(fields).map(([key, value]) => ({ [key]: { $ne: value } }));
const videoFilters = (tenantId, user) => [
  ["meetings", { companyId: tenantId, createdById: user.uuid }, { hostName: { $ne: user.displayName } }],
  ["invites", { companyId: tenantId, user_detail: { $elemMatch: { userId: user.uuid, source: "INTERNAL" } } }, { user_detail: { $elemMatch: { userId: user.uuid, source: "INTERNAL", name: { $ne: user.displayName } } } }],
  ["recordings", { companyId: tenantId, "videoSharedBy.userId": user.uuid }, { $or: differences({ "videoSharedBy.firstName": user.firstName, "videoSharedBy.lastName": user.lastName }) }],
];
const campaignFilters = (tenantId, user, queueIds) => {
  const fields = { first_name: user.firstName, last_name: user.lastName, display_name: user.displayName, profile_version: user.version };
  return [
    ["queues", { company_uuid: tenantId, members: { $elemMatch: { user_uuid: user.uuid } } }, { members: { $elemMatch: { user_uuid: user.uuid, $or: differences(fields) } } }],
    ["queues", { company_uuid: tenantId, "manager.user_uuid": user.uuid }, { $or: differences(Object.fromEntries(Object.entries(fields).map(([key, value]) => [`manager.${key}`, value]))) }],
    ["agents", { queue_uuid: { $in: queueIds }, "user_detail.user_uuid": user.uuid }, { $or: differences(Object.fromEntries(Object.entries(fields).map(([key, value]) => [`user_detail.${key}`, value]))) }],
  ];
};
const verifyUser = async (system, collections, tenantId, user) => {
  const projection = await collections.identity.findOne({ tenant_id: tenantId, user_uuid: user.uuid }, { projection: { profile_version: 1, first_name: 1, last_name: 1, display_name: 1, profile: 1 }, maxTimeMS: 500 });
  let filters;
  if (system === "video") filters = videoFilters(tenantId, user);
  else {
    // Agents have no company column: their tenant boundary is the owning queue.
    const queues = await collections.queues.find({ company_uuid: tenantId, $or: [{ "members.user_uuid": user.uuid }, { "manager.user_uuid": user.uuid }] }, { projection: { _id: 1 }, maxTimeMS: 500 }).limit(1001).toArray();
    if (queues.length > 1000) throw new Error("verification queue limit exceeded");
    filters = campaignFilters(tenantId, user, queues.map((row) => row._id));
  }
  const counts = await Promise.all(filters.map(async ([name, scope, mismatch]) => {
    const [total, drift] = await Promise.all([
      collections[name].countDocuments(scope, { maxTimeMS: 500 }),
      collections[name].countDocuments({ $and: [scope, mismatch] }, { maxTimeMS: 500 }),
    ]);
    return { total, drift };
  }));
  const storedVersion = Number(projection?.profile_version || 0);
  const profile = system === "video" ? projection : projection?.profile;
  const projectionMatches = storedVersion === user.version && profile?.first_name === user.firstName && profile?.last_name === user.lastName && (system !== "video" || projection?.display_name === user.displayName);
  return { checked_references: counts.reduce((n, c) => n + c.total, 0), mismatched_references: counts.reduce((n, c) => n + c.drift, 0), projection_matches: projectionMatches, source_changed: storedVersion > user.version };
};
const verify = async (system, collections, request) => {
  const rows = [];
  for (let offset = 0; offset < request.users.length; offset += 5) {
    rows.push(...await Promise.all(request.users.slice(offset, offset + 5).map((user) => verifyUser(system, collections, request.tenantId, user))));
  }
  const result = {
    request_id: request.requestId, checked_at: new Date().toISOString(), checked_users: rows.length,
    checked_references: rows.reduce((n, r) => n + r.checked_references, 0),
    mismatched_references: rows.reduce((n, r) => n + r.mismatched_references, 0),
    mismatched_profiles: rows.filter((r) => !r.projection_matches).length,
    source_changed: rows.some((r) => r.source_changed),
  };
  return { ...result, state: result.source_changed ? "source_changed" : result.mismatched_profiles || result.mismatched_references ? "drift" : "matched" };
};
module.exports = { TYPE, parseRequest, videoFilters, campaignFilters, verify };
