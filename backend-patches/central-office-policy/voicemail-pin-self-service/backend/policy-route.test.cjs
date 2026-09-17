const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');

const root = path.resolve(__dirname, 'dist/middlewares');
let storedSettings = { voicemail_pin: { value: '2468', voicemail_to_text: 'NO' } };
let lockedFields = [];

const User = {
  findOne: async () => ({ uuid: 'user-1', site_uuid: 'site-1', settings: storedSettings }),
};
const CompanyPolicyService = {
  readPolicy: async () => ({
    source: 'sections',
    settings: { company_policies: { voicemail: { min_pin_length: 6 } } },
  }),
  lockedViolations: async (_auth, stored, incoming) => {
    lockedFields.push({ stored, incoming });
    return stored.voicemail_pin.voicemail_to_text === incoming.voicemail_pin.voicemail_to_text
      ? []
      : ['voicemail'];
  },
};
const SitePolicyService = { lockedViolations: async () => [] };

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request.endsWith('/models/User') || request === '../models/User') return User;
  if (request.endsWith('/services/CompanyPolicyService') || request === '../services/CompanyPolicyService') {
    return CompanyPolicyService;
  }
  if (request.endsWith('/services/SitePolicyService') || request === '../services/SitePolicyService') {
    return SitePolicyService;
  }
  if (request.endsWith('/lib/companySection') || request === '../lib/companySection') {
    return { minPinLengthFrom: (policies) => policies?.voicemail?.min_pin_length || 4 };
  }
  return originalLoad.call(this, request, parent, isMain);
};

const { VoicemailPinPolicy } = require(path.join(root, 'VoicemailPinPolicy.js'));
const { CompanyPolicyLock } = require(path.join(root, 'CompanyPolicyLock.js'));
Module._load = originalLoad;

const request = (value) => ({
  auth: { uuid: 'user-1', company_uuid: 'company-1', role: 'USER' },
  body: { key: 'settings', value },
  params: {},
});
const response = () => ({
  statusCode: 200,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test('self-service body accepts a numeric PIN at the company minimum', async () => {
  const res = response();
  let nexted = false;
  await VoicemailPinPolicy(request({ voicemail_pin: { value: '246810' } }), res, () => {
    nexted = true;
  });
  assert.equal(nexted, true);
  assert.equal(res.statusCode, 200);
});

test('self-service body rejects a short or non-numeric new PIN', async () => {
  for (const value of ['1234', 'abcdef']) {
    const res = response();
    let nexted = false;
    await VoicemailPinPolicy(request({ voicemail_pin: { value } }), res, () => {
      nexted = true;
    });
    assert.equal(nexted, false);
    assert.equal(res.statusCode, 422);
    assert.equal(res.body.min_pin_length, 6);
  }
});

test('an unchanged legacy PIN survives an unrelated preferences save', async () => {
  const res = response();
  let nexted = false;
  await VoicemailPinPolicy(request(storedSettings), res, () => {
    nexted = true;
  });
  assert.equal(nexted, true);
});

test('policy locks ignore the private PIN but still govern voicemail behaviour', async () => {
  process.env.COMPANY_POLICY_LOCK = 'enforce';
  process.env.OFFICE_POLICY_LOCK = 'enforce';
  lockedFields = [];
  const pinOnlyRes = response();
  let pinOnlyNext = false;
  await CompanyPolicyLock(
    request({ voicemail_pin: { value: '246810', voicemail_to_text: 'NO' } }),
    pinOnlyRes,
    () => {
      pinOnlyNext = true;
    },
  );
  assert.equal(pinOnlyNext, true);
  assert.equal(lockedFields[0].incoming.voicemail_pin.value, '2468');

  const behaviourRes = response();
  await CompanyPolicyLock(
    request({ voicemail_pin: { value: '246810', voicemail_to_text: 'YES' } }),
    behaviourRes,
    () => {},
  );
  assert.equal(behaviourRes.statusCode, 403);
  assert.deepEqual(behaviourRes.body.locked_fields, ['voicemail']);
});

test('the live auth route includes both central policy middleware', () => {
  const source = require('node:fs').readFileSync(path.resolve(__dirname, 'live/authRoute.js'), 'utf8');
  assert.match(source, /CompanyPolicyLock_1\.CompanyPolicyLock/);
  assert.match(source, /VoicemailPinPolicy_1\.VoicemailPinPolicy/);
  assert.match(source, /post\("\/update-user-setting"[\s\S]*CompanyPolicyLock_1\.CompanyPolicyLock[\s\S]*VoicemailPinPolicy_1\.VoicemailPinPolicy/);
});
