/* Drive the PATCHED WorkdayPermissionGuard.js.
 *
 * Every refusal below is paired with an allow of the same shape. A 403 on its
 * own would only prove the route stopped working, which is the mistake this
 * programme keeps writing down.
 *
 * Queue ids are 24-hex ObjectIds taken verbatim from the live switch journal on
 * 181, not invented dashed uuids. Lane R's 361 assertions all passed against
 * dashed fixtures while the code underneath would have dropped every real queue
 * id; using the real shape here is the point, not a detail.
 *
 * WHICH ROLE THE QUEUE NARROWING BINDS ON, said out loud because it decides how
 * much this proves.
 *
 *   `workdayColumnForRole` in the LIVE constants file maps ADMIN/SUPER-ADMIN to
 *   the ADMIN column, MANAGER/SUB-ADMIN to the SUPERVISOR column, and
 *   EVERYTHING ELSE to AGENT -- including the literal string "SUPERVISOR",
 *   which is not one of its cases.
 *
 * So on 181 today a caller whose resolved system role is SUPERVISOR or
 * CONTACT-CENTER-ADMIN reads as an AGENT and is refused by the ROLE half before
 * the queue half is ever reached. That is the live file, not this patch, and it
 * is left alone: the column table is role-model territory and role-model.ts is
 * frozen under audit, so it is written up as a note rather than edited.
 *
 * The queue half is therefore driven two ways, and both are real:
 *   * with an explicit tree box, which `resolveWorkdayPermission` honours
 *     BEFORE the column default. Any company that ticks the box on a custom
 *     role takes this path today, so this is a live surface and not a
 *     hypothetical one.
 *   * with no box, to assert the AGENT-column fact as a TEST RESULT rather than
 *     a paragraph somebody may not read.
 */
const path = require('node:path');

const root = process.argv[2];
if (!root) {
  console.error('usage: drive.cjs <patched dist root>');
  process.exit(2);
}

const guard = require(path.join(root, 'middlewares', 'WorkdayPermissionGuard.js'));
const QueueModel = require(path.join(root, 'models', 'QueueModel.js'));
const RequireWorkdayPermission = guard.RequireWorkdayPermission || guard.default;

const COMPANY = 'company-acme-uuid';
const SALES = '6aab941a7adc636774859aa5';
const SUPPORT = '6aacf4017adc6367741233f6';
const SUPERVISOR_UUID = 'user-supervisor-1';
const AGENT_UUID = 'user-agent-1';
const ADMIN_UUID = 'user-admin-1';

/* The box a company ticks on a custom role. Read by `readPermission` at
   `agent_workday.action.<key with dots as underscores>` -- the key-shape trap
   this project has been caught by before, so it is spelled out. */
const BOX = {
  agent_workday: {
    action: { workforce_decide: true, reports_agents_view: true },
  },
};

/* Two contact centres in one company. SALES holds the supervisor as its
   manager in the OBJECT shape; SUPPORT holds somebody else in the LEGACY
   STRING shape. Both branches of the guard's own $or are therefore exercised,
   and the supervisor is provably not in SUPPORT by either route. */
const fixture = () => ([
  {
    _id: SALES,
    company_uuid: COMPANY,
    type: 'QUEUE',
    manager: { user_uuid: SUPERVISOR_UUID },
    members: [{ user_uuid: AGENT_UUID }],
  },
  {
    _id: SUPPORT,
    company_uuid: COMPANY,
    type: 'QUEUE',
    manager: JSON.stringify({ user_uuid: 'somebody-else' }),
    members: JSON.stringify([{ user_uuid: 'somebody-else' }]),
  },
]);

let checks = 0;
let failures = 0;
const record = (okFlag, message) => {
  checks += 1;
  if (okFlag) {
    console.log('   ok   ' + message);
  } else {
    failures += 1;
    console.log('   FAIL ' + message);
  }
};

const run = (middleware, req) =>
  new Promise((resolve) => {
    let settled = false;
    const res = {
      status(code) {
        return {
          json(body) {
            if (!settled) { settled = true; resolve({ status: code, body, nexted: false, req }); }
            return this;
          },
        };
      },
    };
    middleware(req, res, () => {
      if (!settled) { settled = true; resolve({ status: 200, body: null, nexted: true, req }); }
    });
  });

