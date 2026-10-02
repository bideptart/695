/* People and access: the scope picker, the approvals inbox, and what each
   system role can see.

   These are the rules an administrator would otherwise only discover by being
   refused. */
const S = require('./scope.build.cjs');
const A = require('./approval-state.build.cjs');
const P = require('./permissions.build.cjs');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

console.log('  --- the scope picker ---');
let scope = S.emptyScope;
t('it starts at everything', scope.kind === 'all');
t('and does not silently include what does not exist yet', scope.includesFuture === false);

scope = S.scopeReducer(scope, { type: 'includes-future', value: true });
t('including later organisations is a deliberate tick', scope.includesFuture === true);
t('and the wording says which promise was made',
  S.describeScope(scope).includes('including ones created later'));
t('the other wording is explicit too',
  S.describeScope({ kind: 'all', ids: [], includesFuture: false }).includes('exists today'));

/* Ids chosen for brands are not ids for customers. Carrying them across would
   grant access to whatever happened to share an id. */
scope = S.scopeReducer(scope, { type: 'kind', kind: 'organisation' });
scope = S.scopeReducer(scope, { type: 'toggle', id: 'org-1' });
scope = S.scopeReducer(scope, { type: 'toggle', id: 'org-2' });
t('two organisations are chosen', scope.ids.length === 2);
scope = S.scopeReducer(scope, { type: 'toggle', id: 'org-1' });
t('toggling one off removes it', scope.ids.join() === 'org-2');
scope = S.scopeReducer(scope, { type: 'kind', kind: 'company' });
t('changing the kind drops the selection', scope.ids.length === 0);
t('and cannot include the future', scope.includesFuture === false);

scope = S.scopeReducer(scope, { type: 'includes-future', value: true });
t('a scoped grant may not include the future', scope.includesFuture === false);

t('a scope with nothing chosen is not complete', S.scopeIsComplete(scope) === false);
scope = S.scopeReducer(scope, { type: 'set-ids', ids: ['c-1', 'c-1', 'c-2'] });
t('duplicates are dropped', scope.ids.length === 2);
t('now it is complete', S.scopeIsComplete(scope) === true);
t('everything is always complete', S.scopeIsComplete({ kind: 'all', ids: [], includesFuture: false }) === true);

console.log('  --- and it tells you what a scoped grant cannot carry ---');
const TOP = ['invoice.view', 'cost.view', 'margin.view', 'audit.view'];
t('a scoped grant rejects the top-level keys', S.scopeRejects(scope, TOP).length === 4);
t('an unscoped one rejects nothing', S.scopeRejects({ kind: 'all', ids: [], includesFuture: false }, TOP).length === 0);

t('the body sent for everything carries the future flag',
  JSON.stringify(S.toGrantScope({ kind: 'all', ids: [], includesFuture: true })) ===
  '{"scope_kind":"all","includes_future":true}');
t('the body sent for a scope carries the ids',
  JSON.stringify(S.toGrantScope({ kind: 'company', ids: ['c-1'], includesFuture: false })) ===
  '{"scope_kind":"company","scope_ids":["c-1"]}');

console.log('  --- nobody approves their own request ---');
const ME = 'admin-me';
const THEM = 'admin-them';
const pending = { uuid: 'r1', status: 'pending', requested_by_uuid: THEM, expires_at: null };
const mine = { uuid: 'r2', status: 'pending', requested_by_uuid: ME, expires_at: null };

let view = A.approvalView(pending, ME, { canDecide: true });
t('somebody else\'s pending request can be approved', view.canApprove === true);
t('and rejected', view.canReject === true);
t('it sits in the pending tab', view.bucket === 'pending');

view = A.approvalView(mine, ME, { canDecide: true });
t('my own cannot be approved', view.canApprove === false);
t('nor rejected', view.canReject === false);
t('and it says why', view.blockedReason.includes('different platform admin'));
t('it sits in my tab', view.bucket === 'mine');
t('and it is flagged as mine', view.isOwn === true);

view = A.approvalView(pending, ME, { canDecide: false });
t('without the key it cannot be approved', view.canApprove === false);
t('and the refusal names the act', view.blockedReason.includes('approve or reject'));

