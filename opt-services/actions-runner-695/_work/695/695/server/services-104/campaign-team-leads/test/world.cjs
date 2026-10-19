'use strict';
/* One company's world for the MCM_CAMPAIGN_TEAM_LEADS_V1 tests: fake main and
 * tenant databases, two running campaigns with their queues, agent and tier
 * rows and join roster, a list of leads, and the campaign-api modules (real
 * code from the bundle) wired to them. */
const { makeDb } = require('./fake-db.cjs');
const { boot, appRequire } = require('./bundle-loader.cjs');

const OID = {
  preview: '6c0000000000000000000001',
  pred: '6c0000000000000000000002',
  done: '6c0000000000000000000003',
  other: '6c0000000000000000000004',
  qPreview: '6f0000000000000000000001',
  qPred: '6f0000000000000000000002',
  qElse: '6f0000000000000000000003',
  c1: '6d0000000000000000000001',
  c2: '6d0000000000000000000002',
  c3: '6d0000000000000000000003',
  c4: '6d0000000000000000000004',
  c5: '6d0000000000000000000005',
  c6: '6d0000000000000000000006',
  L1: '6b0000000000000000000001',
  L1b: '6b0000000000000000000002',
  L2: '6b0000000000000000000003',
  L3: '6b0000000000000000000004',
  L4: '6b0000000000000000000005',
  L5: '6b0000000000000000000006',
  L6: '6b0000000000000000000007',
  P1: '6b0000000000000000000011',
  P2: '6b0000000000000000000012',
  D1: '6b0000000000000000000021',
  g1: '6e0000000000000000000001',
};

const DOMAIN = 'co1.example.test';
const person = (uuid, first, last, ext, role = 'AGENT') => ({
  user_uuid: uuid, company_uuid: 'co-1', first_name: first, last_name: last, username: first.toLowerCase(), email: first.toLowerCase() + '@example.test', extension: ext, role, domain: DOMAIN,
});
const ANN = person('u-ann', 'Ann', 'Agent', '1001');
const BOB = person('u-bob', 'Bob', 'Brown', '1002');
const CAROL = person('u-carol', 'Carol', 'Cole', '1003');
const DAN = person('u-dan', 'Dan', 'Dial', '1004');

const authUser = (p, role) => ({ company_uuid: 'co-1', user_uuid: p.user_uuid, role, first_name: p.first_name, last_name: p.last_name, username: p.username, extension: p.extension, domain: DOMAIN, connectionTenant: 'mcm_test' });
const SUP = { company_uuid: 'co-1', user_uuid: 'u-sup', role: 'MANAGER', first_name: 'Sue', last_name: 'Super', username: 'sue', email: 'sue@example.test', extension: '1009', domain: DOMAIN, connectionTenant: 'mcm_test' };
const OWNER = { ...SUP, user_uuid: 'u-own', role: 'ADMIN', first_name: 'Olive', last_name: 'Owner', extension: '1000' };
const AGENT_ANN = authUser(ANN, 'AGENT');
const AGENT_CAROL = authUser(CAROL, 'AGENT');
const OTHER_CO = { ...OWNER, company_uuid: 'co-2', user_uuid: 'u-x', connectionTenant: 'mcm_other' };

const campaign = (id, name, dialMethod, status, members, extra = {}) => ({
  _id: id,
  name,
  company_uuid: 'co-1',
  dialMethod,
  campaignStatus: status,
  campaignType: 'CALL',
  members,
  domain: DOMAIN,
  timezone: 'America/New_York',
  country: 'US',
  settings: {},
  dialerSetting: { max_attempt_per_record: 3, preview_time: 30 },
  require_consent: false,
  agentOwnedRecords: false,
  ...extra,
});

const lead = (id, campaignId, contactId, phone, status, extra = {}) => ({
  _id: id,
  campaignId,
  company_uuid: 'co-1',
  createdById: 'u-own',
  contactId,
  contactName: 'Lead ' + id.slice(-2),
  contactNumber: phone,
  requestStatus: status,
  startExecutionDate: null,
  remainingCallAttempts: 3,
  totalCallAttempts: 0,
  unreachedAttempts: 0,
  systemDisposition: null,
  disposition: { disposition: 'No Disposition' },
  reservedTo: null,
  reservedAt: null,
  reservationExpiresAt: null,
  assignedTo: null,
  ownerExtension: null,
  isDnc: false,
  consent: { status: 'UNKNOWN' },
  notes: [],
  createdAt: new Date(Date.now() - 86400000),
  updatedAt: new Date(Date.now() - 3600000),
  ...extra,
});

