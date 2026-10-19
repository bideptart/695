'use strict';
/* One company's world for the MCM_CAMPAIGN_RULES_V1 tests: fake main and tenant
 * databases, the outcomes an admin set up, a campaign's leads, and the
 * campaign-api modules (real code from the bundle) wired to them. */
const { makeDb } = require('./fake-db.cjs');
const { boot, appRequire } = require('./bundle-loader.cjs');

const OID = {
  ended: '6a0000000000000000000001',
  note: '6a0000000000000000000002',
  dnc: '6a0000000000000000000003',
  retry: '6a0000000000000000000004',
  plain: '6a0000000000000000000005',
  stop: '6a0000000000000000000006',
  foreign: '6a0000000000000000000007',
  child: '6a0000000000000000000008',
  callback: '6a0000000000000000000009',
  L1: '6b0000000000000000000001',
  L1b: '6b0000000000000000000002',
  L2: '6b0000000000000000000003',
  campaign: '6c0000000000000000000001',
  contact1: '6d0000000000000000000001',
  contact2: '6d0000000000000000000002',
  tplOwn: '6e0000000000000000000001',
  tplOther: '6e0000000000000000000002',
};

const USER = {
  company_uuid: 'co-1',
  user_uuid: 'u-1',
  role: 'AGENT',
  first_name: 'Ann',
  last_name: 'Agent',
  username: 'ann',
  email: 'ann@example.test',
  extension: '1001',
  domain: 'co1.example.test',
  connectionTenant: 'mcm_test',
};

const disp = (id, name, outcome, extra = {}) => ({
  _id: id,
  company_uuid: 'co-1',
  dispositionType: 'AGENT',
  disposition: { name, description: '' },
  ...(outcome ? { outcome } : {}),
  ...extra,
});

const world = (opts = {}) => {
  const mainDB = makeDb(['dnc_number', 'user_session', 'LiveCall', 'campaign_template', 'dnc_removal_log', 'dnc_sync_log']);
  const tenantDB = makeDb(['Disposition', 'call_notes_with_disposition', 'campaign_number', 'contact']);
  mainDB.colls.dnc_number.unique = ['company_uuid', 'phone'];
  tenantDB.colls.Disposition.docs.push(
    disp(OID.ended, 'Not interested', { endsLead: true, countsAs: 'FAILURE', rightParty: true }),
    disp(OID.note, 'Sale', { noteRequired: true, countsAs: 'SUCCESS', rightParty: true }),
    disp(OID.dnc, 'Do not call', { addsToDnc: true, endsLead: true, countsAs: 'FAILURE' }),
    disp(OID.retry, 'Busy - try later', { retryAfter: { period: 2, unit: 'HOUR' } }),
    disp(OID.plain, 'Interested'),
    disp(OID.stop, 'Wrong number', { stopNumber: true }),
    disp(OID.foreign, 'Secret outcome', { endsLead: true }, { company_uuid: 'co-2' }),
    disp(OID.child, 'Price', { endsLead: true, countsAs: 'FAILURE' }, { disposition: { name: 'Price', description: '', parent: OID.ended } }),
    disp(OID.callback, 'Call back later', { schedulesCallback: true, endsLead: true }),
  );
  const lead = (id, contactId, phone, status, extra = {}) => ({
    _id: id,
    campaignId: OID.campaign,
    company_uuid: 'co-1',
    contactId,
    contactName: 'Pat Lead',
    contactNumber: phone,
    requestStatus: status,
    startExecutionDate: null,
    remainingCallAttempts: 0,
    reservedTo: 'u-1',
    reservedAt: new Date(),
    reservationExpiresAt: new Date(Date.now() + 60000),
    isDnc: false,
    ...extra,
  });
  tenantDB.colls.campaign_number.docs.push(
    lead(OID.L1, OID.contact1, '+14155550101', opts.l1Status || 'SCHEDULED'),
    lead(OID.L1b, OID.contact1, '+14155550199', 'SCHEDULED'),
    lead(OID.L2, OID.contact2, '+14155550202', 'SCHEDULED'),
  );
  tenantDB.colls.contact.docs.push(
    { _id: OID.contact1, companyId: 'co-1', contact: { phone: '+14155550101' }, flags: { is_dnc: false } },
  );
  mainDB.colls.campaign_template.docs.push(
    { _id: OID.tplOwn, company_uuid: 'co-1', name: 'Own template' },
    { _id: OID.tplOther, company_uuid: 'co-2', name: 'Another company template' },
  );
  const published = [];
  const ftc = { pages: opts.ftcPages || [[]], asked: [] };
  const externals = {
    './src/config/DatabaseManager.ts': { __esModule: true, default: { getInstance: () => ({ getMainDB: async () => mainDB, getTenantConnection: async () => tenantDB }) } },
    './src/config/secret.ts': { __esModule: true, default: { DOMAIN_SUFFIX: '.example.test', DOMAIN_PREFIX: 'mcm_' } },
    './src/nats/NatsController.ts': { NatsController: { publishEvent: async (subject, payload) => published.push({ subject, payload }), publish: () => {}, subscribe: async () => {} } },
    './src/config/redis.ts': { isRedisEnabled: false },
    './src/queues/index.ts': { Queues: {} },
    './src/queues/jobOptions.ts': { defaultJobOptions: {} },
    axios: {
      __esModule: true,
      default: {
        get: async (url, cfg) => {
          ftc.asked.push(cfg && cfg.params);
          const i = ftc.asked.length - 1;
          return { data: { data: ftc.pages[i] || [] } };
        },
      },
    },
    ...(opts.externals || {}),
  };
  return { mainDB, tenantDB, published, ftc, externals };
};

/** The real campaign-api modules for one world. */
const load = (mods, w, { real = null, helperOverride = null } = {}) => boot(mods, { real, externals: w.externals, helperOverride });

const disposition = (id, name) => ({ _id: id, disposition: name, name: 'Ann Agent', extension: '1001', uuid: 'u-1', createdAt: new Date().toISOString() });

const saveRequest = (dispId, name, extra = {}) => ({
  contactPhone: '+14155550101',
  sipCallId: 'sip-1',
  source: 'LEAD',
  campaignNumberId: OID.L1,
  contactName: 'Pat Lead',
  serviceDetail: { name: 'Spring push', type: 'PREVIEW', uuid: OID.campaign },
  ...(dispId || name ? { disposition: disposition(dispId || '', name || '') } : {}),
  ...extra,
});

module.exports = { OID, USER, world, load, saveRequest, disposition, appRequire };
