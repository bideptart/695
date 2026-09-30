/* Drive the guard over the ONE route that means two things: POST /api/call-queue/save.
 *
 * Every refusal is paired with an allow of the same shape, and every allow with
 * a refusal, because a guard that refuses everything and a guard that allows
 * everything both look like a pass from one side.
 *
 * Run it twice - once over the tree as it came off 181, and once after
 * patch_queue_create_scope.py has been applied to that copy. The FIRST run is
 * the control: it must show the create refused, or the second run proves
 * nothing. Pass `before` or `after` as the second argument.
 *
 *   node drive-create.cjs <dist root> before|after
 */
const path = require('node:path');

const root = process.argv[2];
const phase = process.argv[3];
if (!root || (phase !== 'before' && phase !== 'after')) {
  console.error('usage: drive-create.cjs <dist root> before|after');
  process.exit(2);
}

const guard = require(path.join(root, 'middlewares', 'WorkdayPermissionGuard.js'));
const QueueModel = require(path.join(root, 'models', 'QueueModel.js'));
const RequireWorkdayPermission = guard.RequireWorkdayPermission || guard.default;

const COMPANY = 'company-acme-uuid';
const SALES = '6aab941a7adc636774859aa5';
const SUPPORT = '6aacf4017adc6367741233f6';
const SUPERVISOR_UUID = 'user-supervisor-1';
const ADMIN_UUID = 'user-admin-1';

/* The box a company ticks on a custom role, so the queue half is reached at all
   - workdayColumnForRole on 181 has no SUPERVISOR case and would otherwise
   refuse on the ROLE before any contact centre is read. */
const BOX = { agent_workday: { action: { queue_configure: true, workforce_decide: true } } };

const fixture = () => ([
  { _id: SALES, company_uuid: COMPANY, type: 'QUEUE', manager: { user_uuid: SUPERVISOR_UUID }, members: [] },
  { _id: SUPPORT, company_uuid: COMPANY, type: 'QUEUE', manager: JSON.stringify({ user_uuid: 'somebody-else' }), members: '[]' },
]);

let checks = 0;
let failures = 0;
const record = (okFlag, message) => {
  checks += 1;
  if (okFlag) console.log('   ok   ' + message);
  else { failures += 1; console.log('   FAIL ' + message); }
};

const run = (middleware, req) => new Promise((resolve) => {
  let settled = false;
  const res = {
    status(code) {
      return { json(body) { if (!settled) { settled = true; resolve({ status: code, body, nexted: false, req }); } return this; } };
    },
  };
  middleware(req, res, () => { if (!settled) { settled = true; resolve({ status: 200, body: null, nexted: true, req }); } });
});

const request = (auth, body) => ({ auth, body, method: 'POST', originalUrl: '/api/call-queue/save' });
const auth = (role, uuid, extra) => Object.assign({ uuid, company_uuid: COMPANY, role, settings: {} }, extra || {});
const admin = () => auth('ADMIN', ADMIN_UUID);
/* A contact-centre admin attached to SALES only. */
const scoped = () => auth('CONTACT-CENTER-ADMIN', SUPERVISOR_UUID, {
  __tree: BOX,
  settings: { admin_scope: { level: 'queue', queue_uuids: [SALES] } },
});

/* Exactly what callQueueRoute.js registers for POST /save, in each generation. */
const saveOptions = phase === 'after'
  ? { queue: (req) => (req.body || {}).uuid, queueMode: 'required-or-create' }
  : { queue: (req) => (req.body || {}).uuid, queueMode: 'required' };
const save = RequireWorkdayPermission('queue.configure', saveOptions);

/* A control from a route that is `required` in BOTH generations, so "the 422 is
   still there for everything else" is a test result and not a promise. */
const cancelCallback = RequireWorkdayPermission('queue.configure', {
  queue: (req) => (req.body || {}).queue_uuid,
  queueMode: 'required',
});

(async () => {
  console.log('   --- ' + phase.toUpperCase() + ': the guard as ' + (phase === 'after' ? 'patched' : 'it came off 181') + ' ---');

  QueueModel.__reset(fixture());
  const create = await run(save, request(admin(), { name: 'Inbound - Sales', extension: '8001' }));
  if (phase === 'before') {
    record(create.status === 422 && /which contact centre/i.test((create.body || {}).message || ''),
      'THE DEFECT  an account owner creating a queue is refused 422 - no uuid to give');
  } else {
    record(create.nexted === true,
      'FIXED       an account owner creating a queue reaches the handler');
  }

  QueueModel.__reset(fixture());
  const edit = await run(save, request(admin(), { uuid: SALES, name: 'Inbound - Sales' }));
  record(edit.nexted === true,
    'CONTROL     the same caller EDITING that queue reaches the handler in both generations');

  QueueModel.__reset(fixture());
  const editOther = await run(save, request(scoped(), { uuid: SUPPORT, name: 'Inbound - Support' }));
  record(editOther.status === 403 && (editOther.body || {}).message === 'That contact centre is not one of yours.',
    'UNCHANGED   a contact-centre admin editing a queue outside their reach is still 403');

  QueueModel.__reset(fixture());
  const editMine = await run(save, request(scoped(), { uuid: SALES, name: 'Inbound - Sales' }));
  record(editMine.nexted === true,
    'CONTROL     ...and the same caller editing their OWN queue still reaches the handler');

  QueueModel.__reset(fixture());
  const scopedCreate = await run(save, request(scoped(), { name: 'Inbound - New', extension: '8002' }));
  if (phase === 'before') {
    record(scopedCreate.status === 422, 'THE DEFECT  ...and so is everybody else, whatever their reach');
  } else {
    record(scopedCreate.status === 403 && /not create a new one/i.test((scopedCreate.body || {}).message || ''),
      'SCOPED      a contact-centre admin may NOT create a new contact centre - 403, and it says why');
  }

  QueueModel.__reset(fixture());
  const otherRoute = await run(cancelCallback, request(admin(), {}));
  record(otherRoute.status === 422 && /which contact centre/i.test((otherRoute.body || {}).message || ''),
    'UNCHANGED   a DIFFERENT write naming no queue is still 422 - the refusal was not deleted');

  console.log('');
  console.log('   CAVEAT: this drives the guard CODE in a copy. Nothing has been applied to');
  console.log('   181 and nothing restarted, so none of it is evidence about the running');
  console.log('   platform until a queue is created through the real website.');
  console.log('');
  console.log('   ' + checks + ' checks, ' + failures + ' failed.');
  process.exit(failures === 0 ? 0 : 1);
})().catch((error) => {
  console.error('   harness threw:', (error && error.stack) || error);
  process.exit(1);
});
