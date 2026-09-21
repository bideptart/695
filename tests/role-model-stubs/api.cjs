/* The four calls the wired screens make, answered from memory.

   The role list carries the shared PREDEFINED row AND this company's own copy
   of AGENT with one leaf turned off, so the diff badge has something real to
   count and the panel has a company copy to reset. */

const { COMPANY_UUID } = require('./use-user.cjs');

const sharedAgent = {
  uuid: 'r-shared-agent',
  role_uuid: 'r-shared-agent',
  name: 'AGENT',
  description: 'Answers calls',
  company_uuid: 'PREDEFINED',
  permission: {
    plan_features: {
      monitoring: {
        access: { ALL_CALLS: true },
        action: { listen: true, barge: true, hangup: true, wishper: true },
      },
    },
  },
};

const companyAgent = {
  uuid: 'r-company-agent',
  role_uuid: 'r-shared-agent',
  name: 'AGENT',
  description: 'Answers calls',
  company_uuid: COMPANY_UUID,
  permission: {
    plan_features: {
      monitoring: {
        /* EXACTLY TWO leaves differ from the shared row above. The badge test
           counts them, so a reader that counted nothing — or everything —
           fails rather than passing on a number that happens to be non-zero. */
        access: { ALL_CALLS: false },
        action: { listen: false, barge: true, hangup: true, wishper: true },
      },
    },
  },
};

const rows = [sharedAgent, companyAgent];

exports.SHARED_AGENT = sharedAgent;
exports.COMPANY_AGENT = companyAgent;
/* The same rows the test seeds the query cache with, so the seed and the
   fetcher can never answer two different things. */
exports.userRolesRows = rows;

/* Every body the screens send, kept so a test can assert the SHAPE the server
   lane actually implemented rather than the one the screens once proposed. */
const sent = [];
exports.sent = sent;
exports.lastSent = (fn) => [...sent].reverse().find((call) => call.fn === fn) || null;
exports.clearSent = () => {
  sent.length = 0;
};

exports.userRolesList = async () => ({ data: { data: { result: { rows } } } });
exports.upsertCustomRole = async (body) => {
  sent.push({ fn: 'upsertCustomRole', body });
  return { data: { data: { message: 'saved' } } };
};
exports.deleteCustomRole = async (uuid) => {
  sent.push({ fn: 'deleteCustomRole', body: { uuid } });
  return { data: { data: { message: 'deleted' } } };
};
exports.setPersonOfficeScope = async (id, axes) => {
  sent.push({ fn: 'setPersonOfficeScope', body: { id, ...axes } });
  return { data: { data: { message: 'saved' } } };
};
exports.setMembershipRole = async (body) => {
  sent.push({ fn: 'setMembershipRole', body });
  return { data: { data: { result: body } } };
};
exports.setSupervisorDutySwitch = async (body) => {
  sent.push({ fn: 'setSupervisorDutySwitch', body });
  return { data: { data: { result: body } } };
};
exports.getRoleModelCapability = async () => ({ data: { data: { result: { capabilities: {} } } } });
