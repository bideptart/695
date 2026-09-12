/* Who may block for which numbers - the pure rule, proved without a database.
   npx esbuild ... (see the bundle line in README) ; node tests/blockReach-test.cjs */
const { computeReach, reachAllows, lineFromDid } = require('./blockReach.build.cjs');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };
const line = (number, over) => ({ number, label: '', site_uuid: 'site-A', user_uuid: null, route: 'EXTENSION', route_value: '1000', ...over });
const dids = [
  line('+15155814131', { user_uuid: 'owner', route: 'EXTENSION', route_value: '1000' }),
  line('+16055550100', { route: 'GROUP', route_value: 'grp-sales' }),
  line('+16055550200', { site_uuid: 'site-B', route: 'GROUP', route_value: 'grp-support' }),
  line('+16055550300', { site_uuid: 'site-B', user_uuid: 'agent-1' }),
];
const reach = (over) => computeReach({ role: 'AGENT', own_uuid: 'me', stored_scope: null, site_uuid: 'site-A', managed_group_uuids: [], member_group_uuids: [], dids, ...over });

console.log('  --- reach by role ---');
t('owner: whole company, every line', reach({ role: 'ADMIN' }).level === 'company' && reach({ role: 'ADMIN' }).lines.length === 4);
t('location admin, nothing stored: own location', (() => { const r = reach({ role: 'MANAGER' }); return r.level === 'lines' && r.lines.map((l) => l.number).join() === '+15155814131,+16055550100'; })());
t('location admin with stored locations', reach({ role: 'MANAGER', stored_scope: { level: 'location', location_uuids: ['site-B'] } }).lines.length === 2);
t('location admin with stored company = owner reach', reach({ role: 'MANAGER', stored_scope: { level: 'company' } }).level === 'company');
t('location admin with no site reaches nothing', reach({ role: 'MANAGER', site_uuid: null }).lines.length === 0);
t('group admin: the lines of the groups they run', reach({ role: 'SUB-ADMIN', managed_group_uuids: ['grp-sales'] }).lines.map((l) => l.number).join() === '+16055550100');
t('group admin with a stored group list', reach({ role: 'SUB-ADMIN', stored_scope: { level: 'group', group_uuids: ['grp-support'] } }).lines.map((l) => l.number).join() === '+16055550200');
t('group admin running nothing reaches nothing', reach({ role: 'SUB-ADMIN' }).lines.length === 0);
t('supervisor: the lines of the groups they belong to', reach({ role: 'SUPERVISOR', member_group_uuids: ['grp-sales', 'grp-support'] }).lines.length === 2);
t('supervisor ignores a stored scope', reach({ role: 'SUPERVISOR', stored_scope: { level: 'company' } }).level === 'lines');
t('agent: own numbers only', (() => { const r = reach({ role: 'AGENT', own_uuid: 'agent-1' }); return r.level === 'own' && r.lines.length === 1; })());
t('unknown role is treated as an agent', reach({ role: '' }).level === 'own');

console.log('  --- the gate ---');
t('personal always passes', reachAllows(reach({ role: 'AGENT' }), 'personal', []).ok);
t('agent cannot block for the company', reachAllows(reach({ role: 'AGENT' }), 'company', []).ok === false);
t('group admin cannot block for the company', reachAllows(reach({ role: 'SUB-ADMIN', managed_group_uuids: ['grp-sales'] }), 'company', []).ok === false);
t('owner can', reachAllows(reach({ role: 'ADMIN' }), 'company', []).ok);
t('group admin can block on their line', reachAllows(reach({ role: 'SUB-ADMIN', managed_group_uuids: ['grp-sales'] }), 'shared', ['+1 605 555 0100']).ok);
t('...but not on another line', (() => { const v = reachAllows(reach({ role: 'SUB-ADMIN', managed_group_uuids: ['grp-sales'] }), 'shared', ['+16055550200']); return v.ok === false && v.message.includes('+16055550200'); })());
t('shared with no lines is refused', reachAllows(reach({ role: 'ADMIN' }), 'shared', []).ok === false);
t('the refusal says what they can do', reachAllows(reach({ role: 'AGENT' }), 'company', []).message.includes('your own numbers'));
t('lineFromDid reads the route out of the JSON', (() => { const l = lineFromDid({ did_number: '+1', site_uuid: 's', user_uuid: null, forward_call_actions: JSON.stringify({ call_handling: { business_hours: { type: 'group', value: 'g1', label: 'Sales' } } }) }); return l.route === 'GROUP' && l.route_value === 'g1' && l.label === 'Sales'; })());
console.log(`\n  ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
