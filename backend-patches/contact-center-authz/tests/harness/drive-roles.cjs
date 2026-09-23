/* The contact-centre reach of every role the platform ACTUALLY holds.
 *
 * The users table on 181 holds four: ADMIN (84), MANAGER (4,011), SUB-ADMIN
 * (75) and AGENT (28). SUPERVISOR and CONTACT-CENTER-ADMIN are model roles that
 * a custom role resolves to; no row carries them today. So a matrix over the
 * four real ones is what says whether the guard works for this platform, and
 * AGENT is the control in every row: if it ever passes, the others passing
 * means nothing.
 *
 *   node drive-roles.cjs <dist root> before|after
 *
 * `before` expects SUB-ADMIN refused, which is the defect. `after` expects it
 * allowed. Both expect ADMIN and MANAGER allowed and AGENT refused, so a change
 * that fixes SUB-ADMIN by opening the door to everyone fails here.
 */
const path = require('node:path');

const root = process.argv[2];
const phase = process.argv[3];
if (!root || (phase !== 'before' && phase !== 'after')) {
  console.error('usage: drive-roles.cjs <dist root> before|after');
  process.exit(2);
}

const guard = require(path.join(root, 'middlewares', 'WorkdayPermissionGuard.js'));
const QueueModel = require(path.join(root, 'models', 'QueueModel.js'));
const RequireWorkdayPermission = guard.RequireWorkdayPermission || guard.default;

const COMPANY = 'company-acme-uuid';
const SALES = '6aab941a7adc636774859aa5';
const OTHER_COMPANY = 'company-somebody-else';

let checks = 0;
let failures = 0;
const record = (okFlag, message) => {
  checks += 1;
  if (okFlag) console.log('   ok   ' + message);
  else { failures += 1; console.log('   FAIL ' + message); }
};

const save = RequireWorkdayPermission('queue.configure', {
  queue: (req) => (req.body || {}).uuid,
  queueMode: 'required-or-create',
});

const run = (body, role, company) => new Promise((resolve) => {
  let settled = false;
  const res = {
    status(code) {
      return { json(b) { if (!settled) { settled = true; resolve({ status: code, body: b }); } return this; } };
    },
  };
  save({ auth: { uuid: 'u-' + role, company_uuid: company || COMPANY, role, settings: {} },
         body, method: 'POST', originalUrl: '/api/call-queue/save' },
       res, () => { if (!settled) { settled = true; resolve({ status: 200, nexted: true }); } });
});

const fixture = () => ([
  { _id: SALES, company_uuid: COMPANY, type: 'QUEUE', manager: { user_uuid: 'somebody' }, members: [] },
]);

/* Allowed for these roles in both generations; SUB-ADMIN only after the fix. */
const ALLOWED = phase === 'after'
  ? ['ADMIN', 'MANAGER', 'SUB-ADMIN']
  : ['ADMIN', 'MANAGER'];

(async () => {
  console.log('   --- ' + phase.toUpperCase() + ': create and edit, by the roles the users table holds ---');

  for (const role of ['ADMIN', 'MANAGER', 'SUB-ADMIN', 'AGENT']) {
    QueueModel.__reset(fixture());
    const create = await run({ name: 'Inbound - Sales', extension: '8001' }, role);
    QueueModel.__reset(fixture());
    const edit = await run({ uuid: SALES, name: 'Inbound - Sales' }, role);
    const want = ALLOWED.includes(role);
    const say = (r) => (r.nexted ? 'handler' : r.status + ' ' + ((r.body || {}).message || ''));
    record(Boolean(create.nexted) === want && Boolean(edit.nexted) === want,
      `${role.padEnd(9)} create: ${say(create).padEnd(52)} edit: ${say(edit)}`);
  }

  /* WHERE THE TENANT BOUNDARY IS, asserted rather than assumed.
     This guard does NOT check which company a named queue belongs to, for any
     company-wide role - it cannot, because it never loads the queue. The write
     is refused one layer down: campaign-api's `queue/upsert` takes
     `company_uuid` from the VERIFIED TOKEN and its update filter is
     `{ _id: requestData.uuid, company_uuid: companyId }`, so a queue in another
     company matches nothing (read off the live bundle,
     /var/www/prod/campaign-api/dist/src/index.js on 181).
     Both roles are driven so this reads as a property of the LAYER and not as
     something SUB-ADMIN gained: ADMIN has behaved this way since the guard went
     on. If a future change makes the guard tenant-aware, these two flip
     together and this note is what says why they were ever true. */
  for (const role of ['ADMIN', 'SUB-ADMIN']) {
    QueueModel.__reset(fixture());
    const crossTenant = await run({ uuid: SALES, name: 'Inbound - Sales' }, role, OTHER_COMPANY);
    const expected = phase === 'after' || role === 'ADMIN';
    record(Boolean(crossTenant.nexted) === expected,
      `BOUNDARY  ${role.padEnd(9)} from another company is not stopped HERE - campaign-api's `
      + 'upsert filter is the tenant check');
  }

  console.log('');
  console.log('   ' + checks + ' checks, ' + failures + ' failed.');
  process.exit(failures === 0 ? 0 : 1);
})().catch((error) => {
  console.error('   harness threw:', (error && error.stack) || error);
  process.exit(1);
});