console.log('  --- expiry and decisions ---');
const past = { uuid: 'r3', status: 'pending', requested_by_uuid: THEM, expires_at: '2020-01-01T00:00:00Z' };
view = A.approvalView(past, ME, { canDecide: true });
t('an expired request cannot be approved', view.canApprove === false);
t('it is marked expired', view.isExpired === true);
t('and moves out of the pending tab', view.bucket === 'decided');
t('the wording says expired', view.blockedReason === 'This request has expired.');

const approved = { uuid: 'r4', status: 'approved', requested_by_uuid: THEM };
view = A.approvalView(approved, ME, { canDecide: true });
t('an approved request is decided', view.bucket === 'decided');
t('and cannot be approved twice', view.canApprove === false);
t('the wording says what happened', view.blockedReason.includes('already approved'));

const future = { status: 'pending', requested_by_uuid: THEM, expires_at: '2099-01-01T00:00:00Z' };
t('a request that expires later is still live', A.isExpired(future) === false);
t('one with no expiry never expires', A.isExpired({ status: 'pending' }) === false);

console.log('  --- the inbox counts ---');
const inbox = [pending, mine, past, approved];
const counts = A.bucketCounts(inbox, ME);
t('one is waiting for me', counts.pending === 1);
t('one is mine', counts.mine === 1);
t('two are decided', counts.decided === 2);
t('the tabs add up to the whole inbox', counts.pending + counts.mine + counts.decided === inbox.length);
t('the pending tab holds the right one', A.filterBucket(inbox, 'pending', ME)[0].uuid === 'r1');

console.log('  --- a rejection needs a reason ---');
t('no reason is not enough', A.rejectionIsValid('') === false);
t('nor is whitespace', A.rejectionIsValid('   ') === false);
t('nor is null', A.rejectionIsValid(null) === false);
t('a sentence is', A.rejectionIsValid('Rate rise was not agreed') === true);

console.log('  --- what each system role sees in the navigation ---');
/* The nav groups, as the console builds them. If a role can reach a group it
   should not, this is where it shows. */
const NAV = [
  { title: 'People & access', items: [
    { label: 'Staff', permission: 'admin.view' },
    { label: 'Audit log', permission: 'audit.view' },
    { label: 'My account', permission: null },
  ] },
  { title: 'Customers', items: [{ label: 'Companies', permission: 'company.view' }] },
  { title: 'Pricing', items: [
    { label: 'Plans', permission: 'plan.view' },
    { label: 'Rate cards', permission: 'rate.view' },
  ] },
  { title: 'Cost & margin', items: [
    { label: 'Margin', permission: 'margin.view' },
    { label: 'Price book', permission: 'cost.view' },
  ] },
  { title: 'Money', items: [
    { label: 'Invoices', permission: 'invoice.view' },
    { label: 'Payments', permission: 'billing.view' },
  ] },
  { title: 'Reports', items: [{ label: 'Reports', permission: 'report.view' }] },
  { title: 'Support', items: [
    { label: 'Company 360', permission: 'company.view' },
    { label: 'Call trace', permission: 'support.trace' },
    { label: 'Recordings', permission: 'recording.play' },
  ] },
  { title: 'Trust & safety', items: [
    { label: 'Fraud', permission: 'fraud.view' },
    { label: 'Retention', permission: 'retention.view' },
  ] },
];

const groupsFor = (roleKey) =>
  P.visibleNavSections(NAV, P.stateForRole(roleKey)).map((section) => section.title);
const itemsFor = (roleKey) =>
  P.visibleNavSections(NAV, P.stateForRole(roleKey)).flatMap((s) => s.items.map((i) => i.label));

const owner = groupsFor('platform_owner');
t('the platform owner sees every group', owner.length === NAV.length);

const finance = groupsFor('finance');
const financeItems = itemsFor('finance');
t('finance sees Pricing', finance.includes('Pricing'));
t('finance sees Money', finance.includes('Money'));
t('finance sees Cost & margin', finance.includes('Cost & margin'));
/* The pack's rule: finance touches money, not customer data or recordings. */
t('finance cannot play a recording', !financeItems.includes('Recordings'));
t('finance cannot trace a call', !financeItems.includes('Call trace'));
t('finance cannot read the audit log', !financeItems.includes('Audit log'));

