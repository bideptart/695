/* Leaving a form with unsaved changes asks first. */
const L = require('./build/leave-guard.cjs');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

console.log('  --- nothing unsaved ---');
t('with no guard, leaving is allowed and nobody is asked', L.mayLeave(() => { throw new Error('asked'); }) === true && L.leaveQuestion() === null);
{
  const remove = L.setLeaveGuard(() => null);
  t('a guard with nothing to lose asks nothing', L.mayLeave(() => { throw new Error('asked'); }) === true);
  remove();
}

console.log('  --- unsaved changes ---');
{
  let unsaved = 2;
  const remove = L.setLeaveGuard(() => (unsaved ? `${unsaved} add-on settings are not saved. Leave without saving them?` : null));
  const asked = [];
  t('leaving asks, with the screen\'s own question', L.mayLeave((q) => { asked.push(q); return false; }) === false && asked[0] === '2 add-on settings are not saved. Leave without saving them?');
  t('"no" stays', L.mayLeave(() => false) === false);
  t('"yes" leaves', L.mayLeave(() => true) === true);
  unsaved = 0;
  t('once they are saved, nobody is asked', L.mayLeave(() => { throw new Error('asked'); }) === true);
  unsaved = 1;
  remove();
  t('a screen that has closed no longer guards anything', L.leaveQuestion() === null);
}

console.log('  --- guards stack ---');
{
  const removeFirst = L.setLeaveGuard(() => 'first');
  const removeSecond = L.setLeaveGuard(() => 'second');
  t('the screen that opened last is the one asked', L.leaveQuestion() === 'second');
  removeFirst();
  t('an older screen closing does not take the newer one\'s guard away', L.leaveQuestion() === 'second');
  removeSecond();
  t('and the newer one closing does', L.leaveQuestion() === null);
}
{
  /* The grid has unsaved cells; the add-on form is opened over it, changed,
     and closed again. */
  const removeGrid = L.setLeaveGuard(() => 'the grid');
  let formChanged = false;
  const removeForm = L.setLeaveGuard(() => (formChanged ? 'the form' : null));
  t('a form with nothing changed, over a page with unsaved changes: the page is asked about', L.leaveQuestion() === 'the grid');
  formChanged = true;
  t('once the form is changed it is the form that is asked about', L.leaveQuestion() === 'the form');
  removeForm();
  t('and when the form closes the page underneath is still guarded', L.leaveQuestion() === 'the grid');
  removeGrid();
  t('until it closes too', L.leaveQuestion() === null);
}

console.log('  --- the drawer and the page under it ---');
{
  const removeGrid = L.setLeaveGuard(() => 'the grid has unsaved cells');
  let formChanged = false;
  const removeForm = L.setLeaveGuard(() => (formChanged ? 'the form is changed' : null), 'drawer');
  t('closing an unchanged form over a page with unsaved changes asks nothing: the page is not being left', L.mayCloseDrawer(() => { throw new Error('asked'); }) === true);
  formChanged = true;
  const asked = [];
  t('closing a changed form asks about the form', L.mayCloseDrawer((q) => { asked.push(q); return false; }) === false && asked.join('|') === 'the form is changed');
  asked.length = 0;
  t('leaving the page asks about both, the form first', L.mayLeave((q) => { asked.push(q); return true; }) === true && asked.join('|') === 'the form is changed|the grid has unsaved cells');
  asked.length = 0;
  t('and one "no" stays, without going on to ask the rest', L.mayLeave((q) => { asked.push(q); return false; }) === false && asked.length === 1);
  t('the questions, in the order they are asked', L.leaveQuestions().join('|') === 'the form is changed|the grid has unsaved cells' && L.leaveQuestions('drawer').join('|') === 'the form is changed' && L.leaveQuestions('page').join('|') === 'the grid has unsaved cells');
  removeForm();
  removeGrid();
  t('all gone', L.leaveQuestions().length === 0 && L.mayCloseDrawer(() => false) === true);
}

console.log('  --- a form that is about to save itself ---');
{
  /* The plan form holds two things: the plan (which Update plan saves) and
     the add-on rows (which it does not). */
  const removePlan = L.setLeaveGuard(() => 'Changes to this plan are not saved. Leave without saving them?', 'drawer');
  const removeRows = L.setLeaveGuard(() => '2 add-on settings of this plan are not saved. Leave without saving them?', 'drawer');
  const asked = [];
  t('saving asks about what the save leaves behind, and not about the plan it is saving', L.mayCloseDrawer((q) => { asked.push(q); return true; }, 'Changes to this plan are not saved. Leave without saving them?') === true && asked.join('|') === '2 add-on settings of this plan are not saved. Leave without saving them?');
  asked.length = 0;
  t('Cancel asks about both', L.mayCloseDrawer((q) => { asked.push(q); return true; }) === true && asked.length === 2);
  removeRows();
  t('with only the plan changed, saving asks nothing', L.mayCloseDrawer(() => { throw new Error('asked'); }, 'Changes to this plan are not saved. Leave without saving them?') === true);
  t('and Cancel asks about the plan', L.mayCloseDrawer(() => false) === false);
  removePlan();
}

console.log('  --- a change of page: the route blocker ---');
{
  /* Times are given, not read from the clock, and are later than anything
     the checks above answered "yes" at. */
  const T = Date.now() + 60000;
  t('with nothing unsaved a change of page is not stopped', L.blocksLeaving(T) === false);
  let unsaved = 1;
  const remove = L.setLeaveGuard(() => (unsaved ? 'One add-on setting is not saved. Leave without saving it?' : null));
  t('with something unsaved it is', L.blocksLeaving(T) === true);
  t('a link that asked and was told "no" changes nothing', L.mayLeave(() => false, T + 1000) === false && L.blocksLeaving(T + 1001) === true);
  t('a link that asked and was told "yes"', L.mayLeave(() => true, T + 2000) === true);
  t('is not asked about a second time by the blocker, for the page change that same click makes', L.blocksLeaving(T + 2000) === false && L.blocksLeaving(T + 2000 + L.AGREED_FOR_MS) === false);
  t('a moment later the answer has lapsed: the form stayed (a refused save), and the next way out asks again', L.blocksLeaving(T + 2001 + L.AGREED_FOR_MS) === true);
  unsaved = 0;
  t('once saved, nothing is stopped', L.blocksLeaving(T + 9000) === false);
  remove();
}

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