const world = (opts = {}) => {
  const mainDB = makeDb(['campaign', 'queues', 'Agent', 'Tier', 'campaign_event_logs', 'user_session', 'dnc_number', 'dnc_numbers', 'compliance_skips', 'compliance_counters', 'import_log', 'LiveCall']);
  const tenantDB = makeDb(['campaign_number', 'contact', 'contact_group', 'campaign_call_logs']);
  mainDB.colls.compliance_skips.unique = ['campaignId', 'leadId', 'day', 'reason'];
  const now = Date.now();
  const soon = new Date(now + 60000);
  mainDB.colls.campaign.docs.push(
    campaign(OID.preview, 'Spring preview', 'PREVIEW', 'PROCESSING', [ANN, BOB], { queue: '5001@' + DOMAIN, queue_extension: '5001', queue_uuid: OID.qPreview, ...(opts.preview || {}) }),
    campaign(OID.pred, 'Autumn predictive', 'PREDICTIVE', 'PROCESSING', [ANN], { queue: '5002@' + DOMAIN, queue_extension: '5002', queue_uuid: OID.qPred, require_consent: true }),
    campaign(OID.done, 'Old list', 'PREVIEW', 'COMPLETED', [ANN], { queue: '5003@' + DOMAIN, queue_extension: '5003' }),
    { ...campaign(OID.other, 'Someone else', 'PREVIEW', 'PROCESSING', []), company_uuid: 'co-2' },
  );
  mainDB.colls.queues.docs.push(
    { _id: OID.qPreview, company_uuid: 'co-1', campaign_uuid: OID.preview, type: 'CAMPAIGN', name: 'Spring preview', extension: '5001', domain: DOMAIN, members: [ANN, BOB] },
    { _id: OID.qPred, company_uuid: 'co-1', campaign_uuid: OID.pred, type: 'CAMPAIGN', name: 'Autumn predictive', extension: '5002', domain: DOMAIN, members: [ANN] },
    { _id: OID.qElse, company_uuid: 'co-1', campaign_uuid: null, type: 'QUEUE', name: 'Support', extension: '6001', domain: DOMAIN, members: [CAROL] },
  );
  const agent = (q, p, status, state) => ({ queue_uuid: q, user_detail: p, type: 'callback', name: `${p.extension}@${DOMAIN}`, contact: `user/${p.extension}_web@${DOMAIN}`, status, state, updated_at: new Date(now - 1000) });
  mainDB.colls.Agent.docs.push(
    { _id: 'a-ann-1', ...agent(OID.qPreview, ANN, 'Available', 'Waiting') },
    { _id: 'a-bob-1', ...agent(OID.qPreview, BOB, 'On Break', 'Idle'), break_reason: { id: 'lunch', name: 'Lunch' } },
    { _id: 'a-ann-2', ...agent(OID.qPred, ANN, 'Available', 'Waiting') },
    { _id: 'a-carol-1', ...agent(OID.qElse, CAROL, 'On Break', 'Idle'), break_reason: { id: 'training', name: 'Training' } },
  );
  mainDB.colls.Tier.docs.push(
    { _id: 't-ann-1', queue: '5001@' + DOMAIN, agent: '1001@' + DOMAIN, level: 0 },
    { _id: 't-bob-1', queue: '5001@' + DOMAIN, agent: '1002@' + DOMAIN, level: 1 },
    { _id: 't-ann-2', queue: '5002@' + DOMAIN, agent: '1001@' + DOMAIN, level: 0 },
  );
  mainDB.colls.campaign_event_logs.docs.push({
    _id: 'roster-1', campaignDetail: { campaignId: OID.preview, companyId: 'co-1' }, userDetail: [{ user_uuid: 'u-ann' }, { user_uuid: 'u-bob' }],
  });
  mainDB.colls.user_session.docs.push({ _id: 's1', userUuid: 'u-sup', companyUuid: 'co-1', online: true, socketId: ['sock-sup'], status: 'online' });
  const T = tenantDB.colls.campaign_number;
  T.docs.push(
    lead(OID.L1, OID.preview, OID.c1, '+14155550101', 'ATTEMPT_LIMIT_EXHAUSTED', { remainingCallAttempts: 0, totalCallAttempts: 3, systemDisposition: 'NO_ANSWER', disposition: { disposition: 'Busy - try later' }, callEndTime: new Date(now - 7200000) }),
    lead(OID.L1b, OID.preview, OID.c1, '+14155550199', 'SCHEDULED'),
    lead(OID.L2, OID.preview, OID.c2, '+14155550202', 'SCHEDULED', { reservedTo: 'u-bob', reservedAt: new Date(), reservationExpiresAt: soon, assignedTo: 'u-bob' }),
    lead(OID.L3, OID.preview, OID.c3, '+14155550303', 'IN_PROCESS', { reservedTo: 'u-bob', reservationExpiresAt: new Date(now + 3600000), updatedAt: new Date(now - 20 * 60000) }),
    lead(OID.L4, OID.preview, OID.c4, '+14155550404', 'IN_PROCESS', { reservedTo: 'u-bob', reservationExpiresAt: new Date(now + 3600000), updatedAt: new Date(now - 60000) }),
    lead(OID.L5, OID.preview, OID.c5, '+14155550505', 'CALLBACK_SCHEDULED', { ownerExtension: '1002', startExecutionDate: new Date(now + 86400000) }),
    lead(OID.L6, OID.preview, OID.c6, '+14155550606', 'COMPLETED', { remainingCallAttempts: 1, totalCallAttempts: 2 }),
    lead(OID.P1, OID.pred, OID.c1, '+14155550101', 'SCHEDULED', { consent: { status: 'GIVEN' } }),
    lead(OID.P2, OID.pred, OID.c2, '+14155550202', 'ERROR', { remainingCallAttempts: 2, unreachedAttempts: 11, dialerUnreachedReason: 'parked' }),
    lead(OID.D1, OID.done, OID.c1, '+14155550101', 'ATTEMPT_LIMIT_EXHAUSTED', { remainingCallAttempts: 0 }),
  );
  tenantDB.colls.contact.docs.push(
    { _id: OID.c1, companyId: 'co-1', name: { first: 'Pat', last: 'One' }, contact: { phone: '+14155550101' } },
    { _id: OID.c2, companyId: 'co-1', name: { first: 'Kim', last: 'Two' }, contact: { phone: '+14155550202' } },
  );
  tenantDB.colls.contact_group.docs.push({ _id: OID.g1, companyId: 'co-1', groupName: 'October list', isActive: true });
  mainDB.colls.dnc_number.docs.push({ _id: 'dnc-1', company_uuid: 'co-1', phone: '+14155550606', createdById: 'u-own' });
  const published = [];
  const windows = { campaign: { open: true, reason: 'Open all day.' }, lead: { open: true, reason: null, nextOpenAt: null }, ...(opts.windows || {}) };
  const externals = {
    './src/config/DatabaseManager.ts': { __esModule: true, default: { getInstance: () => ({ getMainDB: async () => mainDB, getTenantConnection: async () => tenantDB }) } },
    './src/config/secret.ts': { __esModule: true, default: { DOMAIN_SUFFIX: '.example.test', DOMAIN_PREFIX: 'mcm_' } },
    './src/nats/NatsController.ts': { NatsController: { publishEvent: async (subject, payload) => published.push({ subject, payload }), publish: () => {}, subscribe: async () => {}, requestEvent: async () => null } },
    './src/config/redis.ts': { isRedisEnabled: false },
    './src/queues/index.ts': { Queues: {} },
    './src/queues/jobOptions.ts': { defaultJobOptions: {} },
    './src/services/dialer/pacing.ts': opts.realWindows ? undefined : { operatingWindow: () => windows.campaign, settingsFromDialerSetting: () => ({}), classifyHealth: () => ({}) },
    './src/services/dialer/jurisdictions.ts': opts.realWindows ? undefined : { leadCallingWindow: () => windows.lead, normaliseCountry: (c) => c, jurisdictionFor: () => ({ abandon: { capPercent: 3 } }) },
    ...(opts.externals || {}),
  };
  Object.keys(externals).forEach((k) => externals[k] === undefined && delete externals[k]);
  return { mainDB, tenantDB, published, externals, windows };
};

/** The real campaign-api modules for one world. */
const load = (mods, w, { real = null, helperOverride = null } = {}) => boot(mods, { real, externals: w.externals, helperOverride });

const writes = (coll) => coll.calls.filter((c) => !['find', 'findOne', 'exists', 'countDocuments', 'aggregate', 'distinct', 'createIndex'].includes(c.op));

module.exports = { OID, DOMAIN, ANN, BOB, CAROL, DAN, SUP, OWNER, AGENT_ANN, AGENT_CAROL, OTHER_CO, world, load, lead, writes, appRequire };