const l1 = groupsFor('support_l1');
const l1Items = itemsFor('support_l1');
t('support L1 sees Support', l1.includes('Support'));
t('support L1 sees Customers', l1.includes('Customers'));
t('support L1 sees nothing under Pricing', !l1.includes('Pricing'));
t('support L1 sees nothing under Money', !l1.includes('Money'));
t('support L1 sees nothing under Cost & margin', !l1.includes('Cost & margin'));
t('support L1 cannot read invoices', !l1Items.includes('Invoices'));
t('support L1 cannot play a recording', !l1Items.includes('Recordings'));
t('support L1 can trace a call', l1Items.includes('Call trace'));

const l2Items = itemsFor('support_l2');
t('support L2 still sees no invoices', !l2Items.includes('Invoices'));
t('support L2 gains nothing under Pricing', !groupsFor('support_l2').includes('Pricing'));

const compliance = groupsFor('compliance');
const complianceItems = itemsFor('compliance');
t('compliance reads the audit log', complianceItems.includes('Audit log'));
t('compliance may play a recording', complianceItems.includes('Recordings'));
t('compliance sees no Money', !compliance.includes('Money'));
t('compliance sees no Pricing', !compliance.includes('Pricing'));

const ops = itemsFor('network_ops');
t('network operations sees no invoices', !ops.includes('Invoices'));
t('network operations sees no margin', !ops.includes('Margin'));
t('network operations can trace a call', ops.includes('Call trace'));

const readOnly = itemsFor('read_only');
t('read only sees plans', readOnly.includes('Plans'));
t('read only sees no invoices', !readOnly.includes('Invoices'));
t('read only sees no audit log', !readOnly.includes('Audit log'));

const breakGlass = groupsFor('break_glass');
t('break-glass sees almost nothing', breakGlass.length <= 1);
t('and nothing commercial', !breakGlass.includes('Money'));

console.log('  --- my account is not gated ---');
t('every role sees it', ['finance', 'support_l1', 'read_only', 'break_glass'].every(
  (role) => itemsFor(role).includes('My account')));

console.log('  --- the markers a role builder must show ---');
t('company.purge needs a second person',
  P.sensitivityLabels(P.permissionDef('company.purge')).some((l) => l.includes('second platform admin')));
t('recording.play asks for the password again',
  P.sensitivityLabels(P.permissionDef('recording.play')).some((l) => l.includes('password')));
t('audit.view is not available on a scoped grant',
  P.sensitivityLabels(P.permissionDef('audit.view')).some((l) => l.includes('scoped grant')));
t('call.view is recorded as a read',
  P.sensitivityLabels(P.permissionDef('call.view')).some((l) => l.includes('read of personal data')));
t('an ordinary key has no markers', P.sensitivityLabels(P.permissionDef('company.view')).length === 0);
t('credit.issue is sometimes two-person',
  P.sensitivityLabels(P.permissionDef('credit.issue')).some((l) => l.includes('sometimes')));
/* A migration that raises anybody's price needs a second platform admin; one
   that does not, does not. A console that read this as never-two-person would
   promise a migration takes effect when it answers 202 and moves nobody. */
t('plan.migrate is sometimes two-person',
  P.sensitivityLabels(P.permissionDef('plan.migrate')).some((l) => l.includes('sometimes')));

console.log('  --- the collector has its own keys ---');
/* It used to borrow provisioning's, so granting "retry provisioning" silently
   also granted the right to start and stop fact collection. */
t('rollup.view exists', P.isKnownPermission('rollup.view') === true);
t('rollup.run exists', P.isKnownPermission('rollup.run') === true);
t('notification.edit exists', P.isKnownPermission('notification.edit') === true);
t('provisioning.retry no longer mentions collection',
  P.actFor('provisioning.retry') === 'retry a provisioning job');
const opsKeys = P.stateForRole('network_ops').keys;
t('network operations holds both collector keys',
  opsKeys.includes('rollup.view') && opsKeys.includes('rollup.run'));
const readerKeys = P.stateForRole('read_only').keys;
t('read only can watch a collection', readerKeys.includes('rollup.view'));
t('but not start one', !readerKeys.includes('rollup.run'));
t('support L1 can start neither',
  !P.stateForRole('support_l1').keys.includes('rollup.run'));

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
