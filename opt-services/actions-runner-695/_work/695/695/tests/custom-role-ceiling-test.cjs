/* A custom role may never exceed the built-in role it is based on.
 *
 * The shapes in these tests are not invented. They are the shapes read out of
 * the live database on 104.194.8.181 (hostname `reliablesite`) on 20 September
 * 2026: stored trees are wrapped in `plan_features`, the four built-in roles
 * differ from each other by almost nothing, and every custom role on the
 * platform carries keys the built-in trees have never heard of.
 *
 * The one thing these tests must not let slip is the difference between a box
 * the parent has switched OFF and a box the parent does not have AT ALL. Both
 * have to be refused, and they have to be refused under different names,
 * because they need different fixes.
 */

const {
  isGranted,
  planFeaturesOf,
  isPlanFeatureWrapped,
  permissionLeaves,
  exceedsParent,
  withinParent,
  capToParent,
  describeRefusals,
} = require('./custom-role-ceiling.build.cjs');

let passed = 0;
let failed = 0;

const is = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a === b) {
    passed += 1;
  } else {
    failed += 1;
    console.error(`FAIL ${name}\n  expected ${b}\n  actual   ${a}`);
  }
};

const ok = (name, condition) => {
  if (condition) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}`);
  }
};

/* ---------------------------------------------------------------- */
/* Reading a tick box                                                */
/* ---------------------------------------------------------------- */

ok('true is granted', isGranted(true));
ok('the string "true" is granted (live rows carry it)', isGranted('true'));
ok('1 is granted', isGranted(1));
ok('false is not granted', !isGranted(false));
ok('the string "false" is not granted', !isGranted('false'));
ok('0 is not granted', !isGranted(0));
ok('undefined is not granted', !isGranted(undefined));
ok('null is not granted', !isGranted(null));
ok('an empty string is not granted', !isGranted(''));

/* ---------------------------------------------------------------- */
/* The plan_features wrapper                                         */
/* ---------------------------------------------------------------- */

const wrapped = { plan_features: { chat: { action: { edit: true } } } };
const bare = { chat: { action: { edit: true } } };

ok('a stored tree is recognised as wrapped', isPlanFeatureWrapped(wrapped));
ok('a browser-built tree is not wrapped', !isPlanFeatureWrapped(bare));
is('unwrapping a wrapped tree reaches the module map', planFeaturesOf(wrapped), bare);
is('unwrapping a bare tree leaves it alone', planFeaturesOf(bare), bare);

/* A tree that happens to carry plan_features BESIDE other keys is not the
   wrapper shape. Guessing here would silently drop the sibling keys. */
const ambiguous = { plan_features: { chat: {} }, chat: { action: { edit: true } } };
ok('plan_features beside other keys is not treated as the wrapper', !isPlanFeatureWrapped(ambiguous));
is('an ambiguous tree is not unwrapped', planFeaturesOf(ambiguous), ambiguous);

/* This is the control that the whole file turns on. The brief's own worked
   example failed because a lookup went down the unwrapped path against a
   wrapped tree and returned nothing — and the negative control returned
   nothing too, so the query could not tell the two apart. Here the positive
   lookup must succeed through the wrapper, and the invented one must not. */
const wrappedLeaves = permissionLeaves(wrapped);
is('CONTROL positive: chat.action.edit resolves through the wrapper', wrappedLeaves.get('chat.action.edit'), true);
is('CONTROL negative: an invented path resolves to nothing', wrappedLeaves.get('zzz_invented.action.edit'), undefined);
is('CONTROL: the wrapper key itself is not a leaf', wrappedLeaves.get('plan_features'), undefined);

/* ---------------------------------------------------------------- */
/* Walking a tree                                                    */
/* ---------------------------------------------------------------- */

const mixed = {
  plan_features: {
    chat: { IS_SHOW: true, action: { view: true, edit: false } },
    billing: { IS_SHOW: false, action: { view: 'true', cancel_plan: 0 } },
  },
};
const mixedLeaves = permissionLeaves(mixed);
is('IS_SHOW is not a permission', mixedLeaves.has('chat.IS_SHOW'), false);
is('a false leaf is kept, as false', mixedLeaves.get('chat.action.edit'), false);
is('a string "true" leaf normalises to true', mixedLeaves.get('billing.action.view'), true);
is('a 0 leaf normalises to false', mixedLeaves.get('billing.action.cancel_plan'), false);
is('four permission leaves in that tree', mixedLeaves.size, 4);

/* ---------------------------------------------------------------- */
/* The ceiling itself                                                */
/* ---------------------------------------------------------------- */

/* The parent here is shaped like the MANAGER row read off 181: it carries
   `chat` and `billing`, and it does NOT carry `campaign` or `ai`, because the
   seeded built-in trees predate both features. */
const parentManager = {
  plan_features: {
    chat: { IS_SHOW: true, action: { view: true, edit: true }, access: { DIRECT_MESSAGE: false } },
    billing: { IS_SHOW: true, action: { view: true, cancel_plan: false } },
    account_setting: { access: { USER: { action: { view: true, edit: true, delete: false } } } },
  },
};

const proposalInside = {
  plan_features: {
    chat: { IS_SHOW: true, action: { view: true, edit: false }, access: { DIRECT_MESSAGE: false } },
    billing: { IS_SHOW: true, action: { view: true, cancel_plan: false } },
    account_setting: { access: { USER: { action: { view: true, edit: false, delete: false } } } },
  },
};

is('a proposal that grants less than its parent is refused nothing', exceedsParent(proposalInside, parentManager), []);
ok('withinParent agrees', withinParent(proposalInside, parentManager));
is('capping it changes nothing', capToParent(proposalInside, parentManager).changed, false);
is('and hands the tree back in the shape it arrived in', capToParent(proposalInside, parentManager).permission, proposalInside);

/* The real "Company Admin" custom role on 181: parent MANAGER, but it turns on
   a box MANAGER has switched off, and a whole module MANAGER does not carry. */
const proposalOverreaching = {
  plan_features: {
    chat: { IS_SHOW: true, action: { view: true, edit: true }, access: { DIRECT_MESSAGE: true } },
    billing: { IS_SHOW: true, action: { view: true, cancel_plan: true } },
    account_setting: { access: { USER: { action: { view: true, edit: true, delete: true } } } },
    campaign: { IS_SHOW: true, action: { summary: true, delete: true } },
  },
};

is('every over-reach is found, and named by its reason', exceedsParent(proposalOverreaching, parentManager), [
  { path: 'account_setting.access.USER.action.delete', reason: 'denied-by-parent' },
  { path: 'billing.action.cancel_plan', reason: 'denied-by-parent' },
  { path: 'campaign.action.delete', reason: 'absent-from-parent' },
  { path: 'campaign.action.summary', reason: 'absent-from-parent' },
  { path: 'chat.access.DIRECT_MESSAGE', reason: 'denied-by-parent' },
]);
ok('withinParent says no', !withinParent(proposalOverreaching, parentManager));

const capped = capToParent(proposalOverreaching, parentManager);
ok('capping reports that it changed something', capped.changed);
is('the capped tree is still wrapped', isPlanFeatureWrapped(capped.permission), true);
is('a box the parent denies is switched off, not deleted', capped.permission.plan_features.billing.action.cancel_plan, false);
is('a box the parent does not carry is switched off, not deleted', capped.permission.plan_features.campaign.action.summary, false);
is('the module the parent does not carry is kept, so the screen keeps its shape', typeof capped.permission.plan_features.campaign, 'object');
is('a grant the parent allows survives', capped.permission.plan_features.chat.action.edit, true);
is('IS_SHOW is carried through untouched even where everything under it was refused', capped.permission.plan_features.campaign.IS_SHOW, true);
is('capping is idempotent — a capped tree caps to itself', capToParent(capped.permission, parentManager).changed, false);
is('the original proposal was not mutated', proposalOverreaching.plan_features.billing.action.cancel_plan, true);

/* ---------------------------------------------------------------- */
/* Mixed shapes: a browser-built tree against a stored parent         */
/* ---------------------------------------------------------------- */

const bareProposal = {
  chat: { action: { view: true, edit: true } },
  billing: { action: { cancel_plan: true } },
};
is('a bare proposal is still measured against a wrapped parent', exceedsParent(bareProposal, parentManager), [
  { path: 'billing.action.cancel_plan', reason: 'denied-by-parent' },
]);
is('and comes back bare, as it arrived', isPlanFeatureWrapped(capToParent(bareProposal, parentManager).permission), false);
is('with the over-reach off', capToParent(bareProposal, parentManager).permission.billing.action.cancel_plan, false);

/* ---------------------------------------------------------------- */
/* Fail closed on rubbish                                            */
/* ---------------------------------------------------------------- */

is('a proposal with no parent tree keeps nothing it asked for', exceedsParent({ chat: { action: { view: true } } }, null), [
  { path: 'chat.action.view', reason: 'absent-from-parent' },
]);
is('an empty proposal exceeds nothing', exceedsParent({}, parentManager), []);
is('a null proposal exceeds nothing', exceedsParent(null, parentManager), []);
is('a null proposal caps to an empty tree', capToParent(null, parentManager).permission, {});
is('an array is not a tree', permissionLeaves([1, 2, 3]).size, 0);

/* ---------------------------------------------------------------- */
/* What the administrator is told                                    */
/* ---------------------------------------------------------------- */

is('nothing refused reads as a reassurance', describeRefusals([]), 'This role stays inside what its base role allows.');
ok('one denied box reads in the singular', describeRefusals([{ path: 'a.b', reason: 'denied-by-parent' }]).includes('1 box the base role does not have'));
ok('a mixed refusal names both kinds', (() => {
  const text = describeRefusals(exceedsParent(proposalOverreaching, parentManager));
  return text.includes('3 boxes the base role does not have') && text.includes('2 boxes that are not in the base role at all');
})());
ok('the sentence says the rule out loud', describeRefusals([{ path: 'a.b', reason: 'denied-by-parent' }]).includes('never do more than the role it is based on'));

console.log(`custom-role-ceiling: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