const request = (auth, body) => ({
  auth,
  body,
  method: 'POST',
  originalUrl: '/api/call-queue/harness',
});

const auth = (role, uuid, extra) => Object.assign({
  uuid,
  company_uuid: COMPANY,
  role,
  settings: {},
}, extra || {});

/* A supervisor of SALES whose company has ticked the box. */
const supervisor = () => auth('SUPERVISOR', SUPERVISOR_UUID, { __tree: BOX });

(async () => {
  console.log('   --- the fixture ---');
  console.log('   SALES   ' + SALES + '  this supervisor is its manager (object shape)');
  console.log('   SUPPORT ' + SUPPORT + '  somebody else, stored as a JSON string');
  console.log('');

  const write = RequireWorkdayPermission('workforce.decide', {
    queue: (req) => (req.body || {}).queue_uuid,
    queueMode: 'required',
  });
  const list = RequireWorkdayPermission('reports.agents.view', {
    queue: (req) => (req.body || {}).queue_uuids,
    queueMode: 'filter',
  });

  /* ---- A. THE CROSS-QUEUE PAIR, which is what the audit asked for -------- */
  console.log('   A. The cross-queue pair');

  QueueModel.__reset(fixture());
  const allowed = await run(write, request(supervisor(), { queue_uuid: SALES }));
  record(allowed.nexted === true,
    'ALLOWED  supervisor of SALES decides time off in SALES -> reaches the handler');

  QueueModel.__reset(fixture());
  const denied = await run(write, request(supervisor(), { queue_uuid: SUPPORT }));
  record(denied.status === 403,
    'DENIED   the same caller, same route, same body shape, in SUPPORT -> 403');
  record(!!denied.body && denied.body.message === 'That contact centre is not one of yours.',
    'DENIED   and the sentence is about the contact centre, not the role');

  record(allowed.nexted === true && denied.status === 403,
    'THE PAIR one caller, one route, two contact centres, two answers, and the');
  console.log('            only difference between them is the contact centre.');

  /* ---- B. Company-wide reach is not narrowed ---------------------------- */
  console.log('');
  console.log('   B. Company-wide reach');
  QueueModel.__reset(fixture());
  const adminOther = await run(write, request(auth('ADMIN', ADMIN_UUID), { queue_uuid: SUPPORT }));
  record(adminOther.nexted === true, 'ALLOWED  an ADMIN reaches SUPPORT');

  /* ---- C. The role half still fires first ------------------------------- */
  console.log('');
  console.log('   C. Role before queue');
  QueueModel.__reset(fixture());
  const agent = await run(write, request(auth('AGENT', AGENT_UUID), { queue_uuid: SALES }));
  record(agent.status === 403,
    'DENIED   an AGENT is refused in SALES even though they are a member of it');
  record(!!agent.body && agent.body.message !== 'That contact centre is not one of yours.',
    'DENIED   and refused on the ROLE, before any contact centre is read');

  /* ---- D. A write that names no contact centre -------------------------- */
  console.log('');
  console.log('   D. A write that names nothing');
  QueueModel.__reset(fixture());
  const noQueue = await run(write, request(supervisor(), {}));
  record(noQueue.status === 422,
    'DENIED   422, not a company-wide pass by omission');
  record(!!noQueue.body && /which contact centre/i.test(noQueue.body.message || ''),
    'DENIED   and it asks which contact centre, which a caller can act on');

  QueueModel.__reset(fixture());
  const selfWrite = RequireWorkdayPermission('duty.own', {
    othersKey: 'duty.others',
    target: (req) => (req.body || {}).user_uuid,
    queue: (req) => (req.body || {}).queue_uuid,
    queueMode: 'required',
  });
  const ownDuty = await run(selfWrite, request(auth('AGENT', AGENT_UUID), { user_uuid: AGENT_UUID }));
  record(ownDuty.nexted === true,
    'ALLOWED  ...but changing your OWN duty names no contact centre and still works');

  /* ---- E. Fail closed when the reach cannot be read --------------------- */
  console.log('');
  console.log('   E. Fail closed');
  QueueModel.__reset(fixture());
  QueueModel.__throwOnNextFind();
  const broken = await run(write, request(supervisor(), { queue_uuid: SALES }));
  record(broken.status === 403, 'DENIED   the reach lookup fails -> 403, not a pass');

  QueueModel.__reset(fixture());
  QueueModel.__throwOnNextFind();
  const brokenAdmin = await run(write, request(auth('ADMIN', ADMIN_UUID), { queue_uuid: SALES }));
  record(brokenAdmin.nexted === true,
    'ALLOWED  the same failure does not lock an ADMIN out - the control for the line above');

  /* ---- F. A list narrows instead of refusing ---------------------------- */
  console.log('');
  console.log('   F. Lists narrow, they do not refuse');
  QueueModel.__reset(fixture());
  const emptyAsk = await run(list, request(supervisor(), {}));
  record(emptyAsk.nexted === true, 'ALLOWED  a supervisor may read agent reports');
  record(Array.isArray(emptyAsk.req.mcmQueueScope) &&
         emptyAsk.req.mcmQueueScope.length === 1 &&
         emptyAsk.req.mcmQueueScope[0] === SALES,
    'NARROWED an empty queue_uuids becomes [SALES] - NOT every queue in the company');

  QueueModel.__reset(fixture());
  const askOther = await run(list, request(supervisor(), { queue_uuids: [SUPPORT] }));
  record(askOther.nexted === true, 'ALLOWED  asking about SUPPORT is not refused outright');
  record(Array.isArray(askOther.req.mcmQueueScope) && askOther.req.mcmQueueScope.length === 0,
    'NARROWED ...it is narrowed to [], which a handler must read as "nothing"');

  QueueModel.__reset(fixture());
  const adminList = await run(list, request(auth('ADMIN', ADMIN_UUID), {}));
  record(adminList.nexted === true && adminList.req.mcmQueueScope === null,
    'NARROWED an ADMIN asking for nothing gets null - every queue, and null is not []');

  /* ---- G. The id-shape regression, driven rather than asserted ---------- */
  console.log('');
  console.log('   G. The id shape');
  QueueModel.__reset([{
    _id: SALES, company_uuid: COMPANY, type: 'QUEUE',
    manager: { user_uuid: SUPERVISOR_UUID }, members: [],
  }]);
  const shape = await run(write, request(supervisor(), { queue_uuid: SALES }));
  record(shape.nexted === true,
    'REGRESSION a 24-hex ObjectId queue id is honoured. V1 dropped it as "not a');
  console.log('            uuid" and refused this caller as readily as the attacker.');

  /* ---- H. THE LIMITATION, as a test result and not as prose ------------- */
  console.log('');
  console.log('   H. What this does NOT bind on today');
  QueueModel.__reset(fixture());
  const noBox = await run(write, request(auth('SUPERVISOR', SUPERVISOR_UUID), { queue_uuid: SALES }));
  record(noBox.status === 403,
    'LIMIT    a SUPERVISOR with NO tree box is refused - workdayColumnForRole has');
  console.log('            no SUPERVISOR case, so the live column table reads them as an');
  console.log('            AGENT and the role half refuses before the queue half runs.');
  record(!!noBox.body && noBox.body.message !== 'That contact centre is not one of yours.',
    'LIMIT    and the refusal is the ROLE one, which is how you can tell');
  console.log('            the queue half never ran.');
  console.log('');
  console.log('            So on 181 today the queue narrowing binds on a custom role with');
  console.log('            an explicit box, and on nobody else, until lane G\'s two role');
  console.log('            rows land and workdayColumnForRole learns them. MANAGER stays');
  console.log('            company-wide by lane R\'s stated gap. This is NOT closed.');

  console.log('');
  console.log('   CAVEAT: this drives the patched CODE. Nothing has been applied to 181');
  console.log('   and nothing restarted, so none of the above is evidence about the');
  console.log('   running platform. The live cross-queue pair needs two real queue');
  console.log('   calls and has not been fired.');
  console.log('');
  console.log('   ' + checks + ' checks, ' + failures + ' failed.');
  process.exit(failures === 0 ? 0 : 1);
})().catch((error) => {
  console.error('   harness threw:', (error && error.stack) || error);
  process.exit(1);
});
